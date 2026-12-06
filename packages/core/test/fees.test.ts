import { describe, it, expect } from "vitest";
import { feeParts, feesReport, financingByInstrument, financingCost } from "../src/index.js";
import type { CoreTransaction } from "../src/index.js";

let n = 0;
function tx(over: Partial<CoreTransaction>): CoreTransaction {
  return {
    id: `t${++n}`,
    instrumentId: null,
    type: "buy",
    quantity: "0",
    price: "0",
    fees: "0",
    currency: "EUR",
    executedAt: new Date("2025-03-01T10:00:00Z"),
    status: "normal",
    ...over,
  } as CoreTransaction;
}

const parts = (t: CoreTransaction) => feeParts(t).map((p) => [p.kind, p.amount.toString()]);

describe("feeParts", () => {
  it("classifies each kind of cost, and tax is not a cost", () => {
    expect(parts(tx({ type: "buy", fees: "5" }))).toEqual([["order", "5"]]);
    expect(parts(tx({ type: "sell", fees: "4" }))).toEqual([["order", "4"]]);
    expect(parts(tx({ type: "savings_plan", fees: "1" }))).toEqual([["savingsPlan", "1"]]);
    expect(parts(tx({ type: "buy", fees: "1", savingsPlanId: "p" }))).toEqual([
      ["savingsPlan", "1"],
    ]);
    expect(parts(tx({ type: "sell", fees: "2", savingsPlanId: "p" }))).toEqual([["order", "2"]]);
    expect(parts(tx({ type: "fee", price: "12", fees: "0.5" }))).toEqual([["account", "12.5"]]);
    expect(parts(tx({ type: "fee", price: "200", fees: "1", loanId: "l" }))).toEqual([
      ["financing", "200"],
      ["other", "1"],
    ]);
    expect(parts(tx({ type: "loan_repayment", price: "1000", fees: "100", loanId: "l" }))).toEqual([
      ["financing", "100"],
    ]);
    // A repayment recorded by hand with no loan carries no financing definition: other.
    expect(parts(tx({ type: "loan_repayment", price: "1000", fees: "3" }))).toEqual([
      ["other", "3"],
    ]);
    expect(parts(tx({ type: "dividend", price: "20", fees: "0.5" }))).toEqual([["other", "0.5"]]);
    expect(parts(tx({ type: "tax", price: "30" }))).toEqual([]);
    // A reward-covered fee row moved only its own fees (as `cashFlow` counts it).
    expect(parts(tx({ type: "fee", price: "9", fees: "0.2", status: "cash_neutral" }))).toEqual([
      ["account", "0.2"],
    ]);
    expect(parts(tx({ type: "buy", fees: "0" }))).toEqual([]);
  });

  it("financing is the one definition financingByInstrument sums", () => {
    const legs = [
      tx({ type: "buy", instrumentId: "g", loanId: "l", quantity: "1", price: "100" }),
      tx({ type: "fee", price: "20", loanId: "l" }),
      tx({ type: "fee", price: "-5", loanId: "l" }),
      tx({ type: "loan_repayment", price: "10", fees: "2", loanId: "l" }),
    ];
    expect(financingByInstrument(legs)).toEqual({ g: "17" });
    expect(legs.map((l) => financingCost(l)?.toString() ?? null)).toEqual([null, "20", "-5", "2"]);
  });
});

describe("feesReport", () => {
  it("converts at each row's own date and leaves a currency without a rate out", () => {
    const rates: Record<string, Record<string, string>> = {
      "2025-03-01": { USD: "0.9" },
      "2025-04-01": { USD: "0.8" },
    };
    const report = feesReport({
      currency: "EUR",
      books: [
        {
          portfolioId: "p",
          transactions: [
            tx({ type: "buy", fees: "10", quantity: "1", price: "100", currency: "USD" }),
            tx({
              type: "sell",
              fees: "10",
              quantity: "1",
              price: "100",
              currency: "USD",
              executedAt: new Date("2025-04-01T10:00:00Z"),
            }),
            tx({ type: "buy", fees: "3", quantity: "1", price: "10", currency: "CHF" }),
          ],
        },
      ],
      fxOn: (day) => (from, to) => (from === to ? "1" : (rates[day]?.[from] ?? null)),
    });
    // 10 × 0.9 + 10 × 0.8 = 17; traded 90 + 80 = 170; share 17 / 170 = 0.1.
    expect(report.total.order).toBe("17");
    expect(report.traded).toEqual({ buys: "90", sells: "80", total: "170" });
    expect(report.tradingCostShare).toBe("0.1");
    expect(report.byCurrency).toEqual([
      expect.objectContaining({ currency: "CHF", order: "3", fxMissing: true }),
      expect.objectContaining({ currency: "USD", order: "20", fxMissing: false }),
    ]);
    expect(report.byInstrument).toEqual([
      expect.objectContaining({ instrumentId: null, total: "17" }),
    ]);
  });
});

describe("feesReport for one year", () => {
  it("flags a currency's missing rate in byCurrency only for that year's rows", () => {
    // DKK has a rate on 2026-01-10 only; the 2025 DKK row is left out for lack of one.
    const report = (year: number | null) =>
      feesReport({
        currency: "EUR",
        year,
        books: [
          {
            portfolioId: "p",
            transactions: [
              tx({ currency: "DKK", fees: "10", executedAt: new Date("2025-06-01T10:00:00Z") }),
              tx({ currency: "DKK", fees: "20", executedAt: new Date("2026-01-10T10:00:00Z") }),
            ],
          },
        ],
        fxOn: (day) => (from) => (from === "DKK" && day === "2026-01-10" ? "0.1" : null),
      });
    const y2026 = report(2026);
    expect(y2026.year).toBe(2026);
    expect(y2026.byCurrency).toEqual([
      expect.objectContaining({ currency: "DKK", order: "20", fxMissing: false }),
    ]);
    expect(y2026.byPortfolio[0]).toMatchObject({ order: "2", total: "2" });
    // Lifetime: the 2025 row has no rate, so DKK is flagged.
    const life = report(null);
    expect(life.year).toBeNull();
    expect(life.byCurrency[0]).toMatchObject({ currency: "DKK", order: "30", fxMissing: true });
    expect(report(2025).byCurrency[0]).toMatchObject({ order: "10", fxMissing: true });
    expect(report(2025).byPortfolio[0]).toMatchObject({ order: "0" });
  });
});
