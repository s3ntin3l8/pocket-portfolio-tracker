import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import {
  portfolios,
  trConnections,
  screenshotImports,
  transactions,
  documents,
} from "@portfolio/db";
import { ensureDb, getDb, closeDb } from "../../src/db/client.js";
import { syncTrConnection } from "../../src/services/pytr/sync.js";
import {
  PytrAuthError,
  type DocDownloadResult,
  type DownloadDocumentsResult,
} from "../../src/services/pytr/runner.js";
import { enc, runnerWith, makeTrackingStorage, makeConnection } from "./pytr-sync-helpers.js";

// Mock extractPdfText so the #508 enrichment test below doesn't need real PDF bytes.
// Keyed off the buffer's own content so every OTHER test's opaque "%PDF-1.4 fake" (or
// similar) stored bytes still resolve to non-TR text — detectTrPdf rejects it, matching
// the real (unmocked) best-effort behavior for an unparseable/synthetic PDF: enrichment
// silently no-ops rather than throwing. Only a buffer containing the marker below
// resolves to a real, parseable Trade Republic dividend confirmation.
const { MO_DIVIDEND_MARKER, mockExtractPdfText } = vi.hoisted(() => {
  const marker = "MO_DIVIDEND_FIXTURE";
  // Real (sanitised) Main Street Capital dividend confirmation text — same fixture used in
  // tr-pdf.test.ts and independently verified against a live user PDF during the #508
  // investigation (shares 28.876429, perShare 0.26 USD, net 5.51 EUR).
  const text =
    "Trade Republic Bank GmbH Brunnenstraße 19-21 10119 Berlin www.traderepublic.com Sitz der Gesellschaft: Berlin AG Charlottenburg HRB 244347 B Umsatzsteuer-ID DE307510626 Geschäftsführer Andreas Torner Gernot Mittendorfer Christian Hecker Thomas Pischke TRADE REPUBLIC BANK GMBH BRUNNENSTRASSE 19-21 10119 BERLIN SEITE 1 von 2 DATUM 16.06.2026 DEPOT 1234567890 DIVIDENDE ÜBERSICHT Dividende mit Ex-Datum 08.06.2026. POSITION ANZAHL ERTRAG BETRAG Main Street Capital US56035L1044 28.876429 Stücke 0.26 USD 7.51 USD GESAMT 7.51 USD ABRECHNUNG POSITION BETRAG Quellensteuer für US-Emittenten -1.13 USD Zwischensumme 6.38 USD Zwischensumme 1.1567 USD/EUR 5.51 EUR GESAMT 5.51 EUR BUCHUNG VERRECHNUNGSKONTO DATUM DER ZAHLUNG BETRAG DE00000000000000000000 15.06.2026 5.51 EUR US56035L1044 im Girosammelverwahrung in Deutschland Diese Abrechnung wird maschinell erstellt und daher nicht unterschrieben. Wird keine Umsatzsteuer ausgewiesen, handelt es sich um eine umsatzsteuerfreie Leistung gemäß § 4 Nr. 8 UStG Max Mustermann Musterstr. 1 12345 Musterstadt";
  const fn = vi.fn(async (data: Buffer) =>
    data.toString("utf8").includes(marker) ? text : "not a trade republic document",
  );
  return { MO_DIVIDEND_MARKER: marker, mockExtractPdfText: fn };
});

vi.mock("../../src/services/parsers/pdf-text.js", () => ({
  extractPdfText: mockExtractPdfText,
}));

describe("syncTrConnection", () => {
  beforeAll(async () => {
    await ensureDb();
  });
  afterAll(async () => {
    await closeDb();
  });

  // --- document download tests (#243) ---------------------------------------

  it("stages postbox documents for new drafts when documentRetention=true", async () => {
    const conn = await makeConnection("docs-retention");
    const db = getDb();
    // Enable documentRetention on the portfolio.
    await db
      .update(portfolios)
      .set({ documentRetention: true })
      .where(eq(portfolios.id, conn.portfolioId!));

    const PDF = Buffer.from("%PDF-1.4 fake");
    let downloadCalled = false;
    let downloadPairs: { eventId: string; docId: string }[] = [];

    const runner = runnerWith(
      async () => ({
        events: [
          {
            id: "tr-doc-1",
            timestamp: "2026-03-01T10:00:00.000Z",
            eventType: "ORDER_EXECUTED",
            amount: -1000,
            shares: 10,
            isin: "DE0007236101",
            currency: "EUR",
            documentRefs: [{ id: "doc-abc", type: "SECURITIES_SETTLEMENT", date: "2026-03-01" }],
          },
        ],
        sessionData: "JAR",
      }),
      async (_session, pairs) => {
        downloadCalled = true;
        downloadPairs = pairs;
        const docs = new Map<string, DocDownloadResult>();
        for (const { docId } of pairs) {
          docs.set(docId, { buf: PDF, mimeType: "application/pdf" });
        }
        return { docs, failures: [] };
      },
    );

    const storage = makeTrackingStorage();
    const result = await syncTrConnection(db, enc, runner, conn, undefined, storage);

    expect(result.status).toBe("connected");
    expect(result.drafts).toBe(1);
    expect(downloadCalled).toBe(true);
    expect(downloadPairs).toEqual([{ eventId: "tr-doc-1", docId: "doc-abc" }]);
    // A staged document row was inserted with the correct sourceEventId.
    const [imp] = await db
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, result.importId!));
    const docs = await db.select().from(documents).where(eq(documents.importId, imp.id));
    expect(docs).toHaveLength(1);
    expect(docs[0].sourceEventId).toBe("tr-doc-1");
    // Drafts are real transactions now, so the doc is linked + retained immediately (the
    // old confirm-time linkage no longer runs for sync).
    expect(docs[0].status).toBe("retained");
    expect(docs[0].source).toBe("pytr");
    expect(docs[0].transactionId).not.toBeNull();
    // Storage received a put call.
    expect(storage.puts).toHaveLength(1);
    expect(storage.puts[0]).toContain("receipts/");
    expect(storage.puts[0]).toContain("doc-abc.pdf");
  });

  it("downloads a split 'Dividend correction' event's document once, keyed by the raw event id (not the synthetic :original id)", async () => {
    const conn = await makeConnection("docs-reclassification-split");
    const db = getDb();
    await db
      .update(portfolios)
      .set({ documentRetention: true })
      .where(eq(portfolios.id, conn.portfolioId!));

    const PDF = Buffer.from("%PDF-1.4 fake");
    let downloadPairs: { eventId: string; docId: string }[] = [];

    const runner = runnerWith(
      async () => ({
        events: [
          {
            id: "corr-evt",
            timestamp: "2026-03-27T10:00:00.000Z",
            eventType: "SSP_CORPORATE_ACTION_CASH",
            amount: 8.76,
            isin: "US7561091049",
            currency: "EUR",
            documentRefs: [{ id: "doc-correction", type: "CA_INCOME_INVOICE", date: "27.03.2026" }],
            trueDistributionDate: "15.01.2025",
            originalAmount: 8.27,
            correctionAmount: 0.49,
          },
        ],
        sessionData: "JAR",
      }),
      async (_session, pairs) => {
        downloadPairs = pairs;
        const docs = new Map<string, DocDownloadResult>();
        for (const { docId } of pairs) {
          docs.set(docId, { buf: PDF, mimeType: "application/pdf" });
        }
        return { docs, failures: [] };
      },
    );

    const storage = makeTrackingStorage();
    const result = await syncTrConnection(db, enc, runner, conn, undefined, storage);

    expect(result.drafts).toBe(2); // the split original + correction bookings
    // Both split legs shared documentRefs stripped down to ONE pair: the raw (unsuffixed)
    // event id, not the original leg's synthetic "corr-evt:original" — TR would 404 on
    // that id — and deduped rather than fetched twice.
    expect(downloadPairs).toEqual([{ eventId: "corr-evt", docId: "doc-correction" }]);
    const [imp] = await db
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, result.importId!));
    const docs = await db.select().from(documents).where(eq(documents.importId, imp.id));
    expect(docs).toHaveLength(1);
    // Linked to the correction leg (the row that kept the raw externalId), not the
    // original-portion leg.
    expect(docs[0].sourceEventId).toBe("corr-evt");
  });

  it("never downloads or stores known-ancillary TR document types (cost info, order confirmation, plan notices)", async () => {
    const conn = await makeConnection("docs-discard-noise");
    const db = getDb();
    await db
      .update(portfolios)
      .set({ documentRetention: true })
      .where(eq(portfolios.id, conn.portfolioId!));

    const PDF = Buffer.from("%PDF-1.4 fake");
    let downloadPairs: { eventId: string; docId: string }[] = [];

    const runner = runnerWith(
      async () => ({
        events: [
          {
            id: "tr-saveback-1",
            timestamp: "2026-03-01T10:00:00.000Z",
            eventType: "SAVEBACK_AGGREGATE",
            amount: -10,
            shares: 1,
            isin: "DE0007236101",
            currency: "EUR",
            documentRefs: [
              {
                id: "doc-settlement",
                type: "SECURITIES_SETTLEMENT_SAVINGS_PLAN",
                date: "2026-03-01",
              },
              { id: "doc-costs", type: "COSTS_INFO_SAVINGS_PLAN_V2", date: "2026-03-01" },
              { id: "doc-order", type: "CONFIRM_ORDER_CREATE_V2", date: "2026-03-01" },
              { id: "doc-created", type: "SAVINGS_PLAN_CREATED", date: "2026-03-01" },
              { id: "doc-unknown-type", type: "", date: "2026-03-01" },
            ],
          },
        ],
        sessionData: "JAR",
      }),
      async (_session, pairs) => {
        downloadPairs = pairs;
        const docs = new Map<string, DocDownloadResult>();
        for (const { docId } of pairs) {
          docs.set(docId, { buf: PDF, mimeType: "application/pdf" });
        }
        return { docs, failures: [] };
      },
    );

    const storage = makeTrackingStorage();
    const result = await syncTrConnection(db, enc, runner, conn, undefined, storage);

    expect(result.status).toBe("connected");
    // Only the settlement doc and the empty-type doc (kept by default — unreliable label,
    // not known noise) are requested; cost-info/order-confirmation/plan-notice are skipped
    // before the download call is even made.
    expect(downloadPairs.map((p) => p.docId).sort()).toEqual([
      "doc-settlement",
      "doc-unknown-type",
    ]);
    expect(storage.puts).toHaveLength(2);
    expect(storage.puts.some((k) => k.includes("doc-costs"))).toBe(false);
    expect(storage.puts.some((k) => k.includes("doc-order"))).toBe(false);
    expect(storage.puts.some((k) => k.includes("doc-created"))).toBe(false);
  });

  it("skips document download when documentRetention=false (default)", async () => {
    const conn = await makeConnection("docs-no-retention");
    const db = getDb();
    // documentRetention defaults to false — do NOT enable it.

    let downloadCalled = false;
    const runner = runnerWith(
      async () => ({
        events: [
          {
            id: "tr-nodoc-1",
            timestamp: "2026-03-01T10:00:00.000Z",
            eventType: "ORDER_EXECUTED",
            amount: -1000,
            shares: 10,
            isin: "DE0007236101",
            currency: "EUR",
            documentRefs: [{ id: "doc-skip", type: "SECURITIES_SETTLEMENT", date: "2026-03-01" }],
          },
        ],
        sessionData: "JAR",
      }),
      async () => {
        downloadCalled = true;
        return { docs: new Map(), failures: [] } as DownloadDocumentsResult;
      },
    );

    const storage = makeTrackingStorage();
    const result = await syncTrConnection(db, enc, runner, conn, undefined, storage);

    expect(result.status).toBe("connected");
    // No download attempt when retention is off.
    expect(downloadCalled).toBe(false);
    expect(storage.puts).toHaveLength(0);
  });

  it("continues sync if document download fails (best-effort)", async () => {
    const conn = await makeConnection("docs-fail");
    const db = getDb();
    await db
      .update(portfolios)
      .set({ documentRetention: true })
      .where(eq(portfolios.id, conn.portfolioId!));

    const runner = runnerWith(
      async () => ({
        events: [
          {
            id: "tr-fail-1",
            timestamp: "2026-03-01T10:00:00.000Z",
            eventType: "PAYMENT_INBOUND",
            amount: 500,
            currency: "EUR",
            documentRefs: [{ id: "doc-fail", type: "TAX", date: "2026-03-01" }],
          },
        ],
        sessionData: "JAR",
      }),
      async () => {
        throw new Error("simulated download failure");
      },
    );

    const storage = makeTrackingStorage();
    const result = await syncTrConnection(db, enc, runner, conn, undefined, storage);

    // Sync must complete despite the download failure (AC #3).
    expect(result.status).toBe("connected");
    expect(result.drafts).toBe(1);
    // No document stored.
    expect(storage.puts).toHaveLength(0);
  });

  it("surfaces documentsRequested/documentsStored in SyncResult when retention=true", async () => {
    const conn = await makeConnection("docs-counts");
    const db = getDb();
    await db
      .update(portfolios)
      .set({ documentRetention: true })
      .where(eq(portfolios.id, conn.portfolioId!));

    const PDF = Buffer.from("%PDF-1.4 count-test");
    const runner = runnerWith(
      async () => ({
        events: [
          {
            id: "tr-count-1",
            timestamp: "2026-03-01T10:00:00.000Z",
            eventType: "ORDER_EXECUTED",
            amount: -100,
            shares: 1,
            isin: "DE0007236101",
            currency: "EUR",
            documentRefs: [
              { id: "doc-count-1", type: "SECURITIES_SETTLEMENT", date: "2026-03-01" },
            ],
          },
        ],
        sessionData: "JAR",
      }),
      async (_session, pairs) => {
        const docs = new Map<string, DocDownloadResult>();
        for (const { docId } of pairs) docs.set(docId, { buf: PDF, mimeType: "application/pdf" });
        return { docs, failures: [] };
      },
    );
    const storage = makeTrackingStorage();
    const result = await syncTrConnection(db, enc, runner, conn, undefined, storage);

    expect(result.documentsRequested).toBe(1);
    expect(result.documentsStored).toBe(1);
    // Counts are also folded into lastReconciliation for UI visibility.
    expect((result.reconciliation as unknown as Record<string, unknown>)?.documents).toMatchObject({
      requested: 1,
      stored: 1,
    });
  });

  it("sets documentsStored=0 and surfaces failure when storage put throws", async () => {
    const conn = await makeConnection("docs-put-fail");
    const db = getDb();
    await db
      .update(portfolios)
      .set({ documentRetention: true })
      .where(eq(portfolios.id, conn.portfolioId!));

    const runner = runnerWith(
      async () => ({
        events: [
          {
            id: "tr-putfail-1",
            timestamp: "2026-03-01T10:00:00.000Z",
            eventType: "ORDER_EXECUTED",
            amount: -100,
            shares: 1,
            isin: "DE0007236101",
            currency: "EUR",
            documentRefs: [
              { id: "doc-putfail", type: "SECURITIES_SETTLEMENT", date: "2026-03-01" },
            ],
          },
        ],
        sessionData: "JAR",
      }),
      async (_session, pairs) => {
        const docs = new Map<string, DocDownloadResult>();
        for (const { docId } of pairs)
          docs.set(docId, { buf: Buffer.from("bytes"), mimeType: "application/pdf" });
        return { docs, failures: [] };
      },
    );

    // Storage that always throws on put — simulates bad S3 credentials / 403.
    const failStorage: typeof makeTrackingStorage extends () => infer R ? R : never =
      makeTrackingStorage();
    (failStorage as unknown as { put: unknown }).put = async () => {
      throw Object.assign(new Error("SignatureDoesNotMatch"), {
        name: "SignatureDoesNotMatch",
        $metadata: { httpStatusCode: 403 },
      });
    };

    const result = await syncTrConnection(db, enc, runner, conn, undefined, failStorage);

    // Sync still completes (best-effort).
    expect(result.status).toBe("connected");
    expect(result.documentsRequested).toBe(1);
    expect(result.documentsStored).toBe(0);
    // No DB document row inserted.
    const docs = await db.select().from(documents).where(eq(documents.source, "pytr"));
    const importDoc = docs.find((d) => d.importId === result.importId);
    expect(importDoc).toBeUndefined();
  });

  it("completes (best-effort) and stores 0 docs when downloadDocuments throws a process error", async () => {
    const conn = await makeConnection("docs-download-throws");
    const db = getDb();
    await db
      .update(portfolios)
      .set({ documentRetention: true })
      .where(eq(portfolios.id, conn.portfolioId!));

    const runner = runnerWith(
      async () => ({
        events: [
          {
            id: "tr-dl-throw-1",
            timestamp: "2026-03-01T10:00:00.000Z",
            eventType: "ORDER_EXECUTED",
            amount: -100,
            shares: 1,
            isin: "DE0007236101",
            currency: "EUR",
            documentRefs: [
              { id: "doc-dl-throw", type: "SECURITIES_SETTLEMENT", date: "2026-03-01" },
            ],
          },
        ],
        sessionData: "JAR",
      }),
      // Process-level failure (e.g. session expired mid-download) — must not abort the sync.
      async () => {
        throw new PytrAuthError("session expired during document download");
      },
    );
    const storage = makeTrackingStorage();
    const result = await syncTrConnection(db, enc, runner, conn, undefined, storage);

    // Sync still finishes and the connection stays connected; the download is best-effort.
    expect(result.status).toBe("connected");
    expect(result.documentsRequested).toBe(1);
    expect(result.documentsStored).toBe(0);
    expect(storage.puts).toHaveLength(0);
    // The total-failure reason is surfaced so the UI can distinguish it from a partial save.
    expect(result.reconciliation?.documents).toMatchObject({
      requested: 1,
      stored: 0,
      error: "session expired during document download",
    });
  });

  it("enriches a synced dividend with perShare/shares/nativeCurrency/grossNative from its retained settlement PDF (#508)", async () => {
    // Regression for #508: the sync path used to link + retain the postbox PDF but never
    // ran enrichTransactionsFromStoredDocuments, so a dividend synced directly (not via
    // confirm/upload) never got its per-share detail parsed out — even though the PDF was
    // sitting right there in storage.
    const conn = await makeConnection("dividend-enrichment-508");
    const db = getDb();
    await db
      .update(portfolios)
      .set({ documentRetention: true })
      .where(eq(portfolios.id, conn.portfolioId!));

    const PDF = Buffer.from(MO_DIVIDEND_MARKER);
    const runner = runnerWith(
      async () => ({
        events: [
          {
            id: "tr-div-508",
            timestamp: "2026-06-16T10:00:00.000Z",
            eventType: "SSP_CORPORATE_ACTION_CASH",
            amount: 5.51,
            isin: "US56035L1044",
            currency: "EUR",
            documentRefs: [{ id: "doc-mo-div", type: "CA_INCOME_INVOICE", date: "16.06.2026" }],
          },
        ],
        sessionData: "JAR",
      }),
      async (_session, pairs) => {
        const docs = new Map<string, DocDownloadResult>();
        for (const { docId } of pairs) {
          docs.set(docId, { buf: PDF, mimeType: "application/pdf" });
        }
        return { docs, failures: [] };
      },
    );

    const storage = makeTrackingStorage();
    const result = await syncTrConnection(db, enc, runner, conn, undefined, storage);

    expect(result.status).toBe("connected");
    expect(result.drafts).toBe(1);

    const [tx] = await db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.portfolioId, conn.portfolioId!),
          eq(transactions.externalId, "tr-div-508"),
        ),
      );
    expect(tx).toBeDefined();
    expect(tx.type).toBe("dividend");
    // Populated purely from the re-parsed settlement PDF — pytr's own timeline event
    // carries none of this (see mapper.ts's shared dividend draft shape).
    expect(tx.shares).toBe("28.876429");
    expect(tx.perShare).toBe("0.26");
    expect(tx.nativeCurrency).toBe("USD");
    expect(tx.grossNative).toBe("7.51");

    // Idempotent: re-running enrichment on the same doc doesn't error or duplicate rows.
    const rerun = await syncTrConnection(
      db,
      enc,
      runnerWith(async () => ({ events: [], sessionData: "JAR" })),
      (await db.select().from(trConnections).where(eq(trConnections.id, conn.id)))[0],
      undefined,
      storage,
    );
    expect(rerun.status).toBe("connected");
  });
});
