import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { screenshotImports, transactions, portfolios } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { getDb, closeDb } from "../../src/db/client.js";
import { ISSUER, AUDIENCE, auth, CSV, type App } from "./imports-fixture.js";

let app: App;
let privateKey: CryptoKey;

async function token(sub: string) {
  return new SignJWT({ email: `${sub}@example.com` })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}

describe("CSV import → confirm flow (confirm)", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    // This block shares one app across many tests, so the global rate limiter (default
    // 100/min) accumulates and would 429 later tests. Lift it for the suite.
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("persists a per-upload-step batchId on the import row and returns it in the list", async () => {
    const t = await token("batch-id-user");
    const batchId = crypto.randomUUID();
    const imp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv?batchId=${batchId}`,
        headers: auth(t),
        payload: { content: `${CSV}\n# batch tag` },
      })
    ).json();
    const rows = (
      await app.inject({ method: "GET", url: "/imports", headers: auth(t) })
    ).json() as Array<{
      id: string;
      batchId: string | null;
    }>;
    expect(rows.find((r) => r.id === imp.importId)!.batchId).toBe(batchId);
  });

  it("counts a pytr sync anchor's real materialized transactions instead of its always-empty parsedJson.drafts (#0-items display bug)", async () => {
    // Post-draft-transactions-unification, TR/IBKR sync writes a single stable "anchor"
    // screenshotImports row whose parsedJson.drafts is always [] by design — the actual
    // drafts are materialized straight into `transactions` with status='draft' instead of
    // being staged in the collector (see services/pytr/sync.ts). Reading drafts.length for
    // that row always showed "0 items" in the imports list, even with real transactions.
    const t = await token("pytr-anchor-count-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "PytrAnchorCount", baseCurrency: "EUR" },
      })
    ).json().id;
    const db = getDb();
    const [{ userId }] = await db
      .select({ userId: portfolios.userId })
      .from(portfolios)
      .where(eq(portfolios.id, portfolioId));
    const [anchor] = await db
      .insert(screenshotImports)
      .values({
        userId,
        portfolioId,
        parser: "pytr",
        parsedJson: { drafts: [], errors: [] },
        status: "draft",
      })
      .returning();
    await db.insert(transactions).values([
      {
        portfolioId,
        instrumentId: null,
        type: "deposit",
        quantity: "0",
        price: "500",
        fees: "0",
        currency: "EUR",
        executedAt: new Date("2026-03-02T10:00:00.000Z"),
        source: "pytr",
        importId: anchor.id,
        status: "draft",
        externalId: "anchor-tx-1",
      },
      {
        portfolioId,
        instrumentId: null,
        type: "withdrawal",
        quantity: "0",
        price: "50",
        fees: "0",
        currency: "EUR",
        executedAt: new Date("2026-03-03T10:00:00.000Z"),
        source: "pytr",
        importId: anchor.id,
        status: "draft",
        externalId: "anchor-tx-2",
      },
    ]);
    const rows = (
      await app.inject({ method: "GET", url: "/imports", headers: auth(t) })
    ).json() as Array<{
      id: string;
      parser: string;
      count: number;
    }>;
    const row = rows.find((r) => r.id === anchor.id)!;
    expect(row.parser).toBe("pytr");
    expect(row.count).toBe(2);
  });

  it("returns existing draft import on re-upload of identical CSV", async () => {
    const t = await token("fingerprint-draft-user");
    const _portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "FpDraft", baseCurrency: "IDR" },
      })
    ).json().id;

    const first = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(first.importId).toBeDefined();

    // Second upload of the same content → same importId, alreadyExists flag.
    const second = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(second.importId).toBe(first.importId);
    expect(second.alreadyExists).toBe(true);
    expect(second.alreadyConfirmed).toBeFalsy();

    // Only one row in the import list (per-user dedup prevents a second row).
    const list = await app.inject({ method: "GET", url: "/imports", headers: auth(t) });
    expect(list.json()).toHaveLength(1);
  });

  it("returns alreadyConfirmed when re-uploading a confirmed CSV", async () => {
    const t = await token("fingerprint-confirmed-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "FpConf", baseCurrency: "IDR" },
      })
    ).json().id;

    const imp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    await app.inject({
      method: "POST",
      url: `/imports/${imp.importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: imp.drafts },
    });

    const second = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(second.importId).toBe(imp.importId);
    expect(second.alreadyConfirmed).toBe(true);
    expect(second.alreadyExists).toBeFalsy();
    expect(second.drafts).toHaveLength(0);
  });

  it("re-imports a confirmed CSV after its transactions were all deleted (#229)", async () => {
    const t = await token("redup-after-delete-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Redup", baseCurrency: "IDR" },
      })
    ).json().id;

    const imp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    const confirm = await app.inject({
      method: "POST",
      url: `/imports/${imp.importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: imp.drafts },
    });
    expect(confirm.statusCode).toBe(201);
    const ids = (confirm.json().transactions as Array<{ id: string }>).map((x) => x.id);
    expect(ids.length).toBeGreaterThan(0);

    // While the transactions still exist the file-level guard blocks the re-upload (as before).
    const blocked = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(blocked.alreadyConfirmed).toBe(true);
    expect(blocked.drafts).toHaveLength(0);

    // Delete every transaction the import created.
    const del = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions/bulk-delete`,
      headers: auth(t),
      payload: { ids },
    });
    expect(del.json().deleted).toBe(ids.length);

    // Re-upload now: the confirmed import is stale (no live rows) → a fresh draft, no block.
    const reImp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(reImp.alreadyConfirmed).toBeFalsy();
    expect(reImp.drafts.length).toBeGreaterThan(0);
    expect(reImp.importId).not.toBe(imp.importId);

    // The stale confirmed import was superseded (marked discarded) so it won't re-block.
    const list = (
      await app.inject({ method: "GET", url: "/imports", headers: auth(t) })
    ).json() as Array<{
      id: string;
      status: string;
    }>;
    expect(list.find((r) => r.id === imp.importId)?.status).toBe("discarded");
    expect(list.find((r) => r.id === reImp.importId)?.status).toBe("draft");
  });

  it("force-re-imports a confirmed CSV even when its transactions survive (#229)", async () => {
    const t = await token("force-reimport-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "ForceReimport", baseCurrency: "IDR" },
      })
    ).json().id;

    const imp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    await app.inject({
      method: "POST",
      url: `/imports/${imp.importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: imp.drafts },
    });

    // No force → blocked even though it's the same file.
    const blocked = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(blocked.alreadyConfirmed).toBe(true);

    // force=true → fresh drafts despite the surviving transactions. Any economic
    // duplicate is re-surfaced at confirm time (acknowledgeDuplicates), not here.
    const forced = (
      await app.inject({
        method: "POST",
        url: `/imports/csv?force=true`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(forced.alreadyConfirmed).toBeFalsy();
    expect(forced.drafts.length).toBeGreaterThan(0);
    expect(forced.importId).not.toBe(imp.importId);
  });

  it("allows re-import after discarding (discarded imports do not block)", async () => {
    const t = await token("fingerprint-discard-user");
    const _portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "FpDiscard", baseCurrency: "IDR" },
      })
    ).json().id;

    const first = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    await app.inject({
      method: "POST",
      url: `/imports/${first.importId}/discard`,
      headers: auth(t),
    });

    // Same content after discard → new import, no alreadyExists/alreadyConfirmed.
    const second = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(second.importId).not.toBe(first.importId);
    expect(second.alreadyExists).toBeFalsy();
    expect(second.alreadyConfirmed).toBeFalsy();
  });

  it("different CSV content creates a new import (hash is content-sensitive)", async () => {
    const t = await token("fingerprint-diff-user");
    const _portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "FpDiff", baseCurrency: "IDR" },
      })
    ).json().id;

    const first = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();

    const CSV2 = `date,action,assetClass,ticker,name,quantity,unit,price,fees,currency\n2026-02-01,buy,equity,BMRI,Bank Mandiri,200,shares,6000,0,IDR`;
    const second = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV2 },
      })
    ).json();
    expect(second.importId).not.toBe(first.importId);
    expect(second.alreadyExists).toBeFalsy();
  });

  it("assigns deterministic content-hash externalIds to generic CSV drafts", async () => {
    const t = await token("hash-user");
    const _portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "HashTest", baseCurrency: "IDR" },
      })
    ).json().id;

    // First parse.
    const imp1 = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    const id1 = imp1.drafts[0].externalId as string;
    expect(id1).toMatch(/^csv:[0-9a-f]+:0$/);

    // Second parse of the same content produces the same id.
    const imp2 = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(imp2.drafts[0].externalId).toBe(id1);
  });

  it("assigns distinct occ-suffixed ids to N identical rows in the same CSV", async () => {
    const t = await token("occ-user");
    const _portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "OccTest", baseCurrency: "IDR" },
      })
    ).json().id;

    // Three identical rows.
    const header = "date,action,assetClass,ticker,name,quantity,unit,price,fees,currency";
    const row = "2026-01-15,buy,equity,BBCA,Bank Central Asia,100,shares,9500,0,IDR";
    const tripleCSV = `${header}\n${row}\n${row}\n${row}`;

    const imp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: tripleCSV },
      })
    ).json();

    const ids = imp.drafts.map((d: { externalId: string }) => d.externalId);
    expect(ids).toHaveLength(3);
    // All share the same hash prefix but differ by occ suffix.
    expect(ids[0]).toMatch(/:0$/);
    expect(ids[1]).toMatch(/:1$/);
    expect(ids[2]).toMatch(/:2$/);
    // Hash prefix is identical across all three.
    const prefix = (ids[0] as string).replace(/:0$/, "");
    expect(ids[1]).toBe(`${prefix}:1`);
    expect(ids[2]).toBe(`${prefix}:2`);
  });

  it("re-confirming the same CSV writes each transaction exactly once", async () => {
    const t = await token("dedup-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "DedupTest", baseCurrency: "IDR" },
      })
    ).json().id;

    // First import + confirm.
    const imp1 = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    const confirm1 = await app.inject({
      method: "POST",
      url: `/imports/${imp1.importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: imp1.drafts },
    });
    expect(confirm1.json().confirmed).toBe(1);

    // Re-uploading the same CSV returns the confirmed import (file fingerprint),
    // preventing a duplicate draft from being created in the first place.
    const imp2 = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(imp2.alreadyConfirmed).toBe(true);
    expect(imp2.importId).toBe(imp1.importId);

    // Holdings unchanged — still one position.
    const holdings = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/holdings`,
      headers: auth(t),
    });
    expect(holdings.json().holdings).toHaveLength(1);
  });

  it("partial-then-rest confirm writes each unique transaction exactly once", async () => {
    const t = await token("partial-dedup-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "PartialDedup", baseCurrency: "IDR" },
      })
    ).json().id;

    // Two different rows so we can confirm one then the other.
    const header = "date,action,assetClass,ticker,name,quantity,unit,price,fees,currency";
    const twoRowCSV = [
      header,
      "2026-01-15,buy,equity,BBCA,Bank Central Asia,100,shares,9500,0,IDR",
      "2026-01-16,buy,equity,BMRI,Bank Mandiri,200,shares,6000,0,IDR",
    ].join("\n");

    const imp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: twoRowCSV },
      })
    ).json();

    // Confirm first draft only.
    const c1 = await app.inject({
      method: "POST",
      url: `/imports/${imp.importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: [imp.drafts[0]] },
    });
    expect(c1.json().confirmed).toBe(1);

    // Re-use the same import to confirm the second draft.
    const c2 = await app.inject({
      method: "POST",
      url: `/imports/${imp.importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: [imp.drafts[1]] },
    });
    expect(c2.json().confirmed).toBe(1);

    // After both drafts are confirmed the import is fully confirmed (409 on re-confirm).
    const c3 = await app.inject({
      method: "POST",
      url: `/imports/${imp.importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: [imp.drafts[0]] },
    });
    expect(c3.statusCode).toBe(409);

    // Two distinct holdings (BBCA + BMRI).
    const holdings = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/holdings`,
      headers: auth(t),
    });
    expect(holdings.json().holdings).toHaveLength(2);
  });

  it("auto-detects and imports an IBKR Flex Trades CSV", async () => {
    const t = await token("ibkr-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "IBKR", baseCurrency: "USD" },
      })
    ).json().id;

    const ibkr = [
      "Symbol,DateTime,Quantity,TradePrice,IBCommission,CurrencyPrimary,AssetClass,Description,TradeID",
      'AAPL,"20260115;093000",10,190.50,-1.00,USD,STK,"APPLE INC",111',
      'TSLA,"20260116;100000",-5,250.00,-1.25,USD,STK,"TESLA INC",112',
    ].join("\n");

    const imp = await app.inject({
      method: "POST",
      url: `/imports/csv`,
      headers: auth(t),
      payload: { content: ibkr }, // format omitted → auto
    });
    expect(imp.statusCode).toBe(201);
    expect(imp.json().drafts).toHaveLength(2);

    const confirm = await app.inject({
      method: "POST",
      url: `/imports/${imp.json().importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: imp.json().drafts },
    });
    expect(confirm.statusCode).toBe(201);
    const txns = confirm.json().transactions as Array<{ type: string; source: string }>;
    expect(txns.map((x) => x.type).sort()).toEqual(["buy", "sell"]);
    expect(txns.every((x) => x.source === "csv")).toBe(true);
  });

  it("rejects confirming into another user's portfolio (ownership check at confirm)", async () => {
    const tA = await token("imp-a");
    const tB = await token("imp-b");
    const portfolioIdA = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(tA),
        payload: { name: "A" },
      })
    ).json().id;

    // User B can upload without a portfolio (uploads are now portfolio-agnostic).
    const imp = await app.inject({
      method: "POST",
      url: `/imports/csv`,
      headers: auth(tB),
      payload: { content: CSV },
    });
    expect(imp.statusCode).toBe(201);
    const { importId, drafts } = imp.json();

    // But B cannot confirm into A's portfolio.
    const res = await app.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(tB),
      payload: { portfolioId: portfolioIdA, transactions: drafts },
    });
    expect(res.statusCode).toBe(404);
  });

  it("rejects confirm when no portfolioId in body and none stored on import (400)", async () => {
    const t = await token("no-pid-user");
    const imp = await app.inject({
      method: "POST",
      url: `/imports/csv`,
      headers: auth(t),
      payload: { content: CSV },
    });
    expect(imp.statusCode).toBe(201);
    const { importId, drafts } = imp.json();
    // No portfolioId in body, none stored (new-style upload).
    const res = await app.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { transactions: drafts },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("portfolio_required");
  });

  it("same CSV uploaded to two different portfolios is deduped per-user (blocked)", async () => {
    const t = await token("cross-portfolio-dedup-user");
    const p1 = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "P1" },
      })
    ).json().id;
    const p2 = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "P2" },
      })
    ).json().id;

    // First upload — creates a draft.
    const first = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(first.importId).toBeDefined();

    // Second upload of the same content — blocked, returns same importId.
    const second = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(second.importId).toBe(first.importId);
    expect(second.alreadyExists).toBe(true);

    // Confirm first import into portfolio 1.
    await app.inject({
      method: "POST",
      url: `/imports/${first.importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId: p1, transactions: first.drafts },
    });

    // Third upload of the same content — now blocked as already confirmed.
    const third = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: CSV },
      })
    ).json();
    expect(third.alreadyConfirmed).toBe(true);
    expect(third.importId).toBe(first.importId);

    // Different user — same content is NOT deduped against user 1.
    const other = await token("cross-portfolio-other");
    const otherImp = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(other),
        payload: { content: CSV },
      })
    ).json();
    expect(otherImp.importId).not.toBe(first.importId);
    expect(otherImp.alreadyExists).toBeFalsy();

    void p2; // both portfolios were created
  });

  // IDX KIK ETF upgrade (#120): a CSV draft whose type is mutual_fund but whose ticker
  // matches the IDX ETF convention should be stored as etf, not mutual_fund.
  it("classifies an IDX KIK ETF ticker (XIIT) as etf even when the CSV row says mutual_fund", async () => {
    const t = await token("idx-etf-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "ETF Portfolio", baseCurrency: "IDR" },
      })
    ).json().id;

    const etfCsv = [
      "date,action,assetClass,ticker,name,quantity,unit,price,fees,currency",
      "2026-01-15,buy,mutual_fund,XIIT,Premier ETF IDX30,100,shares,1500,0,IDR",
    ].join("\n");

    const { importId, drafts } = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: etfCsv },
      })
    ).json();
    expect(drafts).toHaveLength(1);

    const confirm = await app.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: drafts },
    });
    expect(confirm.statusCode).toBe(201);

    // The stored instrument must be classed etf (not mutual_fund).
    const found = (
      await app.inject({
        method: "GET",
        url: `/instruments?q=XIIT`,
        headers: auth(t),
      })
    ).json() as { symbol: string; assetClass: string }[];
    expect(found.length).toBeGreaterThan(0);
    expect(found[0].assetClass).toBe("etf");
  });

  it("keeps a genuine open-end reksa dana (non-ETF ticker) as mutual_fund after CSV confirm", async () => {
    const t = await token("idx-fund-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Fund Portfolio", baseCurrency: "IDR" },
      })
    ).json().id;

    // SCHRODER is a fund code that doesn't match the X / R- pattern.
    const fundCsv = [
      "date,action,assetClass,ticker,name,quantity,unit,price,fees,currency",
      "2026-01-15,buy,mutual_fund,SCHRODER,Schroder Dana Prestasi,100,shares,20000,0,IDR",
    ].join("\n");

    const { importId, drafts } = (
      await app.inject({
        method: "POST",
        url: `/imports/csv`,
        headers: auth(t),
        payload: { content: fundCsv },
      })
    ).json();
    expect(drafts).toHaveLength(1);

    const confirm = await app.inject({
      method: "POST",
      url: `/imports/${importId}/confirm`,
      headers: auth(t),
      payload: { portfolioId, transactions: drafts },
    });
    expect(confirm.statusCode).toBe(201);

    const found = (
      await app.inject({
        method: "GET",
        url: `/instruments?q=SCHRODER`,
        headers: auth(t),
      })
    ).json() as { symbol: string; assetClass: string }[];
    expect(found.length).toBeGreaterThan(0);
    expect(found[0].assetClass).toBe("mutual_fund");
  });
});
