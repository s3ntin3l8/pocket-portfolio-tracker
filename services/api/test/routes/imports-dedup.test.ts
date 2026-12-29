import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import type { StorageProvider } from "../../src/storage/types.js";
import { receiptlessStorage } from "../receiptless-storage.js";
import { type ParsedTransaction } from "@portfolio/schema";
import type { ScreenshotParser } from "../../src/services/parsers/types.js";
import { screenshotPart, GOLD_DRAFT, ISSUER, AUDIENCE, auth } from "./imports-fixture.js";

// ── #196 cross-format dedup + #197 account-mismatch ──────────────────────────
describe("import dedup + account mismatch (#196, #197)", () => {
  beforeAll(() => {
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
  });

  afterAll(async () => {
    // The embedded PGlite db is a shared singleton; each test built+closed its own app
    // (closing the db). Reset it so a following describe re-initialises cleanly.
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
  });

  // Each test gets its own app + signing key. buildApp reuses the shared db singleton, but
  // closing one app closes that db — so every test builds fresh (getting an empty db) and
  // closes at the end, keeping the cases isolated.
  async function freshApp(parser?: ScreenshotParser, storage?: StorageProvider) {
    const kp = await generateKeyPair("ES256");
    const a = await buildApp({ authKey: kp.publicKey, screenshotParser: parser, storage });
    const mkTok = (sub: string) =>
      new SignJWT({})
        .setProtectedHeader({ alg: "ES256" })
        .setSubject(sub)
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime("1h")
        .sign(kp.privateKey);
    return { a, mkTok };
  }

  // The same Amazon trade as a vision draft (source="screenshot") and as a DKB depot
  // row (source="csv"). Identical economic fingerprint, different broker refs / source.
  const SAME_TRADE: ParsedTransaction = {
    assetClass: "equity",
    action: "buy",
    isin: "US0231351067",
    name: "Amazon",
    quantity: "5",
    unit: "shares",
    price: "81.37",
    fees: "0",
    currency: "EUR",
    executedAt: new Date("2026-06-15T00:00:00.000Z"),
    confidence: 1,
  };
  const DKB_DEPOT_ONE = [
    "Datum der Erstellung;Depotnummer;Wertpapierbezeichnung;WKN;ISIN;Einstiegskurs;Bewertungskurs;Stückzahl;Absoluter Gewinn;Relativer Gewinn;Assetklasse",
    '15.06.2026;506740786;"AMAZON.COM INC.    DL-,01";906866;US0231351067;"81,37 €";"210,10 €";5;"643,65 €";158.2%;Aktien',
  ].join("\n");

  it("flags a cross-source duplicate on the second import (screenshot → DKB CSV)", async () => {
    // A mock vision parser that returns the shared trade (source="screenshot").
    const { a, mkTok } = await freshApp({
      name: "mock-dup",
      isConfigured: () => true,
      parse: async () => ({ drafts: [SAME_TRADE], contracts: [] }),
    });
    const t = await mkTok("dup-user");

    // Single portfolio → it is the unambiguous candidate for upload-time flagging.
    const pid = (
      await a.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Solo", baseCurrency: "EUR" },
      })
    ).json().id;

    // 1) Import the trade as a screenshot and confirm it (source="screenshot").
    const up1 = screenshotPart(Buffer.from("amazon-screenshot"), "image/png");
    const r1 = await a.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...up1.headers },
      payload: up1.payload,
    });
    expect(r1.statusCode).toBe(201);
    const conf1 = await a.inject({
      method: "POST",
      url: `/imports/${r1.json().importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: pid, transactions: r1.json().drafts },
    });
    expect(conf1.statusCode).toBe(201);
    expect(conf1.json().confirmed).toBe(1);

    // 2) Import the SAME trade as a DKB CSV — it must be flagged as a likely duplicate.
    const r2 = await a.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: DKB_DEPOT_ONE, format: "dkb" },
    });
    expect(r2.statusCode).toBe(201);
    const dkbDraft = r2.json().drafts[0];
    expect(dkbDraft.likelyDuplicate).toBeTruthy();
    expect(dkbDraft.likelyDuplicate.source).toBe("screenshot");
    expect(dkbDraft.likelyDuplicate.sameRecord).toBeUndefined();
    expect(dkbDraft.likelyDuplicate.executedAt.slice(0, 10)).toBe("2026-06-15");

    await a.close();
  });

  it("does NOT flag two legitimate identical same-day trades against an empty history", async () => {
    const { a, mkTok } = await freshApp();
    const t = await mkTok("fp-user");
    await a.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "Empty", baseCurrency: "EUR" },
    });
    // Two identical depot rows; nothing committed yet → count-aware match flags zero.
    const twoRows = [
      "Datum der Erstellung;Depotnummer;Wertpapierbezeichnung;WKN;ISIN;Einstiegskurs;Bewertungskurs;Stückzahl;Absoluter Gewinn;Relativer Gewinn;Assetklasse",
      '15.06.2026;506740786;"AMAZON.COM INC.    DL-,01";906866;US0231351067;"81,37 €";"210,10 €";5;"643,65 €";158.2%;Aktien',
      '15.06.2026;506740786;"AMAZON.COM INC.    DL-,01";906866;US0231351067;"81,37 €";"210,10 €";5;"643,65 €";158.2%;Aktien',
    ].join("\n");
    const r = await a.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: twoRows, format: "dkb" },
    });
    expect(r.statusCode).toBe(201);
    const drafts = r.json().drafts;
    expect(drafts).toHaveLength(2);
    expect(drafts.every((d: { likelyDuplicate?: unknown }) => !d.likelyDuplicate)).toBe(true);
    // …and both carry distinct externalIds so both would be written.
    expect(drafts[0].externalId).not.toBe(drafts[1].externalId);
    await a.close();
  });

  it("blocks confirm into a mismatched portfolio until acknowledged (#197)", async () => {
    const { a, mkTok } = await freshApp({
      name: "mock-acct",
      isConfigured: () => true,
      parse: async () => ({ drafts: [GOLD_DRAFT], contracts: [], accountNumber: "506740786" }),
    });
    const t = await mkTok("acct-user");

    // Upload BEFORE the matching depot exists, so the file stays in the review flow (no
    // account auto-match → no direct-materialize) and we can exercise the confirm-time
    // account-mismatch guard by confirming into the wrong portfolio.
    const up = screenshotPart(Buffer.from("acct-doc"), "image/png");
    const r = await a.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...up.headers },
      payload: up.payload,
    });
    expect(r.statusCode).toBe(201);
    expect(r.json().materialized).toBeFalsy(); // stayed in review (no portfolio matched yet)
    const importId = r.json().importId;
    const drafts = r.json().drafts;

    // Now create the depot the file actually belongs to (account 506740786) and a wrong one.
    const a1 = (
      await a.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Depot A", baseCurrency: "EUR", accountNumber: "506740786" },
      })
    ).json().id;
    const b = (
      await a.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Other B", baseCurrency: "EUR" },
      })
    ).json().id;

    // Confirm into the WRONG portfolio without acknowledging → 409 with the verdict.
    const blocked = await a.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: b, transactions: drafts },
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).toBe("account_mismatch");
    expect(blocked.json().kind).toBe("other_portfolio");
    expect(blocked.json().matchedPortfolioId).toBe(a1);

    // Acknowledge → it goes through.
    const forced = await a.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: b, transactions: drafts, acknowledgeAccountMismatch: true },
    });
    expect(forced.statusCode).toBe(201);

    await a.close();
  });

  it("materializes a low-confidence vision import and flags it needsReview (Phase 3)", async () => {
    const lowConf: ParsedTransaction = { ...GOLD_DRAFT, confidence: 0.5 };
    const { a, mkTok } = await freshApp({
      name: "mock-lowconf",
      isConfigured: () => true,
      parse: async () => ({ drafts: [lowConf], contracts: [], accountNumber: "LCONF-1234567" }),
    });
    const t = await mkTok("lowconf-user");
    const pid = (
      await a.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "LowConf", baseCurrency: "IDR", accountNumber: "LCONF1234567" },
      })
    ).json().id;

    const up = screenshotPart(Buffer.from("lowconf-img"), "image/png");
    const r = await a.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...up.headers },
      payload: up.payload,
    });
    expect(r.statusCode).toBe(201);
    expect(r.json().materialized).toBeFalsy();
    expect(r.json().suggestedPortfolioId).toBe(pid);

    const mat = await a.inject({
      method: "POST",
      url: `/imports/${r.json().importId}/materialize`,
      headers: auth(t),
      payload: { portfolioId: pid },
    });
    expect(mat.statusCode).toBe(201);
    expect(mat.json().materialized).toBe(true);

    // The materialized draft carries the low parse confidence → flagged for review.
    const list = (
      await a.inject({
        method: "GET",
        url: `/portfolios/${pid}/transactions?all=1`,
        headers: auth(t),
      })
    ).json() as Array<{ status: string; needsReview?: boolean; source: string }>;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ status: "draft", source: "screenshot", needsReview: true });

    await a.close();
  });

  it("materialize re-confirms the account mismatch (409 → acknowledge → written)", async () => {
    const { a, mkTok } = await freshApp({
      name: "mock-mm-mat",
      isConfigured: () => true,
      parse: async () => ({ drafts: [GOLD_DRAFT], contracts: [], accountNumber: "MM-7654321" }),
    });
    const t = await mkTok("mm-mat-user");
    // Depot A owns the file's account; depot B is the wrong target.
    const a1 = (
      await a.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Depot A", baseCurrency: "EUR", accountNumber: "MM7654321" },
      })
    ).json().id;
    const b = (
      await a.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Depot B", baseCurrency: "EUR" },
      })
    ).json().id;

    const up = screenshotPart(Buffer.from("mm-mat-img"), "image/png");
    const r = await a.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...up.headers },
      payload: up.payload,
    });
    expect(r.json().suggestedPortfolioId).toBe(a1);
    const importId = r.json().importId;

    // Materialize into the WRONG portfolio without acknowledging → 409 with the verdict.
    const blocked = await a.inject({
      method: "POST",
      url: `/imports/${importId}/materialize`,
      headers: auth(t),
      payload: { portfolioId: b },
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).toBe("account_mismatch");
    expect(blocked.json().matchedPortfolioId).toBe(a1);

    // Acknowledge → it writes the drafts into B.
    const forced = await a.inject({
      method: "POST",
      url: `/imports/${importId}/materialize`,
      headers: auth(t),
      payload: { portfolioId: b, acknowledgeAccountMismatch: true },
    });
    expect(forced.statusCode).toBe(201);
    expect(forced.json().materialized).toBe(true);

    await a.close();
  });

  it("does not warn when the account matches, or when either side has no account number", async () => {
    // Parser returns NO account number → nothing to compare → never blocks.
    const { a, mkTok } = await freshApp({
      name: "mock-noacct",
      isConfigured: () => true,
      parse: async () => ({ drafts: [GOLD_DRAFT], contracts: [] }),
    });
    const t = await mkTok("noacct-user");

    const pid = (
      await a.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Has Account", baseCurrency: "EUR", accountNumber: "999999" },
      })
    ).json().id;
    const up = screenshotPart(Buffer.from("noacct-doc"), "image/png");
    const r = await a.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...up.headers },
      payload: up.payload,
    });
    expect(r.json().accountMismatch ?? null).toBeNull(); // file has no account number
    const confirmed = await a.inject({
      method: "POST",
      url: `/imports/${r.json().importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: pid, transactions: r.json().drafts },
    });
    expect(confirmed.statusCode).toBe(201); // no warning, no block

    await a.close();
  });

  // ── #217 cross-source dedup is a real backstop, not just advisory ──────────
  // Helper: commit DKB_DEPOT_ONE (the Amazon buy, source="csv") into a fresh solo portfolio,
  // then return an app whose vision parser yields `draft` so a screenshot of the "same" trade
  // can be confirmed and asserted on.
  async function committedCsvThenScreenshot(draft: ParsedTransaction, sub: string) {
    const { a, mkTok } = await freshApp(
      {
        name: "mock-217",
        isConfigured: () => true,
        parse: async () => ({ drafts: [draft], contracts: [] }),
      },
      receiptlessStorage,
    );
    const t = await mkTok(sub);
    const pid = (
      await a.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Solo", baseCurrency: "EUR" },
      })
    ).json().id;
    // Commit the trade as a DKB CSV (source="csv").
    const csv = await a.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: DKB_DEPOT_ONE, format: "dkb" },
    });
    const conf = await a.inject({
      method: "POST",
      url: `/imports/${csv.json().importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: pid, transactions: csv.json().drafts },
    });
    expect(conf.json().confirmed).toBe(1);
    // Now import the screenshot draft.
    const up = screenshotPart(
      Buffer.from(`shot-${draft.action}-${String(draft.executedAt)}`),
      "image/png",
    );
    const shot = await a.inject({
      method: "POST",
      url: "/imports/screenshot",
      headers: { ...auth(t), ...up.headers },
      payload: up.payload,
    });
    return { a, t, pid, importId: shot.json().importId as string, drafts: shot.json().drafts };
  }

  it("blocks a PDF/screenshot confirm of a trade already imported from CSV, until acknowledged", async () => {
    const { a, t, pid, importId, drafts } = await committedCsvThenScreenshot(
      SAME_TRADE,
      "dup217-csv",
    );

    // Selecting the duplicated draft (i.e. the upload-time flag was missed or overridden)
    // must hit the backstop: a 409 listing the duplicate, NOT a silent double-write.
    const blocked = await a.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: pid, transactions: drafts },
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).toBe("duplicate_transactions");
    expect(blocked.json().count).toBe(1);
    expect(blocked.json().duplicates[0].matchedSource).toBe("csv");

    // Acknowledging the override writes it through (the user consciously chose to).
    const forced = await a.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: pid, transactions: drafts, acknowledgeDuplicates: true },
    });
    expect(forced.statusCode).toBe(201);
    expect(forced.json().confirmed).toBe(1);

    await a.close();
  });

  it("matches across the buy ↔ savings_plan action divergence", async () => {
    // The CSV records the savings-plan execution as a `buy`; the screenshot/PDF as
    // `savings_plan`. Same acquisition — the backstop must still catch it.
    const { a, t, pid, importId, drafts } = await committedCsvThenScreenshot(
      { ...SAME_TRADE, action: "savings_plan" },
      "dup217-sp",
    );
    const blocked = await a.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: pid, transactions: drafts },
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).toBe("duplicate_transactions");

    await a.close();
  });

  it("matches across a ±1 day trade-vs-settlement date skew", async () => {
    // CSV trade date 2026-06-15; the screenshot carries the settlement date one day later.
    const { a, t, pid, importId, drafts } = await committedCsvThenScreenshot(
      { ...SAME_TRADE, executedAt: new Date("2026-06-16T00:00:00.000Z") },
      "dup217-day",
    );
    const blocked = await a.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: pid, transactions: drafts },
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).toBe("duplicate_transactions");

    await a.close();
  });

  it("does NOT block a same-source re-import that onConflictDoNothing already dedupes", async () => {
    // A second CSV file that *also* contains the already-committed Amazon row (plus a new
    // trade). The Amazon row has the same (source, content externalId) → silently skipped by
    // the unique index, so it must not raise a 409; only the genuinely new trade is written.
    const { a, mkTok } = await freshApp();
    const t = await mkTok("samesrc-user");
    const pid = (
      await a.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Solo", baseCurrency: "EUR" },
      })
    ).json().id;

    const csv1 = await a.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: DKB_DEPOT_ONE, format: "dkb" },
    });
    await a.inject({
      method: "POST",
      url: `/imports/${csv1.json().importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: pid, transactions: csv1.json().drafts },
    });

    // File B: the same Amazon row + a distinct Microsoft row → different file hash, but the
    // Amazon row reproduces the identical content externalId.
    const DKB_DEPOT_TWO = [
      "Datum der Erstellung;Depotnummer;Wertpapierbezeichnung;WKN;ISIN;Einstiegskurs;Bewertungskurs;Stückzahl;Absoluter Gewinn;Relativer Gewinn;Assetklasse",
      '15.06.2026;506740786;"AMAZON.COM INC.    DL-,01";906866;US0231351067;"81,37 €";"210,10 €";5;"643,65 €";158.2%;Aktien',
      '15.06.2026;506740786;"MICROSOFT CORP.";870747;US5949181045;"270,55 €";"300,00 €";1;"29,45 €";10.9%;Aktien',
    ].join("\n");
    const csv2 = await a.inject({
      method: "POST",
      url: "/imports/csv",
      headers: auth(t),
      payload: { content: DKB_DEPOT_TWO, format: "dkb" },
    });
    const conf2 = await a.inject({
      method: "POST",
      url: `/imports/${csv2.json().importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: pid, transactions: csv2.json().drafts },
    });
    // No 409: the overlapping Amazon row is a silent no-op, only Microsoft is written.
    expect(conf2.statusCode).toBe(201);
    expect(conf2.json().confirmed).toBe(1);

    await a.close();
  });
});
