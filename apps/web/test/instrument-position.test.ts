import { describe, it, expect } from "vitest";
import type { NetWorthPortfolio, Portfolio } from "@portfolio/api-client";
import { instrumentDepots, lotsTotal, mixedCostCurrency } from "../src/lib/instrument-position";
import { priceRangeStats } from "../src/lib/instrument-price";

const portfolio = (id: string, holder: string, country: string, name = id): Portfolio =>
  ({
    id,
    name,
    accountHolderId: holder,
    accountHolder: `Holder ${holder}`,
    country,
  }) as unknown as Portfolio;

const depot = (
  portfolioId: string,
  holdings: { instrumentId: string; quantity: string; costCurrency?: string | null }[],
): NetWorthPortfolio =>
  ({
    portfolioId,
    name: `Depot ${portfolioId}`,
    accountHolderId: "h1",
    country: "DE",
    holdings,
  }) as unknown as NetWorthPortfolio;

const ALL = [portfolio("p1", "h1", "DE"), portfolio("p2", "h1", "DE"), portfolio("p3", "h2", "ID")];

describe("instrumentDepots", () => {
  it("lists every depot of the split with an open position, with its code and quantity", () => {
    const out = instrumentDepots({
      instrumentId: "i1",
      held: true,
      byPortfolio: [
        depot("p1", [{ instrumentId: "i1", quantity: "3" }]),
        depot("p2", [{ instrumentId: "i1", quantity: "0" }]),
        depot("p3", [{ instrumentId: "other", quantity: "5" }]),
      ],
      portfolios: ALL,
      selectedPortfolioId: null,
    });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      portfolioId: "p1",
      name: "Depot p1",
      accountHolder: "Holder h1",
      country: "DE",
      quantity: "3",
    });
    expect(out[0]!.code).toEqual(
      expect.objectContaining({ owner: expect.any(String), depot: expect.any(String) }),
    );
  });

  it("falls back to the selected portfolio without a split, and is empty when not held", () => {
    const one = instrumentDepots({
      instrumentId: "i1",
      held: true,
      byPortfolio: undefined,
      portfolios: ALL,
      selectedPortfolioId: "p3",
    });
    expect(one).toMatchObject([{ portfolioId: "p3", quantity: null, accountHolder: "Holder h2" }]);
    expect(
      instrumentDepots({
        instrumentId: "i1",
        held: false,
        byPortfolio: [depot("p1", [{ instrumentId: "i1", quantity: "3" }])],
        portfolios: ALL,
        selectedPortfolioId: null,
      }),
    ).toEqual([]);
    expect(
      instrumentDepots({
        instrumentId: "i1",
        held: true,
        byPortfolio: [],
        portfolios: ALL,
        selectedPortfolioId: "unknown",
      }),
    ).toEqual([]);
  });

  it("gives a depot the same code whichever scope it is listed in", () => {
    const fromSplit = instrumentDepots({
      instrumentId: "i1",
      held: true,
      byPortfolio: [depot("p1", [{ instrumentId: "i1", quantity: "1" }])],
      portfolios: ALL,
      selectedPortfolioId: null,
    });
    const fromSelected = instrumentDepots({
      instrumentId: "i1",
      held: true,
      byPortfolio: undefined,
      portfolios: ALL,
      selectedPortfolioId: "p1",
    });
    expect(fromSplit[0]!.code).toEqual(fromSelected[0]!.code);
  });
});

describe("mixedCostCurrency", () => {
  it("is true only when the holding depots bought in different currencies", () => {
    const depots = instrumentDepots({
      instrumentId: "i1",
      held: true,
      byPortfolio: [
        depot("p1", [{ instrumentId: "i1", quantity: "1", costCurrency: "EUR" }]),
        depot("p2", [{ instrumentId: "i1", quantity: "1", costCurrency: "USD" }]),
      ],
      portfolios: ALL,
      selectedPortfolioId: null,
    });
    expect(depots.map((d) => d.costCurrency)).toEqual(["EUR", "USD"]);
    expect(mixedCostCurrency(depots)).toBe(true);
    expect(mixedCostCurrency([depots[0]!, { ...depots[1]!, costCurrency: "EUR" }])).toBe(false);
    expect(mixedCostCurrency([depots[0]!, { ...depots[1]!, costCurrency: null }])).toBe(false);
  });
});

describe("lotsTotal", () => {
  const lots = [
    { acqDate: "2024-01-01", qty: "2", unitCost: "10.10", cost: "20.20" },
    { acqDate: "2024-02-01", qty: "1", unitCost: "12.40", cost: "12.40" },
  ];

  it("sums the lots exactly when they match the position", () => {
    expect(lotsTotal(lots, { quantity: "3", costBasis: "32.6" })).toEqual({
      qty: "3",
      avgUnitCost: "10.866666666666666667",
      cost: "32.6",
    });
  });

  it("tolerates a cent of rounding between the lots and the holding", () => {
    expect(lotsTotal(lots, { quantity: "3", costBasis: "32.61" })).not.toBeNull();
  });

  it("is null when the lots disagree with the position, are a single lot or do not parse", () => {
    // Average-cost basis after a partial sale: not the FIFO lots' sum.
    expect(lotsTotal(lots, { quantity: "3", costBasis: "31" })).toBeNull();
    expect(lotsTotal(lots, { quantity: "4", costBasis: "32.6" })).toBeNull();
    expect(lotsTotal([lots[0]!], { quantity: "2", costBasis: "20.2" })).toBeNull();
    expect(
      lotsTotal([lots[0]!, { ...lots[1]!, cost: "n/a" }], { quantity: "3", costBasis: "32.6" }),
    ).toBeNull();
  });
});

describe("priceRangeStats", () => {
  it("reads low, high and the change over the window, skipping missing closes", () => {
    expect(
      priceRangeStats([{ close: "100" }, { close: null }, { close: "80" }, { close: "120" }]),
    ).toEqual({ low: 80, high: 120, changePct: 0.2 });
  });

  it("has no change for a single close or a zero base, and nothing without closes", () => {
    expect(priceRangeStats([{ close: "5" }])).toEqual({ low: 5, high: 5, changePct: null });
    expect(priceRangeStats([{ close: "0" }, { close: "5" }])?.changePct).toBeNull();
    expect(priceRangeStats([{ close: null }])).toBeNull();
  });
});
