/**
 * `firstTransactionDate` and `annualTaxReportExpected` on GET /portfolios: derived from each
 * depot's confirmed transactions, for the Documents coverage grid.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { instruments, transactions } from "@portfolio/db";
import { app, token, auth, setupApiApp, teardownApiApp } from "./api-fixture.js";

type Depot = {
  id: string;
  name: string;
  firstTransactionDate: string | null;
  annualTaxReportExpected: boolean;
};

let equityId: string;
let goldId: string;

beforeAll(async () => {
  await setupApiApp();
  const rows = await app.db
    .insert(instruments)
    .values([
      { symbol: "FACTEQ", market: "IDX", assetClass: "equity", currency: "IDR", name: "Equity" },
      {
        symbol: "FACTAU",
        market: "XAU",
        assetClass: "gold",
        unit: "grams",
        currency: "IDR",
        name: "Gold",
      },
    ])
    .returning();
  equityId = rows[0].id;
  goldId = rows[1].id;
});

afterAll(async () => {
  await teardownApiApp();
});

async function depot(t: string, name: string): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name, baseCurrency: "IDR" },
  });
  return (res.json() as { id: string }).id;
}

async function book(
  portfolioId: string,
  executedAt: string,
  instrumentId: string | null,
  status: "normal" | "cash_neutral" | "draft" | "archived" = "normal",
) {
  await app.db.insert(transactions).values({
    portfolioId,
    instrumentId,
    type: instrumentId ? ("buy" as const) : ("deposit" as const),
    status,
    quantity: instrumentId ? "1" : "0",
    price: instrumentId ? "100" : "0",
    currency: "IDR",
    executedAt: new Date(executedAt),
    source: "manual",
  });
}

async function list(t: string): Promise<Record<string, Depot>> {
  const res = await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) });
  return Object.fromEntries((res.json() as Depot[]).map((p) => [p.name, p]));
}

describe("GET /portfolios depot facts", () => {
  it("dates a depot from its earliest confirmed row, in UTC", async () => {
    const t = await token("facts-date");
    const equity = await depot(t, "equity");
    await book(equity, "2023-03-05T12:00:00Z", equityId);
    await book(equity, "2020-01-01T12:00:00Z", equityId, "draft");
    await book(equity, "2021-01-01T12:00:00Z", equityId, "archived");
    const offset = await depot(t, "offset");
    await book(offset, "2022-12-31T23:30:00-02:00", equityId, "cash_neutral");
    await depot(t, "empty");
    const unconfirmed = await depot(t, "unconfirmed");
    await book(unconfirmed, "2023-01-01T12:00:00Z", equityId, "draft");

    const depots = await list(t);
    expect(depots.equity).toMatchObject({
      firstTransactionDate: "2023-03-05",
      annualTaxReportExpected: true,
    });
    expect(depots.offset.firstTransactionDate).toBe("2023-01-01");
    for (const name of ["empty", "unconfirmed"]) {
      expect(depots[name]).toMatchObject({
        firstTransactionDate: null,
        annualTaxReportExpected: false,
      });
    }
  });

  it("expects no annual report from a gold-only depot", async () => {
    const t = await token("facts-gold");
    const gold = await depot(t, "gold");
    await book(gold, "2024-01-01T12:00:00Z", null);
    await book(gold, "2024-01-02T12:00:00Z", goldId);
    // A draft equity row does not make the depot a mixed one.
    await book(gold, "2024-01-03T12:00:00Z", equityId, "draft");
    const mixed = await depot(t, "mixed");
    await book(mixed, "2024-01-01T12:00:00Z", goldId);
    await book(mixed, "2024-01-02T12:00:00Z", equityId);
    const cash = await depot(t, "cash");
    await book(cash, "2024-01-01T12:00:00Z", null);

    const depots = await list(t);
    expect(depots.gold.annualTaxReportExpected).toBe(false);
    expect(depots.mixed.annualTaxReportExpected).toBe(true);
    expect(depots.cash.annualTaxReportExpected).toBe(true);
  });

  it("never shows another user's depots", async () => {
    const owner = await token("facts-owner");
    await book(await depot(owner, "private"), "2019-01-01T12:00:00Z", equityId);
    const other = await token("facts-stranger");
    await depot(other, "mine");

    const depots = await list(other);
    expect(Object.keys(depots)).toEqual(["mine"]);
    expect(depots.mine.firstTransactionDate).toBeNull();
  });
});
