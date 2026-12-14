import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { portfolios, transactions } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { getDb, closeDb } from "../../src/db/client.js";

/**
 * The cash boundary in the transaction list.
 *
 * Cash transactions are always imported — the portfolio's `cashCounted` toggle decides
 * whether they are *counted* (net worth, cash balance, contributions) and whether they are
 * *shown* here. For an invest-only (cash-outside) portfolio the list is the securities
 * ledger, so the pure cash rows are filtered out of the query.
 *
 * The rows themselves are always in the database: every derivation reads them from there
 * directly, never through this route — so the tax, anomaly and summary figures are
 * unaffected by the filter.
 */

const ISSUER = "https://auth.test/o/p/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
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

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function makePortfolio(t: string, name: string, cashCounted: boolean) {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name, baseCurrency: "EUR", cashCounted },
  });
  expect(res.statusCode).toBe(201);
  return res.json().id as string;
}

async function insertTx(opts: {
  portfolioId: string;
  type: string;
  price: string;
  day?: number;
  status?: "normal" | "draft" | "archived" | "cash_neutral";
}) {
  const [row] = await getDb()
    .insert(transactions)
    .values({
      portfolioId: opts.portfolioId,
      instrumentId: null,
      type: opts.type as never,
      quantity: opts.type === "buy" ? "5" : "0",
      price: opts.price,
      fees: "0",
      currency: "EUR",
      status: opts.status ?? "normal",
      executedAt: new Date(Date.UTC(2026, 0, 1 + (opts.day ?? 0))),
    })
    .returning();
  return row;
}

describe("transaction list — the cash boundary", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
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

  beforeEach(async () => {
    await getDb().delete(transactions);
  });

  it("hides the cash rows of an invest-only portfolio and shows them when the toggle is on", async () => {
    const t = await token("cash-boundary-user");
    const pid = await makePortfolio(t, "Invest only", false);
    await insertTx({ portfolioId: pid, type: "buy", price: "100" });
    await insertTx({ portfolioId: pid, type: "deposit", price: "500" });
    await insertTx({ portfolioId: pid, type: "withdrawal", price: "12.5" });

    const hidden = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/transactions`,
      headers: auth(t),
    });
    expect(hidden.statusCode).toBe(200);
    const body = hidden.json();
    // Only the buy is part of the view.
    expect(body.total).toBe(1);
    expect(body.rows.map((r: { type: string }) => r.type)).toEqual(["buy"]);
    // The rows, the total and the draft count all describe the same filtered set.
    expect(body.draftCount).toBe(0);

    // Flip the boundary: the cash rows are still in the database and now show up.
    await getDb().update(portfolios).set({ cashCounted: true }).where(eq(portfolios.id, pid));

    const shown = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/transactions`,
      headers: auth(t),
    });
    expect(shown.json().total).toBe(3);
    expect(
      shown
        .json()
        .rows.map((r: { type: string }) => r.type)
        .sort(),
    ).toEqual(["buy", "deposit", "withdrawal"]);
  });

  it("an explicit ids lookup returns a hidden cash row (a drill-down from a figure that counts it)", async () => {
    // E.g. a broker's tax-optimisation refund, booked as a deposit with tax on it: the tax
    // summary's withheld buckets count it and list its id, so `?ids=` must open it.
    const t = await token("cash-boundary-ids");
    const pid = await makePortfolio(t, "Invest only ids", false);
    await insertTx({ portfolioId: pid, type: "buy", price: "100" });
    const dep = await insertTx({ portfolioId: pid, type: "deposit", price: "3.56", day: 1 });
    for (const url of [
      `/portfolios/${pid}/transactions?page=1&pageSize=10&ids=${dep!.id}`,
      `/networth/transactions?page=1&pageSize=10&ids=${dep!.id}`,
      `/networth/transactions/export?ids=${dep!.id}`,
    ]) {
      const res = await app.inject({ method: "GET", url, headers: auth(t) });
      expect(res.statusCode, url).toBe(200);
      if (url.includes("/export")) {
        expect(res.body.trimEnd().split("\r\n"), url).toHaveLength(2);
      } else {
        expect(res.json().total, url).toBe(1);
        expect(res.json().rows[0].id, url).toBe(dep!.id);
      }
    }
    // Without ids the boundary still hides it.
    const list = await app.inject({
      method: "GET",
      url: `/networth/transactions?page=1&pageSize=10`,
      headers: auth(t),
    });
    expect(list.json().total).toBe(1);
  });

  it("recomputes the list after the toggle flips, even when the list was already cached", async () => {
    const t = await token("cash-boundary-cache-user");
    const pid = await makePortfolio(t, "Invest only cached", false);
    await insertTx({ portfolioId: pid, type: "buy", price: "100" });
    await insertTx({ portfolioId: pid, type: "deposit", price: "500" });

    // Warm the cache with the cash-outside view.
    const before = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/transactions`,
      headers: auth(t),
    });
    expect(before.json().total).toBe(1);

    await getDb().update(portfolios).set({ cashCounted: true }).where(eq(portfolios.id, pid));

    // The boundary is part of the cache key, so the flip is not served from the cache.
    const after = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/transactions`,
      headers: auth(t),
    });
    expect(after.json().total).toBe(2);
  });

  it("keeps the hand-authored adjustment and the loan rows visible", async () => {
    const t = await token("cash-boundary-adjustment-user");
    const pid = await makePortfolio(t, "Invest only adjustment", false);
    await insertTx({ portfolioId: pid, type: "buy", price: "100" });
    await insertTx({ portfolioId: pid, type: "deposit", price: "500" });
    await insertTx({ portfolioId: pid, type: "adjustment", price: "25" });
    await insertTx({ portfolioId: pid, type: "loan_drawdown", price: "1000" });

    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/transactions`,
      headers: auth(t),
    });
    // Only the pure cash movement is hidden: the adjustment and the loan rows stay.
    expect(res.json().total).toBe(3);
    expect(
      res
        .json()
        .rows.map((r: { type: string }) => r.type)
        .sort(),
    ).toEqual(["adjustment", "buy", "loan_drawdown"]);
  });

  it("counts the cash the moment the toggle flips — no re-import, no re-sync", async () => {
    const t = await token("cash-boundary-networth-user");
    const pid = await makePortfolio(t, "Invest only net worth", false);
    await insertTx({ portfolioId: pid, type: "deposit", price: "500" });

    const before = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/summary`,
      headers: auth(t),
    });
    expect(before.statusCode).toBe(200);
    // Cash outside the boundary: not tracked, not part of the net worth.
    expect(before.json().cashTracked).toBe(false);
    expect(before.json().netWorth).toBe("0");

    await getDb().update(portfolios).set({ cashCounted: true }).where(eq(portfolios.id, pid));

    const after = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/summary`,
      headers: auth(t),
    });
    // The row was already there — the flip is all it takes.
    expect(after.json().cashTracked).toBe(true);
    expect(after.json().netWorth).toBe("500");
  });

  it("hides each portfolio's cash rows by that portfolio's own boundary in the networth scope", async () => {
    const t = await token("cash-boundary-networth-user");
    const outside = await makePortfolio(t, "Invest only", false);
    const inside = await makePortfolio(t, "Savings", true);
    await insertTx({ portfolioId: outside, type: "buy", price: "100" });
    await insertTx({ portfolioId: outside, type: "deposit", price: "500" });
    await insertTx({ portfolioId: inside, type: "buy", price: "100" });
    await insertTx({ portfolioId: inside, type: "deposit", price: "500" });

    const res = await app.inject({
      method: "GET",
      url: "/networth/transactions",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const rows = res.json().rows as Array<{ type: string; portfolioId: string }>;
    // The invest-only portfolio's deposit is hidden; the savings portfolio's is shown.
    expect(rows.filter((r) => r.type === "deposit").map((r) => r.portfolioId)).toEqual([inside]);
    expect(rows.filter((r) => r.type === "buy")).toHaveLength(2);
  });

  it("shows draft cash rows of an invest-only portfolio, leaves summary unchanged, and hides them once confirmed", async () => {
    const t = await token("cash-boundary-draft-user");
    const pid = await makePortfolio(t, "Invest only drafts", false);
    await insertTx({ portfolioId: pid, type: "buy", price: "100", day: 0 });
    await insertTx({ portfolioId: pid, type: "deposit", price: "500", day: 1 });
    const draftDeposit = await insertTx({
      portfolioId: pid,
      type: "deposit",
      price: "250",
      day: 2,
      status: "draft",
    });
    const draftWithdrawal = await insertTx({
      portfolioId: pid,
      type: "withdrawal",
      price: "50",
      day: 3,
      status: "draft",
    });

    // Both transaction lists show the draft cash rows, count them in draftCount, and keep
    // confirmed cash rows hidden and summary unchanged (only the confirmed buy: 5 * 100 = 500).
    const pfList = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/transactions`,
      headers: auth(t),
    });
    expect(pfList.statusCode).toBe(200);
    expect(pfList.json().total).toBe(3);
    expect(pfList.json().draftCount).toBe(2);
    expect(pfList.json().summary).toMatchObject({
      totalInvested: "500",
      totalProceeds: "0",
      totalIncome: "0",
    });
    expect(pfList.json().rows.map((r: { id: string }) => r.id)).toContain(draftDeposit!.id);
    expect(pfList.json().rows.map((r: { id: string }) => r.id)).toContain(draftWithdrawal!.id);

    const pfDrafts = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/transactions?status=draft`,
      headers: auth(t),
    });
    expect(pfDrafts.statusCode).toBe(200);
    expect(pfDrafts.json().total).toBe(2);
    expect(pfDrafts.json().draftCount).toBe(2);
    expect(pfDrafts.json().summary).toEqual(pfList.json().summary);
    expect(new Set(pfDrafts.json().rows.map((r: { id: string }) => r.id))).toEqual(
      new Set([draftDeposit!.id, draftWithdrawal!.id]),
    );

    const nwList = await app.inject({
      method: "GET",
      url: "/networth/transactions",
      headers: auth(t),
    });
    expect(nwList.statusCode).toBe(200);
    expect(nwList.json().total).toBe(3);
    expect(nwList.json().draftCount).toBe(2);
    const nwSummaryBefore = nwList.json().summary;
    expect(nwList.json().rows.map((r: { id: string }) => r.id)).toContain(draftDeposit!.id);
    expect(nwList.json().rows.map((r: { id: string }) => r.id)).toContain(draftWithdrawal!.id);

    const nwDrafts = await app.inject({
      method: "GET",
      url: "/networth/transactions?status=draft",
      headers: auth(t),
    });
    expect(nwDrafts.statusCode).toBe(200);
    expect(nwDrafts.json().total).toBe(2);
    expect(nwDrafts.json().draftCount).toBe(2);
    expect(new Set(nwDrafts.json().rows.map((r: { id: string }) => r.id))).toEqual(
      new Set([draftDeposit!.id, draftWithdrawal!.id]),
    );

    // Both CSV exports share hideCashRows and include the draft cash rows with status=draft.
    const nwExport = await app.inject({
      method: "GET",
      url: "/networth/transactions/export",
      headers: auth(t),
    });
    expect(nwExport.statusCode).toBe(200);
    const nwExportLines = nwExport.body.trimEnd().split("\r\n");
    expect(nwExportLines).toHaveLength(4);
    expect(nwExportLines.some((l) => l.includes(",deposit,") && l.endsWith(",draft"))).toBe(true);
    expect(nwExportLines.some((l) => l.includes(",withdrawal,") && l.endsWith(",draft"))).toBe(
      true,
    );

    const pfDraftsExport = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/transactions/export?status=draft`,
      headers: auth(t),
    });
    expect(pfDraftsExport.statusCode).toBe(200);
    const pfDraftsExportLines = pfDraftsExport.body.trimEnd().split("\r\n");
    expect(pfDraftsExportLines).toHaveLength(3);
    expect(pfDraftsExportLines.some((l) => l.includes(",deposit,") && l.endsWith(",draft"))).toBe(
      true,
    );
    expect(
      pfDraftsExportLines.some((l) => l.includes(",withdrawal,") && l.endsWith(",draft")),
    ).toBe(true);

    // Confirming via resolve-drafts hides them again in both lists and leaves summary unchanged.
    const resolve = await app.inject({
      method: "POST",
      url: `/portfolios/${pid}/transactions/resolve-drafts`,
      headers: auth(t),
      payload: { ids: [draftDeposit!.id, draftWithdrawal!.id], action: "confirm" },
    });
    expect(resolve.statusCode).toBe(200);
    expect(resolve.json().updated).toBe(2);

    const pfAfter = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/transactions`,
      headers: auth(t),
    });
    expect(pfAfter.statusCode).toBe(200);
    expect(pfAfter.json().total).toBe(1);
    expect(pfAfter.json().draftCount).toBe(0);
    expect(pfAfter.json().summary).toEqual(pfList.json().summary);

    const pfDraftsAfter = await app.inject({
      method: "GET",
      url: `/portfolios/${pid}/transactions?status=draft`,
      headers: auth(t),
    });
    expect(pfDraftsAfter.statusCode).toBe(200);
    expect(pfDraftsAfter.json().total).toBe(0);
    expect(pfDraftsAfter.json().draftCount).toBe(0);

    const nwAfter = await app.inject({
      method: "GET",
      url: "/networth/transactions",
      headers: auth(t),
    });
    expect(nwAfter.statusCode).toBe(200);
    expect(nwAfter.json().total).toBe(1);
    expect(nwAfter.json().draftCount).toBe(0);
    expect(nwAfter.json().summary).toEqual(nwSummaryBefore);
  });
});
