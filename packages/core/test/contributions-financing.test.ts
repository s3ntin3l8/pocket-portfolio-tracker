import { describe, it, expect } from "vitest";
import {
  boundaryFlowPoints,
  contributionStats,
  isFinancingLeg,
  liabilityBalances,
  summarizePortfolio,
  type CoreTransaction,
} from "../src/index.js";

// A financed purchase contributes the investor's own money only (docs/loans.md, #1459).
// Every expected figure below is derived by hand in its comment.

const same = () => "1";

function tx(p: Partial<CoreTransaction>): CoreTransaction {
  return {
    instrumentId: null,
    type: "deposit",
    quantity: "0",
    price: "0",
    fees: "0",
    currency: "IDR",
    executedAt: new Date("2025-07-01T10:00:00Z"),
    ...p,
  };
}

const at = (d: string) => new Date(`${d}T10:00:00Z`);

/** Buy 10 g @ 1,000 (10,000), borrow 6,000, admin fee 50, a 20 discount, then two installments
 *  of 1,000 principal + 100 margin. */
function contract(): CoreTransaction[] {
  return [
    tx({
      instrumentId: "gold",
      type: "buy",
      quantity: "10",
      price: "1000",
      loanId: "L",
      executedAt: at("2025-07-01"),
    }),
    tx({ type: "loan_drawdown", price: "6000", loanId: "L", executedAt: at("2025-07-01") }),
    tx({ type: "fee", price: "50", loanId: "L", executedAt: at("2025-07-01") }),
    tx({ type: "fee", price: "-20", loanId: "L", executedAt: at("2025-07-01") }),
    tx({
      type: "loan_repayment",
      price: "1000",
      fees: "100",
      loanId: "L",
      installmentN: 1,
      executedAt: at("2025-08-01"),
    }),
    tx({
      type: "loan_repayment",
      price: "1000",
      fees: "100",
      loanId: "L",
      installmentN: 2,
      executedAt: at("2025-09-01"),
    }),
  ];
}

describe("isFinancingLeg", () => {
  it("is the drawdown, every repayment and a loan's own fee leg — not a plain fee or the buy", () => {
    expect(isFinancingLeg({ type: "loan_drawdown", loanId: "L" })).toBe(true);
    expect(isFinancingLeg({ type: "loan_repayment", loanId: "L" })).toBe(true);
    // A repayment recorded by hand without a loan link still reduces the liability.
    expect(isFinancingLeg({ type: "loan_repayment", loanId: null })).toBe(true);
    expect(isFinancingLeg({ type: "fee", loanId: "L" })).toBe(true);
    expect(isFinancingLeg({ type: "fee", loanId: null })).toBe(false);
    expect(isFinancingLeg({ type: "buy", loanId: "L" })).toBe(false);
  });
});

describe("contributionStats — a financed purchase, cash OUTSIDE", () => {
  it("contributes the down payment, the loan fees and each installment (principal + margin)", () => {
    // July: 10,000 − 6,000 + 50 − 20 = 4,030. August, September: 1,100 each. Total 6,230.
    const s = contributionStats({
      txns: contract(),
      displayCurrency: "IDR",
      fx: same,
      boundary: "outside",
    });
    expect(s.series).toEqual([
      { month: "2025-07", contributed: "4030" },
      { month: "2025-08", contributed: "1100" },
      { month: "2025-09", contributed: "1100" },
    ]);
    expect(s.totalContributed).toBe("6230");
    expect(s.totalWithdrawn).toBe("0");
    expect(s.netContributed).toBe("6230");
  });

  it("pairs with a value that nets the outstanding principal: the gap is gain − financing", () => {
    // Gold at 1,100 / g = 11,000; outstanding 6,000 − 2,000 = 4,000 → value 7,000.
    // 7,000 − 6,230 = 770 = gain 1,000 − (margin 200 + admin 50 − discount 20).
    const txns = contract();
    const summary = summarizePortfolio({
      transactions: txns,
      prices: { gold: { price: "1100", currency: "IDR" } },
      displayCurrency: "IDR",
      fx: same,
      cashCounted: false,
    });
    const s = contributionStats({ txns, displayCurrency: "IDR", fx: same, boundary: "outside" });
    expect(liabilityBalances(txns)).toEqual({ IDR: "4000" });
    expect(summary.netWorth).toBe("7000");
    expect(Number(summary.netWorth) - Number(s.netContributed)).toBe(770);
  });

  it("a skipped installment contributes nothing; an early payoff contributes principal + fee", () => {
    // Installment 2 skipped (no row). Paid off on 2025-10-15: the remaining 5,000 + a 75 fee.
    // 4,030 + 1,100 + 5,075 = 10,205 = 10,000 own money for the gold + 205 financing costs.
    const txns = [
      ...contract().filter((t) => t.installmentN !== 2),
      tx({
        type: "loan_repayment",
        price: "5000",
        fees: "75",
        loanId: "L",
        installmentN: null,
        executedAt: at("2025-10-15"),
      }),
    ];
    const s = contributionStats({ txns, displayCurrency: "IDR", fx: same, boundary: "outside" });
    expect(s.series).toEqual([
      { month: "2025-07", contributed: "4030" },
      { month: "2025-08", contributed: "1100" },
      { month: "2025-10", contributed: "5075" },
    ]);
    expect(s.netContributed).toBe("10205");
    expect(liabilityBalances(txns)).toEqual({ IDR: "0" });
  });

  it("a sale draws the financing costs out of the pool with the shares", () => {
    // Pay off on 2025-10-01 (remaining 4,000 + a 30 fee), then sell. Pool cost: 10,000 + admin 50
    // − discount 20 + margin 200 + fee 30 = 10,260 for 10 g.
    const paidOff = [
      ...contract(),
      tx({
        type: "loan_repayment",
        price: "4000",
        fees: "30",
        loanId: "L",
        executedAt: at("2025-10-01"),
      }),
    ];
    const sell = (qty: string, d: string) =>
      tx({ instrumentId: "gold", type: "sell", quantity: qty, price: "1200", executedAt: at(d) });
    // Contributed: 4,030 + 1,100 + 1,100 + 4,030 = 10,260.
    // Half sold: 5 × 10,260 / 10 = 5,130 out → 5,130 still contributed, the open half's cost.
    const half = contributionStats({
      txns: [...paidOff, sell("5", "2025-10-10")],
      displayCurrency: "IDR",
      fx: same,
      boundary: "outside",
    });
    expect(half.totalContributed).toBe("10260");
    expect(half.totalWithdrawn).toBe("5130");
    expect(half.netContributed).toBe("5130");
    // All sold: 10,260 out → nothing left contributed, the same as an unfinanced exit.
    const all = contributionStats({
      txns: [...paidOff, sell("10", "2025-10-10")],
      displayCurrency: "IDR",
      fx: same,
      boundary: "outside",
    });
    expect(all.totalWithdrawn).toBe("10260");
    expect(all.netContributed).toBe("0");
  });

  it("a financing leg booked ahead of its buy at the same instant still joins the pool", () => {
    // Fee leg first, then the buy and a full sale: 10,000 + 50 in, 10,050 out.
    const txns = [
      tx({ type: "fee", price: "50", loanId: "L", executedAt: at("2025-07-01") }),
      tx({
        instrumentId: "gold",
        type: "buy",
        quantity: "10",
        price: "1000",
        loanId: "L",
        executedAt: at("2025-07-01"),
      }),
      tx({
        instrumentId: "gold",
        type: "sell",
        quantity: "10",
        price: "1000",
        executedAt: at("2025-08-01"),
      }),
    ];
    const s = contributionStats({ txns, displayCurrency: "IDR", fx: same, boundary: "outside" });
    expect(s.totalWithdrawn).toBe("10050");
    expect(s.netContributed).toBe("0");
  });

  it("boundaryFlowPoints carries the same own-money flows, at each row's date", () => {
    expect(boundaryFlowPoints(contract(), "outside", "IDR", same)).toEqual([
      { amount: -10000, date: at("2025-07-01") },
      { amount: 6000, date: at("2025-07-01") },
      { amount: -50, date: at("2025-07-01") },
      { amount: 20, date: at("2025-07-01") },
      { amount: -1100, date: at("2025-08-01") },
      { amount: -1100, date: at("2025-09-01") },
    ]);
  });
});

describe("contributionStats — a financed purchase, cash INSIDE", () => {
  it("is unchanged: only deposits cross the boundary, never a loan leg", () => {
    const txns = [
      tx({ type: "deposit", price: "8000", executedAt: at("2025-06-20") }),
      ...contract(),
    ];
    const s = contributionStats({ txns, displayCurrency: "IDR", fx: same, boundary: "inside" });
    expect(s.netContributed).toBe("8000");
    expect(boundaryFlowPoints(txns, "inside", "IDR", same)).toEqual([
      { amount: -8000, date: at("2025-06-20") },
    ]);
  });
});

describe("a portfolio without loans", () => {
  // The financing rule only reads loan legs. A loan-free book with every other cash-only row
  // (a plain fee, interest, a deposit, a withdrawal, an adjustment, a dividend) must give the
  // same result as the same book with those rows removed — what the outside walk did before.
  const securities: CoreTransaction[] = [
    tx({ instrumentId: "a", type: "buy", quantity: "4", price: "25", fees: "1", currency: "EUR" }),
    tx({
      instrumentId: "a",
      type: "sell",
      quantity: "1",
      price: "30",
      currency: "EUR",
      executedAt: at("2025-08-01"),
    }),
    tx({
      instrumentId: "a",
      type: "transfer_in",
      quantity: "2",
      price: "20",
      currency: "EUR",
      executedAt: at("2025-09-01"),
    }),
  ];
  const cashOnly: CoreTransaction[] = [
    tx({ type: "fee", price: "5", currency: "EUR", executedAt: at("2025-07-02") }),
    tx({ type: "interest", price: "3", currency: "EUR", executedAt: at("2025-07-03") }),
    tx({ type: "deposit", price: "500", currency: "EUR", executedAt: at("2025-06-01") }),
    tx({ type: "withdrawal", price: "50", currency: "EUR", executedAt: at("2025-10-01") }),
    tx({ type: "adjustment", price: "-2", currency: "EUR", executedAt: at("2025-10-02") }),
    tx({
      instrumentId: "a",
      type: "dividend",
      price: "4",
      currency: "EUR",
      executedAt: at("2025-09-15"),
    }),
  ];
  const now = new Date("2025-12-31T00:00:00Z");

  it("gives the same contribution stats and flow points as without the cash-only rows", () => {
    const run = (txns: CoreTransaction[]) => ({
      stats: contributionStats({
        txns,
        displayCurrency: "EUR",
        fx: same,
        boundary: "outside",
        now,
      }),
      points: boundaryFlowPoints(txns, "outside", "EUR", same),
    });
    expect(run([...securities, ...cashOnly])).toEqual(run(securities));
  });

  it("matches the hand-derived outside figures", () => {
    // In: buy 4 × 25 + 1 = 101, transfer_in 2 × 20 = 40 → 141. Out: 1 share at 101 / 4 = 25.25.
    const s = contributionStats({
      txns: [...securities, ...cashOnly],
      displayCurrency: "EUR",
      fx: same,
      boundary: "outside",
      now,
    });
    expect(s.totalContributed).toBe("141");
    expect(s.totalWithdrawn).toBe("25.25");
    expect(s.netContributed).toBe("115.75");
  });
});
