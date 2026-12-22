import { describe, it, expect } from "vitest";
import { allowanceUsageYTD, harvestSuggestions, harvestSummary } from "../src/tax.js";
import type { HarvestSuggestion } from "../src/tax.js";
import { makeTradeLog } from "./tax-helpers.js";

// ---------------------------------------------------------------------------
// harvestSuggestions
// ---------------------------------------------------------------------------

describe("harvestSuggestions", () => {
  it("returns empty when no remaining allowance", () => {
    const log = makeTradeLog({
      dividendsByYear: [{ year: 2025, amount: "5000", tax: "0" }],
      trades: [
        {
          instrumentId: "etf-1",
          currency: "EUR",
          status: "open",
          entryDate: "2025-01-01",
          exitDate: null,
          holdingDays: 100,
          longTerm: false,
          quantity: "10",
          avgEntryPrice: "100",
          avgExitPrice: null,
          invested: "1000",
          realizedPnL: "0",
          unrealizedPnL: "500",
          dividends: "0",
          totalReturn: "500",
          totalReturnPct: 50,
          annualizedPct: null,
          legs: [],
        },
      ],
    });

    const result = harvestSuggestions({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2025,
    });

    expect(result).toHaveLength(0);
  });

  it("suggests harvesting a plain stock (tfRate = 0)", () => {
    const log = makeTradeLog({
      trades: [
        {
          instrumentId: "stock-1",
          currency: "EUR",
          status: "open",
          entryDate: "2025-01-01",
          exitDate: null,
          holdingDays: 200,
          longTerm: false,
          quantity: "5",
          avgEntryPrice: "100",
          avgExitPrice: null,
          invested: "500",
          realizedPnL: "0",
          unrealizedPnL: "300",
          dividends: "0",
          totalReturn: "300",
          totalReturnPct: 60,
          annualizedPct: null,
          legs: [],
        },
      ],
    });

    const result = harvestSuggestions({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2025,
    });

    expect(result).toHaveLength(1);
    const s = result[0];
    expect(s.instrumentId).toBe("stock-1");
    expect(s.tfRate).toBe("0");
    // No Tf: adjusted = gross.
    expect(s.unrealizedAdjusted).toBe("300.00");
    // Whole position fits in remaining allowance (300 < 1000).
    expect(s.harvestableGross).toBe("300.00");
    // Tax saving = 300 × 0.25 = 75.
    expect(s.taxSaving).toBe("75.00");
  });

  it("preserves portfolioId when the same instrument is held in two depots", () => {
    const base = {
      instrumentId: "stock-1",
      currency: "EUR",
      status: "open" as const,
      entryDate: "2025-01-01",
      exitDate: null,
      holdingDays: 200,
      longTerm: false,
      quantity: "5",
      avgEntryPrice: "100",
      avgExitPrice: null,
      invested: "500",
      realizedPnL: "0",
      dividends: "0",
      totalReturnPct: 60,
      annualizedPct: null,
      legs: [],
    };
    const log = makeTradeLog({
      trades: [
        { ...base, portfolioId: "depot-a", unrealizedPnL: "300", totalReturn: "300" },
        { ...base, portfolioId: "depot-b", unrealizedPnL: "150", totalReturn: "150" },
      ],
    });

    const result = harvestSuggestions({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2025,
    });

    expect(result).toHaveLength(2);
    expect(result[0]?.portfolioId).toBe("depot-a");
    expect(result[1]?.portfolioId).toBe("depot-b");
  });

  it("reduces harvestableGross when gain exceeds remaining allowance (equity ETF)", () => {
    // 500 remaining, ETF with 1000 unrealized gross.
    // Tf 30%: adjusted = 1000 × 0.70 = 700; adjusted > 500.
    // harvestableGross = 500 / 0.70 ≈ 714.28...
    const log = makeTradeLog({
      dividendsByYear: [{ year: 2025, amount: "500", tax: "0" }],
      trades: [
        {
          instrumentId: "etf-world",
          currency: "EUR",
          status: "open",
          entryDate: "2025-01-01",
          exitDate: null,
          holdingDays: 150,
          longTerm: false,
          quantity: "10",
          avgEntryPrice: "100",
          avgExitPrice: null,
          invested: "1000",
          realizedPnL: "0",
          unrealizedPnL: "1000",
          dividends: "0",
          totalReturn: "1000",
          totalReturnPct: 100,
          annualizedPct: null,
          legs: [],
        },
      ],
    });

    const result = harvestSuggestions({
      tradeLog: log,
      tfRates: { "etf-world": "0.30" },
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2025,
    });

    expect(result).toHaveLength(1);
    const s = result[0];
    expect(parseFloat(s.tfRate)).toBeCloseTo(0.3);
    expect(s.unrealizedGross).toBe("1000.00");
    expect(s.unrealizedAdjusted).toBe("700.00");
    // harvestableGross = 500 / 0.70 ≈ 714.2857...
    const hg = parseFloat(s.harvestableGross);
    expect(hg).toBeCloseTo(714.29, 1);
    // Tax saving = min(700, 500) × 0.25 = 500 × 0.25 = 125.
    expect(s.taxSaving).toBe("125.00");
  });

  it("excludes open positions that are at a loss", () => {
    const log = makeTradeLog({
      trades: [
        {
          instrumentId: "stock-loss",
          currency: "EUR",
          status: "open",
          entryDate: "2025-01-01",
          exitDate: null,
          holdingDays: 100,
          longTerm: false,
          quantity: "10",
          avgEntryPrice: "100",
          avgExitPrice: null,
          invested: "1000",
          realizedPnL: "0",
          unrealizedPnL: "-200", // loss
          dividends: "0",
          totalReturn: "-200",
          totalReturnPct: -20,
          annualizedPct: null,
          legs: [],
        },
      ],
    });

    const result = harvestSuggestions({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2025,
    });

    expect(result).toHaveLength(0);
  });

  it("excludes closed positions from harvest suggestions", () => {
    const log = makeTradeLog({
      trades: [
        {
          instrumentId: "stock-closed",
          currency: "EUR",
          status: "closed",
          entryDate: "2025-01-01",
          exitDate: "2025-06-01",
          holdingDays: 151,
          longTerm: false,
          quantity: "1",
          avgEntryPrice: "100",
          avgExitPrice: "200",
          invested: "100",
          realizedPnL: "100",
          unrealizedPnL: "0",
          dividends: "0",
          totalReturn: "100",
          totalReturnPct: 100,
          annualizedPct: null,
          legs: [
            {
              acqDate: "2025-01-01",
              sellDate: "2025-06-01",
              quantity: "1",
              cost: "100",
              proceeds: "200",
              gain: "100",
              holdingDays: 151,
              longTerm: false,
              taxYear: 2025,
            },
          ],
        },
      ],
    });

    const result = harvestSuggestions({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2025,
    });

    // Closed positions shouldn't appear in harvest suggestions.
    expect(result).toHaveLength(0);
  });

  it("sorts suggestions by descending tf-adjusted unrealized gain", () => {
    const log = makeTradeLog({
      trades: [
        {
          instrumentId: "etf-small",
          currency: "EUR",
          status: "open",
          entryDate: "2025-01-01",
          exitDate: null,
          holdingDays: 100,
          longTerm: false,
          quantity: "1",
          avgEntryPrice: "100",
          avgExitPrice: null,
          invested: "100",
          realizedPnL: "0",
          unrealizedPnL: "200",
          dividends: "0",
          totalReturn: "200",
          totalReturnPct: 200,
          annualizedPct: null,
          legs: [],
        },
        {
          instrumentId: "stock-big",
          currency: "EUR",
          status: "open",
          entryDate: "2025-01-01",
          exitDate: null,
          holdingDays: 100,
          longTerm: false,
          quantity: "1",
          avgEntryPrice: "100",
          avgExitPrice: null,
          invested: "100",
          realizedPnL: "0",
          unrealizedPnL: "500",
          dividends: "0",
          totalReturn: "500",
          totalReturnPct: 500,
          annualizedPct: null,
          legs: [],
        },
      ],
    });

    const result = harvestSuggestions({
      tradeLog: log,
      // ETF with 30% tf: adjusted = 200 × 0.70 = 140
      // Stock with 0% tf: adjusted = 500 × 1.00 = 500
      tfRates: { "etf-small": "0.30" },
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2025,
    });

    expect(result).toHaveLength(2);
    // stock-big should come first (adjusted 500 > adjusted 140)
    expect(result[0].instrumentId).toBe("stock-big");
    expect(result[1].instrumentId).toBe("etf-small");
  });

  it("accepts pre-computed usage to avoid double computation", () => {
    const log = makeTradeLog({
      trades: [
        {
          instrumentId: "stock-a",
          currency: "EUR",
          status: "open",
          entryDate: "2025-01-01",
          exitDate: null,
          holdingDays: 100,
          longTerm: false,
          quantity: "1",
          avgEntryPrice: "100",
          avgExitPrice: null,
          invested: "100",
          realizedPnL: "0",
          unrealizedPnL: "100",
          dividends: "0",
          totalReturn: "100",
          totalReturnPct: 100,
          annualizedPct: null,
          legs: [],
        },
      ],
    });

    const usage = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "500",
      year: 2025,
    });

    const result = harvestSuggestions({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "500",
      year: 2025,
      usage,
    });

    expect(result).toHaveLength(1);
    expect(result[0].harvestableGross).toBe("100.00"); // 100 fits in 500
  });
});

describe("harvestSuggestions with forecast-aware projectedRemaining", () => {
  function makeOpenTrade(instrumentId: string, unrealizedPnL: string) {
    return {
      instrumentId,
      currency: "EUR",
      status: "open" as const,
      entryDate: "2025-01-01",
      exitDate: null,
      holdingDays: 150,
      longTerm: false,
      quantity: "10",
      avgEntryPrice: "100",
      avgExitPrice: null,
      invested: "1000",
      realizedPnL: "0",
      unrealizedPnL,
      dividends: "0",
      totalReturn: unrealizedPnL,
      totalReturnPct: Number(unrealizedPnL) / 10,
      annualizedPct: null,
      legs: [],
    };
  }

  it("sizes suggestions against projectedRemaining when forecast is present", () => {
    // allowance = 1000, no realized income → remaining = 1000.
    // forecast = 700 → projectedRemaining = 300.
    // Stock with unrealized gain = 500 → should be capped to 300.
    const log = makeTradeLog({ trades: [makeOpenTrade("stock-x", "500")] });
    const usage = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2025,
      forecastIncomeRestOfYear: "700",
    });
    expect(usage.projectedRemaining).toBe("300.00");

    const result = harvestSuggestions({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2025,
      usage,
    });

    expect(result).toHaveLength(1);
    // harvestableGross capped at 300 (projectedRemaining), not 500.
    expect(parseFloat(result[0].harvestableGross)).toBeCloseTo(300, 1);
    expect(result[0].taxSaving).toBe("75.00"); // 300 × 0.25
  });

  it("returns empty harvest list when forecast eats all remaining allowance", () => {
    // allowance = 1000, realized income = 400 → remaining = 600.
    // forecast = 600 → projectedRemaining = 0.
    const log = makeTradeLog({
      dividendsByYear: [{ year: 2025, amount: "400", tax: "0" }],
      trades: [makeOpenTrade("etf-1", "500")],
    });
    const usage = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2025,
      forecastIncomeRestOfYear: "600",
    });
    expect(usage.projectedRemaining).toBe("0.00");

    const result = harvestSuggestions({
      tradeLog: log,
      tfRates: {},
      taxRate: "0.25",
      allowanceAnnual: "1000",
      year: 2025,
      usage,
    });
    expect(result).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// harvestSummary
// ---------------------------------------------------------------------------

describe("harvestSummary", () => {
  /** A pure-equity suggestion (tfRate=0) with a given unrealized gross gain — each
   *  independently "harvestable" up to the full remaining allowance, per
   *  harvestSuggestions' per-row semantics. */
  function equitySuggestion(instrumentId: string, unrealizedGross: string): HarvestSuggestion {
    return {
      instrumentId,
      unrealizedGross,
      tfRate: "0",
      unrealizedAdjusted: unrealizedGross,
      harvestableGross: unrealizedGross, // as harvestSuggestions would compute it standalone
      taxSaving: "0", // not used by harvestSummary — recomputed from scratch
    };
  }

  it("caps the combined saving at remaining × taxRate — reproduces the reported bug", () => {
    // 10 positions, each individually harvestable up to the full €322 remaining
    // (per-row semantics). The OLD (buggy) web code summed each row's independently-
    // capped harvestableGross/taxSaving, so it would report ~10× the true ceiling.
    const suggestions = Array.from({ length: 10 }, (_, i) => equitySuggestion(`stock-${i}`, "500"));
    const remaining = "322";
    const taxRate = "0.25";

    const naiveSum = suggestions.length * Math.min(500, 322) * 0.25; // what the old bug computed
    expect(naiveSum).toBeCloseTo(805, 0); // ~2.5× over the true ceiling — illustrates the bug

    const result = harvestSummary(suggestions, remaining, taxRate);

    // True ceiling: you can never save more than remaining × taxRate, no matter how
    // many positions you spread it across.
    expect(parseFloat(result.combinedTaxSaving)).toBeLessThanOrEqual(322 * 0.25 + 0.01);
    expect(result.combinedTaxSaving).toBe("80.50"); // 322 × 0.25
    expect(result.combinedHarvestableGross).toBe("322.00");
    // Only the first position is needed to exhaust the allowance (500 > 322).
    expect(result.positionsUsed).toBe(1);
    expect(parseFloat(result.combinedTaxSaving)).toBeLessThan(naiveSum);
    // The concrete plan directly proves "only the positions actually needed" — despite
    // 10 suggestions being passed in, the plan names exactly ONE (the first, best-sorted
    // one), not all 10.
    expect(result.plan).toEqual([
      { instrumentId: "stock-0", grossTake: "322.00", adjustedTake: "322.00" },
    ]);
  });

  it("spreads allocation sequentially across multiple smaller positions", () => {
    const suggestions = [
      equitySuggestion("a", "100"),
      equitySuggestion("b", "150"),
      equitySuggestion("c", "1000"),
    ];
    const result = harvestSummary(suggestions, "200", "0.25");

    // a takes 100 (100 left → 100), b takes the remaining 100 of its 150, c gets 0.
    expect(result.combinedHarvestableGross).toBe("200.00");
    expect(result.combinedTaxSaving).toBe("50.00"); // 200 × 0.25
    expect(result.positionsUsed).toBe(2);
    expect(result.plan).toEqual([
      { instrumentId: "a", grossTake: "100.00", adjustedTake: "100.00" },
      { instrumentId: "b", grossTake: "100.00", adjustedTake: "100.00" },
    ]);
  });

  it("Tf-adjusts before allocating, so an ETF consumes less allowance per € of gross gain", () => {
    const suggestions: HarvestSuggestion[] = [
      {
        instrumentId: "etf-1",
        unrealizedGross: "1000",
        tfRate: "0.30",
        unrealizedAdjusted: "700",
        harvestableGross: "1000",
        taxSaving: "0",
      },
    ];
    // Full 1000 gross gain only consumes 700 of allowance (30% Teilfreistellung).
    const result = harvestSummary(suggestions, "700", "0.25");
    expect(result.combinedHarvestableGross).toBe("1000.00");
    expect(result.combinedTaxSaving).toBe("175.00"); // 700 × 0.25
    expect(result.plan).toEqual([
      { instrumentId: "etf-1", grossTake: "1000.00", adjustedTake: "700.00" },
    ]);
  });

  it("fully tax-exempt positions (tfRate=1) are harvestable even with zero remaining allowance", () => {
    const suggestions: HarvestSuggestion[] = [
      {
        instrumentId: "exempt-1",
        unrealizedGross: "500",
        tfRate: "1",
        unrealizedAdjusted: "0",
        harvestableGross: "500",
        taxSaving: "0",
      },
    ];
    const result = harvestSummary(suggestions, "0", "0.25");
    expect(result.combinedHarvestableGross).toBe("500.00");
    expect(result.combinedTaxSaving).toBe("0.00");
    expect(result.positionsUsed).toBe(1);
    expect(result.plan).toEqual([
      { instrumentId: "exempt-1", grossTake: "500.00", adjustedTake: "0.00" },
    ]);
  });

  it("returns zero when there are no suggestions or no remaining allowance", () => {
    expect(harvestSummary([], "1000", "0.25")).toEqual({
      positionsUsed: 0,
      combinedHarvestableGross: "0.00",
      combinedTaxSaving: "0.00",
      plan: [],
    });
    expect(harvestSummary([equitySuggestion("a", "500")], "0", "0.25")).toEqual({
      positionsUsed: 0,
      combinedHarvestableGross: "0.00",
      combinedTaxSaving: "0.00",
      plan: [],
    });
  });

  it("counts both depots when the same instrument appears in two depots", () => {
    const suggestions: HarvestSuggestion[] = [
      { ...equitySuggestion("stock-1", "300"), portfolioId: "depot-a" },
      { ...equitySuggestion("stock-1", "150"), portfolioId: "depot-b" },
    ];
    const result = harvestSummary(suggestions, "1000", "0.25");

    expect(result.positionsUsed).toBe(2);
    expect(result.combinedHarvestableGross).toBe("450.00");
    expect(result.combinedTaxSaving).toBe("112.50");
    expect(result.plan).toEqual([
      {
        instrumentId: "stock-1",
        portfolioId: "depot-a",
        grossTake: "300.00",
        adjustedTake: "300.00",
      },
      {
        instrumentId: "stock-1",
        portfolioId: "depot-b",
        grossTake: "150.00",
        adjustedTake: "150.00",
      },
    ]);
  });
});
