import { describe, it, expect, vi } from "vitest";
import { createApiClient, ApiError } from "../src/index.js";

const holding = {
  instrumentId: "i1",
  quantity: "10",
  avgCost: "100",
  costBasis: "1000",
  realizedPnL: "0",
  costCurrency: "EUR",
  price: "110",
  currency: "EUR",
  marketValue: "1100",
  unrealizedPnL: "100",
  marketValueDisplay: "1100",
  costBasisDisplay: "1000",
  unrealizedPnLDisplay: "100",
  previousClose: null,
  dayChange: null,
  dayChangePct: null,
  ytdChangePct: "25",
  instrument: null,
};

const valuation = {
  displayCurrency: "EUR",
  holdings: [holding],
  cash: {},
  cashTracked: false,
  cashDisplay: {},
  idleCash: {},
  idleCashDisplay: {},
  netWorth: "1100",
  totalCost: "1000",
  totalMarketValue: "1100",
  totalUnrealizedPnL: "100",
  totalRealizedPnL: "0",
  totalLiabilities: "0",
  totalIncome: "0",
  totalDayChange: "0",
  exposureByCurrency: { EUR: "1100" },
  fxMissingCurrencies: [],
  gain: {
    displayCurrency: "EUR",
    boundary: "outside",
    value: "1100",
    costOfOpen: "1000",
    netContributed: "1000",
    unrealized: "100",
    realized: "0",
    income: "0",
  },
};

const networth = {
  ...valuation,
  byPortfolio: [
    {
      portfolioId: "p1",
      name: "Depot",
      accountHolderId: null,
      country: null,
      cashCounted: false,
      lastUpdatedAt: null,
      netWorth: valuation.netWorth,
      totalMarketValue: valuation.totalMarketValue,
      totalUnrealizedPnL: valuation.totalUnrealizedPnL,
      totalDayChange: valuation.totalDayChange,
      cashDisplay: {},
      idleCash: {},
      idleCashDisplay: {},
      // Depot rows carry no instrument meta or sparkline: joined on instrumentId.
      holdings: [(({ instrument: _i, ...h }) => h)(holding)],
    },
  ],
  xirr: null,
  portfolioCount: 1,
  asOf: "2026-10-13T00:00:00.000Z",
};

function clientFor(body: unknown, validateResponses?: boolean) {
  const fetchImpl = vi.fn(
    async () =>
      ({
        ok: true,
        status: 200,
        json: async () => body,
        text: async () => JSON.stringify(body),
      }) as Response,
  );
  return createApiClient({
    baseUrl: "http://api.test",
    fetch: fetchImpl as unknown as typeof fetch,
    validateResponses,
  });
}

async function rejection(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected a rejection");
}

describe("validateResponses", () => {
  it("passes a well-formed /networth and returns the body untouched", async () => {
    const c = clientFor(networth, true);
    await expect(c.getNetWorth()).resolves.toBe(networth);
  });

  it("accepts Decimal.js exponent notation in money strings", async () => {
    const c = clientFor({ ...networth, totalDayChange: "1e-8" }, true);
    await expect(c.getNetWorth()).resolves.toMatchObject({ totalDayChange: "1e-8" });
  });

  it("rejects a /networth missing fxMissingCurrencies as invalid_response", async () => {
    const { fxMissingCurrencies: _drop, ...bad } = networth;
    const err = await rejection(clientFor(bad, true).getNetWorth());
    expect(err).toBeInstanceOf(ApiError);
    expect(err.body).toMatch(/^invalid_response: \/networth — fxMissingCurrencies/);
  });

  it("rejects a /networth missing byPortfolio (#1316)", async () => {
    const { byPortfolio: _drop, ...bad } = networth;
    const err = await rejection(clientFor(bad, true).getNetWorth());
    expect(err.body).toMatch(/^invalid_response: \/networth — byPortfolio/);
  });

  it("rejects a numeric money field", async () => {
    const err = await rejection(clientFor({ ...networth, netWorth: 1100 }, true).getNetWorth());
    expect(err.body).toMatch(/invalid_response/);
    expect(err.body).toMatch(/netWorth/);
  });

  it("validates /holdings/index", async () => {
    const index = { byInstrument: { i1: ["p1", "p2"] } };
    await expect(clientFor(index, true).getHoldingsIndex()).resolves.toBe(index);
    const err = await rejection(clientFor({ byInstrument: { i1: "p1" } }, true).getHoldingsIndex());
    expect(err.body).toMatch(/invalid_response: \/holdings\/index — byInstrument/);
  });

  it("validates the portfolio summary", async () => {
    await expect(clientFor(valuation, true).getSummary("p1")).resolves.toBeTruthy();
    const err = await rejection(clientFor({ ...valuation, holdings: "x" }, true).getSummary("p1"));
    expect(err.body).toMatch(/invalid_response: \/portfolios\/:id\/summary — holdings/);
  });

  it("validates both paginated transaction lists", async () => {
    await expect(
      clientFor({ rows: [], total: 0 }, true).listNetworthTransactionsPaginated(1),
    ).resolves.toEqual({ rows: [], total: 0 });
    const err = await rejection(
      clientFor({ rows: [], total: "0" }, true).listTransactionsPaginated("p1", 1),
    );
    expect(err.body).toMatch(/invalid_response: \/portfolios\/:id\/transactions — total/);
    const err2 = await rejection(
      clientFor({ total: 0 }, true).listNetworthTransactionsPaginated(1),
    );
    expect(err2.body).toMatch(/\/networth\/transactions — rows/);
  });

  it("validates /networth/tax/summary, both regimes", async () => {
    const holder = {
      id: "h1",
      taxAllowanceAnnual: "1000",
      capitalGainsTaxRate: null,
      churchTax: false,
      taxResidence: "DE",
    };
    const idEntry = {
      regime: "ID",
      holder,
      year: 2025,
      currency: "IDR",
      summary: null,
      summaryUnavailable: "regime_not_de",
      fxMissingCurrencies: [],
    };
    await expect(clientFor([idEntry], true).getNetworthTaxSummary(2025, "h1")).resolves.toEqual([
      idEntry,
    ]);
    const err = await rejection(
      clientFor([{ ...idEntry, regime: "DE" }], true).getNetworthTaxSummary(2025),
    );
    expect(err.body).toMatch(/^invalid_response: \/networth\/tax\/summary — /);
  });

  it("validates both fees routes", async () => {
    const zero = {
      order: "0",
      savingsPlan: "0",
      account: "0",
      financing: "0",
      other: "0",
      total: "0",
    };
    const fees = {
      currency: "EUR",
      total: zero,
      traded: { buys: "0", sells: "0", total: "0" },
      tradingCostShare: null,
      byYear: [],
      year: null,
      byPortfolio: [],
      byInstrument: [],
      byCurrency: [],
      notIncluded: ["bid_ask_spread"],
      fxMissingCurrencies: [],
    };
    await expect(clientFor(fees, true).getNetworthFees("h1")).resolves.toBe(fees);
    const err = await rejection(
      clientFor({ ...fees, tradingCostShare: 0.1 }, true).getPortfolioFees("p1"),
    );
    expect(err.body).toMatch(/^invalid_response: \/portfolios\/:id\/fees — tradingCostShare/);
  });

  it("validates both year-ledger routes", async () => {
    const ledger = {
      currency: "EUR",
      regime: "DE",
      years: [],
      basis: { costBasisMode: "purchase_price", realizedMethod: "average", currentSettings: true },
      fxMissingCurrencies: [],
    };
    await expect(clientFor(ledger, true).getNetworthYears("h1", "total_paid")).resolves.toBe(
      ledger,
    );
    const err = await rejection(
      clientFor({ ...ledger, regime: "XX" }, true).getPortfolioYears("p1"),
    );
    expect(err.body).toMatch(/^invalid_response: \/portfolios\/:id\/years — regime/);
  });

  it("validates the admin job runs", async () => {
    const body = {
      schedulerAvailable: false,
      window: { from: "2026-06-08T12:00:00.000Z", to: "2026-06-11T12:00:00.000Z" },
      now: "2026-06-10T12:00:00.000Z",
      jobs: [],
    };
    await expect(clientFor(body, true).getAdminJobRuns({ from: body.window.from })).resolves.toBe(
      body,
    );
    const err = await rejection(clientFor({ ...body, jobs: "x" }, true).getAdminJobRuns());
    expect(err.body).toMatch(/^invalid_response: \/admin\/jobs\/runs — jobs/);
  });

  it("does nothing when validation is off (the default)", async () => {
    const bad = { not: "a networth" };
    await expect(clientFor(bad).getNetWorth()).resolves.toBe(bad);
    await expect(clientFor(bad, false).getSummary("p1")).resolves.toBe(bad);
  });
});
