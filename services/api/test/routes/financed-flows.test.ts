import { describe, it, expect } from "vitest";
import type { CoreTransaction } from "@portfolio/core";
import { boundaryFlowsAt } from "../../src/routes/transactions/shared/flows.js";
import { enrichContributions } from "../../src/routes/transactions/shared/contributions.js";

// The XIRR flow list and total return of a cash-OUTSIDE financed purchase (docs/loans.md,
// #1459): the same own-money rows the contribution walk counts. Figures derived by hand.

const at = (d: string) => new Date(`${d}T10:00:00Z`);
const fxAt = () => () => "1";

function tx(p: Partial<CoreTransaction>): CoreTransaction {
  return {
    instrumentId: null,
    type: "deposit",
    quantity: "0",
    price: "0",
    fees: "0",
    currency: "IDR",
    executedAt: at("2025-07-01"),
    ...p,
  };
}

// Buy 10 g @ 1,000 = 10,000 with 6,000 borrowed, admin fee 50, one installment 1,000 + 100.
const txns: CoreTransaction[] = [
  tx({ instrumentId: "gold", type: "buy", quantity: "10", price: "1000", loanId: "L" }),
  tx({ type: "loan_drawdown", price: "6000", loanId: "L" }),
  tx({ type: "fee", price: "50", loanId: "L" }),
  tx({
    type: "loan_repayment",
    price: "1000",
    fees: "100",
    loanId: "L",
    executedAt: at("2025-08-01"),
  }),
  // A fee with no loan is not a financing leg and stays out of the outside flows, as before.
  tx({ type: "fee", price: "7", executedAt: at("2025-08-02") }),
];

describe("boundaryFlowsAt — financed purchase, cash outside", () => {
  it("takes the drawdown in and the loan fee and repayment out, tagged as financing", () => {
    const flows = boundaryFlowsAt(txns, "outside", "IDR", fxAt);
    expect(flows.map((f) => [f.date.toISOString().slice(0, 10), f.amount, !!f.financing])).toEqual([
      ["2025-07-01", -10000, false],
      ["2025-07-01", 6000, true],
      ["2025-07-01", -50, true],
      ["2025-08-01", -1100, true],
    ]);
  });

  it("leaves the inside flows to deposits and withdrawals", () => {
    const inside = [tx({ type: "deposit", price: "5000", executedAt: at("2025-06-01") }), ...txns];
    expect(boundaryFlowsAt(inside, "inside", "IDR", fxAt).map((f) => f.amount)).toEqual([-5000]);
  });
});

describe("enrichContributions — total return of a financed purchase", () => {
  it("never counts the drawdown as money received", () => {
    // Own money in: 10,000 − 6,000 + 50 + 1,100 = 5,150. Gold 11,000 − outstanding 5,000 = 6,000.
    // totalReturnPct = (6,000 + 0 − 5,150) / 5,150 = 850 / 5,150.
    const stats = {
      displayCurrency: "IDR",
      totalContributed: "5150",
      totalWithdrawn: "0",
      netContributed: "5150",
      monthsElapsed: 2,
      monthsActive: 2,
      monthlyAverage: "2575",
      series: [],
      dailySeries: [],
    };
    const flows = boundaryFlowsAt(txns, "outside", "IDR", fxAt);
    const r = enrichContributions(stats, "6000", flows, null, "standard", { totalReturn: true });
    expect(r.totalReturnPct).toBeCloseTo(850 / 5150, 12);
  });
});
