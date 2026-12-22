import { describe, it, expect } from "vitest";
import { aggregatePortfolios } from "../src/index.js";
import type { HoldingValuation, PortfolioSummary } from "../src/index.js";

// #1302: a row merged across depots must not assert one cost currency on a mixed native sum.
const summary = (holdings: HoldingValuation[]): PortfolioSummary => ({
  displayCurrency: "EUR",
  holdings,
  cash: {},
  netWorth: "0",
  totalCost: "0",
  totalMarketValue: "0",
  totalUnrealizedPnL: "0",
  totalRealizedPnL: "0",
  totalLiabilities: "0",
  totalIncome: "0",
  totalDayChange: "0",
  exposureByCurrency: {},
});

const row = (over: Partial<HoldingValuation>): HoldingValuation => ({
  instrumentId: "i1",
  quantity: "10",
  avgCost: "100",
  costBasis: "1000",
  realizedPnL: "0",
  costCurrency: "EUR",
  price: "120",
  currency: "EUR",
  marketValue: "1200",
  unrealizedPnL: "200",
  marketValueDisplay: "1200",
  costBasisDisplay: "1000",
  unrealizedPnLDisplay: "200",
  previousClose: null,
  dayChange: null,
  dayChangePct: null,
  ...over,
});

const mergedOf = (...rows: HoldingValuation[]) =>
  aggregatePortfolios(
    rows.map((r) => summary([r])),
    "EUR",
  ).holdings[0]!;

describe("aggregatePortfolios cost currency (#1302)", () => {
  it("flags a row whose open depots carry different cost currencies", () => {
    const m = mergedOf(
      row({}),
      row({
        costCurrency: "USD",
        avgCost: "110",
        costBasis: "1100",
        costBasisDisplay: "1000",
        marketValueDisplay: "1200",
        unrealizedPnLDisplay: "200",
      }),
    );
    expect(m.costCurrencyMixed).toBe(true);
    expect(m.costCurrency).toBeNull();
    // Display-currency figures are summed per depot and stay correct.
    expect(m.costBasisDisplay).toBe("2000");
    expect(m.marketValueDisplay).toBe("2400");
    expect(m.unrealizedPnLDisplay).toBe("400");
  });

  it("is order independent", () => {
    const usd = row({ costCurrency: "USD" });
    expect(mergedOf(usd, row({})).costCurrencyMixed).toBe(true);
    expect(mergedOf(usd, row({})).costCurrency).toBeNull();
  });

  it("ignores a closed depot and null currencies", () => {
    const closed = row({
      costCurrency: "USD",
      quantity: "0",
      costBasis: "0",
      avgCost: "0",
      marketValueDisplay: "0",
      costBasisDisplay: "0",
      unrealizedPnLDisplay: "0",
    });
    const m = mergedOf(row({}), closed);
    expect(m.costCurrencyMixed).toBeUndefined();
    expect(m.costCurrency).toBe("EUR");
    expect(m.avgCost).toBe("100");
    const n = mergedOf(row({}), row({ costCurrency: null }));
    expect(n.costCurrencyMixed).toBeUndefined();
    expect(n.costCurrency).toBe("EUR");
  });

  it("leaves a single-currency merge unchanged", () => {
    const m = mergedOf(
      row({}),
      row({ quantity: "10", costBasis: "1200", costBasisDisplay: "1200" }),
    );
    expect(m.costCurrencyMixed).toBeUndefined();
    expect(m.costCurrency).toBe("EUR");
    expect(m.avgCost).toBe("110");
    expect(m.costBasis).toBe("2200");
  });

  it("leaves a single depot row unflagged", () => {
    expect(mergedOf(row({})).costCurrencyMixed).toBeUndefined();
  });
});
