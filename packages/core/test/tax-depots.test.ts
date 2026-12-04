import { describe, it, expect } from "vitest";
import { Decimal } from "decimal.js";
import { allowanceUsageYTD, depotAllowanceUsage } from "../src/tax.js";
import type { TradeLog } from "../src/tax.js";

// Per-depot FSA usage (docs/tax.md "Per-depot FSA usage"): allowanceUsageYTD per depot, with the
// depot's own allocation, converted back to EUR with the rate that converted the allocation.

/** A log whose only taxable item in 2025 is `interest` of cash income (no Teilfreistellung). */
function interestLog(interest: string, currency = "EUR"): TradeLog {
  return {
    displayCurrency: currency,
    method: "fifo",
    trades: [],
    totalRealized: "0",
    totalDividends: interest,
    totalReturn: interest,
    winRate: null,
    realizedByYear: [],
    dividendsByYear: [{ year: 2025, amount: interest, tax: "0" }],
    bonusesByYear: [],
  };
}

const identity = { toLog: (x: string) => x, toEur: (x: string) => x };

describe("depotAllowanceUsage", () => {
  it("caps each depot at its own allocation and reports what lies beyond it", () => {
    // a: 640 counted against 300 -> used 300, excess 340. b: 100 against 700 -> used 100.
    const rows = depotAllowanceUsage({
      depots: [
        { portfolioId: "a", allocated: "300", tradeLog: interestLog("640") },
        { portfolioId: "b", allocated: "700", tradeLog: interestLog("100") },
      ],
      tfRates: {},
      year: 2025,
      fx: identity,
    });
    expect(rows).toEqual([
      { portfolioId: "a", allocated: "300.00", used: "300.00", taxableExcess: "340.00" },
      { portfolioId: "b", allocated: "700.00", used: "100.00", taxableExcess: "0.00" },
    ]);
  });

  it("is allowanceUsageYTD on the depot's own log (same walk as the depot's own tax view)", () => {
    const log = interestLog("250");
    const [row] = depotAllowanceUsage({
      depots: [{ portfolioId: "a", allocated: "400", tradeLog: log }],
      tfRates: {},
      year: 2025,
      fx: identity,
    });
    const own = allowanceUsageYTD({
      tradeLog: log,
      tfRates: {},
      allowanceAnnual: "400",
      year: 2025,
    });
    expect(row!.used).toBe(own.usedYtd);
    expect(row!.taxableExcess).toBe(own.taxableExcess);
  });

  it("treats a depot with no allocation as allocated 0: all of its income lies beyond it", () => {
    const [row] = depotAllowanceUsage({
      depots: [{ portfolioId: "c", allocated: null, tradeLog: interestLog("80") }],
      tfRates: {},
      year: 2025,
      fx: identity,
    });
    expect(row).toEqual({
      portfolioId: "c",
      allocated: "0.00",
      used: "0.00",
      taxableExcess: "80.00",
    });
  });

  it("converts back to EUR with the allocation's own rate (an IDR view)", () => {
    // 1 EUR = 17,000 IDR. Allocation 500 EUR = 8,500,000 IDR. Income 3,400,000 IDR = 200 EUR.
    const rate = new Decimal(17000);
    const fx = {
      toLog: (eur: string) => new Decimal(eur).times(rate).toString(),
      toEur: (idr: string) => new Decimal(idr).div(rate).toString(),
    };
    const [under] = depotAllowanceUsage({
      depots: [{ portfolioId: "a", allocated: "500", tradeLog: interestLog("3400000", "IDR") }],
      tfRates: {},
      year: 2025,
      fx,
    });
    expect(under).toMatchObject({ used: "200.00", taxableExcess: "0.00" });
    // 10,200,000 IDR = 600 EUR against 500: used is the allocation string itself, excess 100.
    const [over] = depotAllowanceUsage({
      depots: [{ portfolioId: "a", allocated: "500", tradeLog: interestLog("10200000", "IDR") }],
      tfRates: {},
      year: 2025,
      fx,
    });
    expect(over).toMatchObject({ used: "500.00", taxableExcess: "100.00" });
  });

  it("has no figure without an EUR rate, never a 1:1 one", () => {
    const [row] = depotAllowanceUsage({
      depots: [{ portfolioId: "a", allocated: "500", tradeLog: interestLog("10", "IDR") }],
      tfRates: {},
      year: 2025,
      fx: null,
    });
    expect(row).toEqual({ portfolioId: "a", allocated: "500.00", used: null, taxableExcess: null });
  });

  it("ignores a carry-forward when there are several depots", () => {
    const rows = depotAllowanceUsage({
      depots: [
        { portfolioId: "a", allocated: "500", tradeLog: interestLog("300") },
        { portfolioId: "b", allocated: "500", tradeLog: interestLog("100") },
      ],
      tfRates: {},
      year: 2025,
      lossCarryForward: { general: "120" },
      fx: identity,
    });
    expect(rows.map((r) => r.used)).toEqual(["300.00", "100.00"]);
  });

  it("applies a carry-forward to a sole depot", () => {
    const [row] = depotAllowanceUsage({
      depots: [{ portfolioId: "a", allocated: "1000", tradeLog: interestLog("300") }],
      tfRates: {},
      year: 2025,
      lossCarryForward: { general: "120" },
      fx: identity,
    });
    expect(row).toMatchObject({ used: "180.00", taxableExcess: "0.00" });
  });
});
