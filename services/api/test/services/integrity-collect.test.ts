import { describe, it, expect } from "vitest";
import { collectBodies } from "../../src/services/integrity/index.js";

// A renamed or dropped field must fail loudly, naming the endpoint and the field, rather than
// default into a value a rule would read as "fine" (or die as an anonymous TypeError).

const valuation = (over: Record<string, unknown> = {}) => ({
  displayCurrency: "EUR",
  netWorth: "100",
  totalCost: "100",
  totalMarketValue: "100",
  totalUnrealizedPnL: "0",
  totalRealizedPnL: "0",
  totalIncome: "0",
  totalLiabilities: "0",
  cashTracked: false,
  cashDisplay: {},
  holdings: [],
  fxMissingCurrencies: [],
  asOf: "2026-06-30T12:00:00.000Z",
  ...over,
});

const insights = (over: Record<string, unknown> = {}) => ({
  drawdown: { maxDrawdownPct: "0", currentDrawdownPct: "0", underwater: [] },
  streaks: { positiveMonths: 0, negativeMonths: 0, totalMonths: 0, months: [] },
  benchmark: null,
  ...over,
});

function getter(
  over: {
    networth?: Record<string, unknown>;
    portfolios?: unknown;
    trades?: unknown;
    income?: unknown;
    history?: unknown;
    insights?: unknown;
    tax?: unknown;
    taxSummary?: unknown;
    fees?: unknown;
    noSummary?: boolean;
    years?: unknown;
  } = {},
) {
  return async (url: string): Promise<unknown> => {
    if (url.endsWith("/contributions")) return { displayCurrency: "EUR", netContributed: "100" };
    if (url.endsWith("/trades"))
      return over.trades ?? { displayCurrency: "EUR", totalRealized: "0" };
    if (url.endsWith("/income")) {
      return over.income ?? { displayCurrency: "EUR", lifetimeTotal: "0", forecastRestOfYear: "0" };
    }
    if (url.endsWith("/anomalies")) return { anomalies: [] };
    if (url.endsWith("/fees")) {
      return (
        over.fees ?? {
          currency: "EUR",
          total: { order: "0", savingsPlan: "0", total: "0" },
          traded: { buys: "0", sells: "0" },
        }
      );
    }
    if (url.endsWith("/transactions?page=1&pageSize=1")) {
      return over.noSummary
        ? { rows: [], total: 0, draftCount: 0 }
        : { rows: [], total: 0, summary: { totalInvested: "0", totalProceeds: "0" } };
    }
    if (url.endsWith("/history?range=all")) {
      return over.history ?? [{ date: "2026-06-30", netWorth: "100", marketValue: "100" }];
    }
    if (url === "/portfolios") return over.portfolios ?? [{ id: "p1" }];
    if (url === "/networth") {
      return valuation({
        byPortfolio: [{ portfolioId: "p1", netWorth: "100", holdings: [] }],
        ...over.networth,
      });
    }
    if (url === "/portfolios/p1/summary") return valuation();
    if (url === "/insights?range=all") return over.insights ?? insights();
    if (url.startsWith("/networth/tax/summary?year=")) return over.taxSummary ?? [];
    if (url === "/networth/years")
      return over.years ?? { currency: "EUR", years: [], fxMissingCurrencies: [] };
    if (url === "/portfolios/p1/years") {
      return { currency: "EUR", years: [], fxMissingCurrencies: [] };
    }
    if (url.startsWith("/networth/tax?year=")) return over.tax ?? [];
    throw new Error(`unexpected ${url}`);
  };
}

describe("collectBodies", () => {
  it("collects consistent responses", async () => {
    const b = await collectBodies(getter());
    expect(b.portfolios).toHaveLength(1);
    expect(b.networth.netWorth).toBe("100");
  });

  it("collects /networth/tax and its summary for this year and the last, and names a bad entry", async () => {
    const urls: string[] = [];
    const get = getter({ tax: [{ holder: { id: "h1" } }], taxSummary: [{ holder: { id: "h1" } }] });
    const b = await collectBodies(async (url) => {
      urls.push(url);
      return get(url);
    });
    expect(b.tax!.map((t) => t.year)).toEqual([2026, 2025]);
    expect(b.tax![0]!.tax).toHaveLength(1);
    expect(urls).toContain("/networth/tax/summary?year=2025");
    await expect(collectBodies(getter({ tax: { not: "an array" } }))).rejects.toThrow(
      /\/networth\/tax: expected an array/,
    );
    await expect(collectBodies(getter({ taxSummary: [{ holder: {} }] }))).rejects.toThrow(
      /\/networth\/tax\/summary\[0\]\.holder: expected a string "id"/,
    );
  });

  it("collects the fees and the transaction summary, and names a dropped fees field", async () => {
    const b = await collectBodies(getter());
    expect(b.networthParity.fees?.currency).toBe("EUR");
    expect(b.portfolios[0]!.parity.txSummary?.totalInvested).toBe("0");
    await expect(
      collectBodies(getter({ fees: { currency: "EUR", total: { order: "0" }, traded: {} } })),
    ).rejects.toThrow(/\/networth\/fees total: expected a string "savingsPlan"/);
  });

  it("leaves the transaction summary out when the list has none (no portfolios)", async () => {
    const b = await collectBodies(getter({ noSummary: true }));
    expect(b.networthParity.txSummary).toBeUndefined();
  });

  it("collects /networth/years and names a malformed row", async () => {
    const b = await collectBodies(getter());
    expect(b.years).toEqual({ currency: "EUR", years: [], fxMissingCurrencies: [] });
    await expect(
      collectBodies(getter({ years: { currency: "EUR", years: [{ year: 2025, income: {} }] } })),
    ).rejects.toThrow(/\/networth\/years years\[0\]: expected a string "netContributed"/);
  });

  it("names a missing string field and its endpoint", async () => {
    await expect(collectBodies(getter({ networth: { netWorth: undefined } }))).rejects.toThrow(
      /\/networth: expected a string "netWorth"/,
    );
  });

  it("rejects a dropped cashTracked instead of reading it as false", async () => {
    await expect(collectBodies(getter({ networth: { cashTracked: undefined } }))).rejects.toThrow(
      /expected a boolean "cashTracked"/,
    );
  });

  it("rejects a gain block with a missing field", async () => {
    const gain = { value: "1", costOfOpen: "1", netContributed: "1", unrealized: "0", income: "0" };
    await expect(collectBodies(getter({ networth: { gain } }))).rejects.toThrow(
      /expected a string "gain.realized"/,
    );
  });

  it("rejects a missing asOf", async () => {
    await expect(collectBodies(getter({ networth: { asOf: undefined } }))).rejects.toThrow(
      /expected a string "asOf"/,
    );
  });

  it("collects /networth's byPortfolio and rejects it when dropped or malformed", async () => {
    const b = await collectBodies(getter());
    expect(b.networth.byPortfolio).toEqual([{ portfolioId: "p1", netWorth: "100", holdings: [] }]);
    await expect(collectBodies(getter({ networth: { byPortfolio: undefined } }))).rejects.toThrow(
      /\/networth: expected a "byPortfolio" array/,
    );
    await expect(
      collectBodies(getter({ networth: { byPortfolio: [{ portfolioId: "p1", holdings: [] }] } })),
    ).rejects.toThrow(/byPortfolio\[0\]: expected a string "netWorth"/);
    await expect(
      collectBodies(getter({ networth: { byPortfolio: [{ portfolioId: "p1", netWorth: "1" }] } })),
    ).rejects.toThrow(/byPortfolio\[0\]: expected a "holdings" array/);
  });

  it("rejects a non-array portfolio list", async () => {
    await expect(collectBodies(getter({ portfolios: { error: "x" } }))).rejects.toThrow(
      /\/portfolios: expected an array/,
    );
  });

  it("collects the parity endpoints for the aggregate and every portfolio", async () => {
    const b = await collectBodies(getter());
    expect(b.networthParity.contributions.netContributed).toBe("100");
    expect(b.portfolios[0]!.parity.trades.totalRealized).toBe("0");
    expect(b.portfolios[0]!.parity.income.lifetimeTotal).toBe("0");
    expect(b.portfolios[0]!.parity.anomalies.anomalies).toEqual([]);
  });

  it("names a missing field of a parity endpoint", async () => {
    await expect(collectBodies(getter({ trades: { displayCurrency: "EUR" } }))).rejects.toThrow(
      /\/trades: expected a string "totalRealized"/,
    );
  });

  it("names a missing field of the income endpoint", async () => {
    await expect(collectBodies(getter({ income: { displayCurrency: "EUR" } }))).rejects.toThrow(
      /\/income: expected a string "lifetimeTotal"/,
    );
  });

  it("collects the aggregate history, and each portfolio's when all are in the display currency", async () => {
    const b = await collectBodies(getter());
    expect(b.networthHistory).toEqual([
      { date: "2026-06-30", netWorth: "100", marketValue: "100" },
    ]);
    expect(b.portfolios[0]!.history).toHaveLength(1);
  });

  it("skips the per-portfolio histories when a portfolio is in another currency", async () => {
    const get = async (url: string): Promise<unknown> => {
      if (url === "/portfolios/p1/summary") return valuation({ displayCurrency: "USD" });
      if (url.startsWith("/fx-rate")) return { rate: "0.9" };
      if (url === "/portfolios/p1/history?range=all") throw new Error("must not be fetched");
      return getter()(url);
    };
    const b = await collectBodies(get);
    expect(b.portfolios[0]!.history).toBeNull();
  });

  it("keeps the aggregate history's netWorthCarried flag", async () => {
    const b = await collectBodies(
      getter({
        history: [
          { date: "2026-06-29", netWorth: "1", marketValue: "1" },
          { date: "2026-06-30", netWorth: "2", marketValue: "2", netWorthCarried: true },
        ],
      }),
    );
    expect(b.networthHistory.map((p) => p.netWorthCarried)).toEqual([undefined, true]);
  });

  it("names a malformed history point", async () => {
    await expect(
      collectBodies(getter({ history: [{ date: "2026-06-30", netWorth: "1" }] })),
    ).rejects.toThrow(/history\[0\]: expected a string "marketValue"/);
    await expect(collectBodies(getter({ history: { oops: true } }))).rejects.toThrow(
      /history: expected an array/,
    );
  });

  it("collects the aggregate /insights and rejects a dropped figure by name", async () => {
    const b = await collectBodies(getter());
    expect(b.insights?.drawdown.maxDrawdownPct).toBe("0");
    expect(b.insights?.benchmark).toBeNull();
    await expect(
      collectBodies(getter({ insights: insights({ drawdown: { currentDrawdownPct: "0" } }) })),
    ).rejects.toThrow(/insights drawdown: expected a string "maxDrawdownPct"/);
    await expect(
      collectBodies(getter({ insights: insights({ streaks: { totalMonths: 0 } }) })),
    ).rejects.toThrow(/streaks.positiveMonths/);
    await expect(
      collectBodies(getter({ insights: insights({ benchmark: { symbol: "X" } }) })),
    ).rejects.toThrow(/insights benchmark: expected a string "activeReturn"/);
  });
});
