import { describe, it, expect } from "vitest";
import {
  computeTrades,
  mergeTradeLogs,
  summarizePortfolio,
  type CoreTransaction,
} from "../src/index.js";
import { INST, tx } from "./trade-log-helpers.js";

describe("computeTrades — summary", () => {
  it("computes win rate over closed trades on total return (incl. dividends)", () => {
    const a = "inst-a";
    const b = "inst-b";
    const txns: CoreTransaction[] = [
      // Winner: bought, sold higher.
      {
        instrumentId: a,
        type: "buy",
        quantity: "10",
        price: "100",
        fees: "0",
        currency: "EUR",
        executedAt: new Date("2021-01-01"),
      },
      {
        instrumentId: a,
        type: "sell",
        quantity: "10",
        price: "120",
        fees: "0",
        currency: "EUR",
        executedAt: new Date("2021-06-01"),
      },
      // Loser: bought, sold lower.
      {
        instrumentId: b,
        type: "buy",
        quantity: "10",
        price: "100",
        fees: "0",
        currency: "EUR",
        executedAt: new Date("2021-01-01"),
      },
      {
        instrumentId: b,
        type: "sell",
        quantity: "10",
        price: "80",
        fees: "0",
        currency: "EUR",
        executedAt: new Date("2021-06-01"),
      },
    ];
    const log = computeTrades({
      transactions: txns,
      prices: {},
      displayCurrency: "EUR",
      now: new Date("2022-01-01"),
    });
    expect(log.trades).toHaveLength(2);
    expect(log.winRate).toBe(0.5);
    expect(log.totalRealized).toBe("0"); // +200 − 200
  });

  it("average-mode totalRealized reconciles with summarizePortfolio (the consistency guard)", () => {
    // Multi-episode: buy → partial sell → sell-all (close) → rebuy (open).
    const txns: CoreTransaction[] = [
      tx({ type: "buy", quantity: "10", price: "100", executedAt: new Date("2021-01-01") }),
      tx({ type: "sell", quantity: "4", price: "120", executedAt: new Date("2021-03-01") }),
      tx({ type: "sell", quantity: "6", price: "130", executedAt: new Date("2021-06-01") }),
      tx({ type: "buy", quantity: "5", price: "150", executedAt: new Date("2022-01-01") }),
    ];
    const prices = { [INST]: { price: "160", currency: "EUR" } };
    const log = computeTrades({
      transactions: txns,
      prices,
      displayCurrency: "EUR",
      now: new Date("2024-01-01"),
    });
    const summary = summarizePortfolio({ transactions: txns, prices, displayCurrency: "EUR" });
    // Same realized P&L as the dashboard engine — not a divergent third figure.
    expect(log.totalRealized).toBe(summary.totalRealizedPnL);
    expect(log.totalRealized).toBe("260"); // 80 (4@120) + 180 (6@130)
    expect(log.trades).toHaveLength(2); // closed episode + open rebuy
  });

  it("returns an empty log when there are no instrument transactions", () => {
    const log = computeTrades({
      transactions: [
        {
          instrumentId: null,
          type: "deposit",
          quantity: "0",
          price: "500",
          fees: "0",
          currency: "EUR",
          executedAt: new Date("2021-01-01"),
        },
      ],
      prices: {},
      displayCurrency: "EUR",
    });
    expect(log.trades).toEqual([]);
    expect(log.winRate).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// avgHoldingDays — capital-weighted average holding period (issue #308)
// ---------------------------------------------------------------------------
// The "Annualized" figure is XIRR (money-weighted), not CAGR.  For a savings
// plan where capital is deployed gradually, XIRR ≈ totalReturn ÷ avgHoldingYears
// (dollar-weighted) NOT totalReturn ÷ calendarYears.  The mismatch makes the
// annualized figure look ~2× the "naive" expected rate next to the calendar
// period in the UI.  avgHoldingDays surfaces the reconciling denominator.
describe("computeTrades — avgHoldingDays (issue #308)", () => {
  // Savings-plan scenario: 7 equal monthly buys spread over ~1 year, then a
  // single closing sell.  This mirrors the ABBV pattern reported in the issue.
  const SP = "inst-savings";
  const buyDates = [
    "2023-01-01",
    "2023-03-01",
    "2023-05-01",
    "2023-07-01",
    "2023-09-01",
    "2023-11-01",
    "2024-01-01",
  ];
  const savingsPlanTxns: CoreTransaction[] = [
    ...buyDates.map((d) => ({
      instrumentId: SP,
      type: "buy" as const,
      quantity: "1",
      price: "100",
      fees: "0",
      currency: "EUR",
      executedAt: new Date(d),
    })),
    // Sell all 7 shares at a small gain ~2 months after the last buy.
    {
      instrumentId: SP,
      type: "sell" as const,
      quantity: "7",
      price: "101",
      fees: "0",
      currency: "EUR",
      executedAt: new Date("2024-03-01"),
    },
  ];

  it("lump-sum: avgHoldingDays equals holdingDays exactly", () => {
    // A single buy followed by a single sell — no gradual deployment.
    // avgHoldingDays must equal holdingDays: the formula should not diverge here.
    const txns: CoreTransaction[] = [
      {
        instrumentId: SP,
        type: "buy",
        quantity: "7",
        price: "100",
        fees: "0",
        currency: "EUR",
        executedAt: new Date("2023-01-01"),
      },
      {
        instrumentId: SP,
        type: "sell",
        quantity: "7",
        price: "101",
        fees: "0",
        currency: "EUR",
        executedAt: new Date("2024-03-01"),
      },
    ];
    const { trades } = computeTrades({
      transactions: txns,
      prices: {},
      displayCurrency: "EUR",
      now: new Date("2024-06-01"),
    });
    expect(trades).toHaveLength(1);
    const t = trades[0];
    // For a single buy + single sell the weighted average equals the calendar period.
    expect(t.avgHoldingDays).toBe(t.holdingDays);
  });

  it("savings plan: avgHoldingDays is materially shorter than holdingDays", () => {
    // Capital deployed gradually → dollar-weighted average holding < calendar holding.
    const { trades } = computeTrades({
      transactions: savingsPlanTxns,
      prices: {},
      displayCurrency: "EUR",
      now: new Date("2024-06-01"),
    });
    expect(trades).toHaveLength(1);
    const t = trades[0];
    expect(t.status).toBe("closed");
    // Calendar period: 2023-01-01 → 2024-03-01 ≈ 425 days
    expect(t.holdingDays).toBeGreaterThan(400);
    // Weighted average must be shorter because the later tranches had less time invested.
    expect(t.avgHoldingDays).toBeLessThan(t.holdingDays);
    // Weighted average should be roughly half the calendar period (equal tranches,
    // equally spaced → avg is near the midpoint of the deployment window).
    expect(t.avgHoldingDays).toBeLessThan(t.holdingDays * 0.75);
    expect(t.avgHoldingDays).toBeGreaterThan(0);
  });

  it("savings plan: annualizedPct materially exceeds naive CAGR (totalReturn ÷ calendar)", () => {
    // This is the core invariant from issue #308: XIRR > totalReturn ÷ calendarYears
    // because money-weighting recognises that most capital was deployed near the end.
    const { trades } = computeTrades({
      transactions: savingsPlanTxns,
      prices: {},
      displayCurrency: "EUR",
      now: new Date("2024-06-01"),
    });
    const t = trades[0];
    const naiveCagr = (t.totalReturnPct ?? 0) / (t.holdingDays / 365);
    // XIRR should noticeably exceed the naive CAGR for a gradual savings plan.
    expect(t.annualizedPct).not.toBeNull();
    expect(t.annualizedPct!).toBeGreaterThan(naiveCagr * 1.3);
  });

  it("savings plan: totalReturn ÷ avgHoldingYears approximates annualizedPct", () => {
    // The reconciliation that resolves issue #308: once you substitute the
    // capital-weighted holding period for the calendar period, the implied
    // annualized return converges to the XIRR.
    const { trades } = computeTrades({
      transactions: savingsPlanTxns,
      prices: {},
      displayCurrency: "EUR",
      now: new Date("2024-06-01"),
    });
    const t = trades[0];
    const impliedAnn = (t.totalReturnPct ?? 0) / (t.avgHoldingDays / 365);
    // Should be within 20 % of the actual XIRR (loose tolerance — both metrics
    // capture the same economic reality but use different mathematical approaches).
    expect(Math.abs(impliedAnn - t.annualizedPct!)).toBeLessThan(Math.abs(t.annualizedPct!) * 0.2);
  });

  it("open unpriced position falls back to holdingDays (no misleading 0d avg)", () => {
    // If a position has no current price and no dividends, inflows are empty.
    // avgHoldingYears would be ≤0; we must fall back to holdingDays rather than
    // rendering "0d avg" next to a multi-year calendar hold.
    const txns: CoreTransaction[] = [
      {
        instrumentId: SP,
        type: "buy",
        quantity: "1",
        price: "100",
        fees: "0",
        currency: "EUR",
        executedAt: new Date("2022-01-01"),
      },
    ];
    const { trades } = computeTrades({
      transactions: txns,
      prices: {}, // no price → no terminal MV flow → inflows empty
      displayCurrency: "EUR",
      now: new Date("2024-06-01"),
    });
    expect(trades).toHaveLength(1);
    const t = trades[0];
    expect(t.status).toBe("open");
    // Must fall back to holdingDays, not 0.
    expect(t.avgHoldingDays).toBe(t.holdingDays);
    expect(t.avgHoldingDays).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Cross-currency: cost ccy (EUR) ≠ quote ccy (USD)
// ---------------------------------------------------------------------------
// Regression for the PEP bug: a USD-quoted US stock bought in EUR via a
// European broker had its EUR cost basis incorrectly treated as USD, producing
// a large overstatement of invested/totalReturn and a misleadingly negative
// annualizedPct. After the fix both measures agree on sign.
describe("cross-currency trade — USD-quoted, EUR-bought (PEP scenario)", () => {
  const PEP = "inst-pep";
  const NOW = new Date("2026-06-20");

  // Real production values:
  //   buy 0.196633 sh × €127.14 + €1 fee = €26.00 cost
  //   3 × €0.18 dividend = €0.54
  //   market value: 0.196633 × $142.02 = $27.93 USD; at 0.8708 → €24.32
  //   true EUR total return ≈ 24.32 + 0.54 − 26.00 = −1.14 (a real loss)
  const buyTx: CoreTransaction = {
    instrumentId: PEP,
    type: "buy",
    quantity: "0.196633",
    price: "127.14",
    fees: "1",
    currency: "EUR",
    executedAt: new Date("2025-08-26"),
  };
  const div = (date: string): CoreTransaction => ({
    instrumentId: PEP,
    type: "dividend",
    quantity: "0",
    price: "0.18",
    fees: "0",
    currency: "EUR",
    executedAt: new Date(date),
  });
  const prices = { [PEP]: { price: "142.02", currency: "USD" } };
  const fx = (from: string, to: string): string => {
    if (from === "USD" && to === "EUR") return "0.8708";
    if (from === "EUR" && to === "USD") return "1.1484";
    return "1";
  };

  it("invested is in EUR (cost ccy), not USD-treated-as-EUR", () => {
    const { trades } = computeTrades({
      transactions: [buyTx],
      prices,
      displayCurrency: "EUR",
      fx,
      now: NOW,
    });
    expect(trades).toHaveLength(1);
    const t = trades[0];
    // Cost basis ≈ €26.00 (not €22.64 which was the bug)
    expect(Number(t.invested)).toBeCloseTo(26.0, 1);
    // currency label should be EUR (the trade currency), not USD
    expect(t.currency).toBe("EUR");
  });

  it("totalReturn is negative in EUR for a position actually under water", () => {
    const { trades } = computeTrades({
      transactions: [buyTx, div("2025-09-30"), div("2026-01-06"), div("2026-03-31")],
      prices,
      displayCurrency: "EUR",
      fx,
      now: NOW,
    });
    const t = trades[0];
    // Total return = MV (≈24.32) + dividends (0.54) − invested (26.00) ≈ −1.14
    expect(Number(t.totalReturn)).toBeLessThan(0);
    // annualizedPct should also be negative (consistent with totalReturn sign)
    expect(t.annualizedPct).toBeLessThan(0);
    // totalReturnPct should be negative
    expect(t.totalReturnPct).toBeLessThan(0);
  });

  it("same-currency position (EUR/EUR) is unaffected — no regression", () => {
    const I = "inst-eur";
    const { trades } = computeTrades({
      transactions: [
        {
          instrumentId: I,
          type: "buy",
          quantity: "10",
          price: "100",
          fees: "0",
          currency: "EUR",
          executedAt: new Date("2024-01-01"),
        },
      ],
      prices: { [I]: { price: "120", currency: "EUR" } },
      displayCurrency: "EUR",
      now: NOW,
    });
    expect(trades).toHaveLength(1);
    const t = trades[0];
    expect(t.invested).toBe("1000");
    expect(Number(t.unrealizedPnL)).toBeCloseTo(200, 0);
    expect(t.currency).toBe("EUR");
  });
});

describe("portfolio attribution and realizedByPortfolio", () => {
  it("stamps portfolioId on trades and builds realizedByPortfolio in computeTrades", () => {
    const log = computeTrades({
      portfolioId: "pf-1",
      excludedCount: 1,
      transactions: [
        {
          instrumentId: "inst-a",
          type: "buy",
          quantity: "10",
          price: "100",
          fees: "0",
          currency: "EUR",
          executedAt: new Date("2024-01-01"),
        },
        {
          instrumentId: "inst-a",
          type: "sell",
          quantity: "10",
          price: "125",
          fees: "0",
          currency: "EUR",
          executedAt: new Date("2024-06-01"),
        },
      ],
      prices: {},
      displayCurrency: "EUR",
      fx: () => "1",
    });

    expect(log.trades).toHaveLength(1);
    expect(log.trades[0]!.portfolioId).toBe("pf-1");
    expect(log.realizedByPortfolio).toEqual([
      { portfolioId: "pf-1", amount: "250", closed: 1, excluded: 1 },
    ]);
  });

  it("merges realizedByPortfolio across portfolios, including all-excluded depots", () => {
    const buySell = (id: string, buyPrice: string, sellPrice: string) => [
      {
        instrumentId: id,
        type: "buy" as const,
        quantity: "10",
        price: buyPrice,
        fees: "0",
        currency: "EUR",
        executedAt: new Date("2024-01-01"),
      },
      {
        instrumentId: id,
        type: "buy" as const,
        quantity: "10",
        price: "200",
        fees: "0",
        currency: "EUR",
        executedAt: new Date("2024-02-01"),
      },
      {
        instrumentId: id,
        type: "sell" as const,
        quantity: "10",
        price: sellPrice,
        fees: "0",
        currency: "EUR",
        executedAt: new Date("2024-06-01"),
      },
    ];

    const logA = computeTrades({
      portfolioId: "pf-a",
      transactions: buySell("inst-a", "100", "180"),
      prices: { "inst-a": { price: "180", currency: "EUR" } },
      displayCurrency: "EUR",
      fx: () => "1",
      method: "fifo",
    });
    const logB = computeTrades({
      portfolioId: "pf-b",
      excludedCount: 2,
      transactions: [],
      prices: {},
      displayCurrency: "EUR",
      fx: () => "1",
      method: "fifo",
    });

    const merged = mergeTradeLogs([logA, logB], "EUR", "fifo");
    expect(merged.trades[0]!.portfolioId).toBe("pf-a");
    expect(merged.realizedByPortfolio).toEqual([
      { portfolioId: "pf-a", amount: "800", closed: 0, excluded: 0 },
      { portfolioId: "pf-b", amount: "0", closed: 0, excluded: 2 },
    ]);
    expect(merged.totalRealized).toBe("800");
  });

  it("falls back to per-trade portfolioId when realizedByPortfolio is omitted", () => {
    const base = computeTrades({
      transactions: [
        {
          instrumentId: "inst-1",
          type: "buy",
          quantity: "10",
          price: "100",
          fees: "0",
          currency: "EUR",
          executedAt: new Date("2024-01-01"),
        },
        {
          instrumentId: "inst-1",
          type: "sell",
          quantity: "10",
          price: "130",
          fees: "0",
          currency: "EUR",
          executedAt: new Date("2024-02-01"),
        },
      ],
      prices: {},
      displayCurrency: "EUR",
      fx: () => "1",
    });
    expect(base.realizedByPortfolio).toBeUndefined();
    const withPortfolioId = {
      ...base,
      trades: base.trades.map((tr) => ({ ...tr, portfolioId: "pf-fixture" })),
    };

    const merged = mergeTradeLogs([withPortfolioId], "EUR", "average");
    expect(merged.realizedByPortfolio).toEqual([
      { portfolioId: "pf-fixture", amount: "300", closed: 1, excluded: 0 },
    ]);
  });

  it("mergeTradeLogs concatenates the trades excluded for a missing FX rate", () => {
    const excluded = (portfolioId: string) => ({
      portfolioId,
      instrumentId: `inst-${portfolioId}`,
      currency: "CAD",
      status: "closed" as const,
      entryDate: "2024-01-10",
      exitDate: "2024-09-02",
      invested: "275.4",
      realizedPnL: "29.1",
      dividends: "0",
    });
    const empty = computeTrades({
      transactions: [],
      prices: {},
      displayCurrency: "EUR",
      fx: () => "1",
    });
    const merged = mergeTradeLogs(
      [
        { ...empty, excludedForFx: [excluded("a")] },
        empty,
        { ...empty, excludedForFx: [excluded("b")] },
      ],
      "EUR",
      "average",
    );
    expect(merged.excludedForFx?.map((t) => t.portfolioId)).toEqual(["a", "b"]);
    expect(merged.totalRealized).toBe("0");
    expect(mergeTradeLogs([empty], "EUR", "average").excludedForFx).toEqual([]);
  });

  it("flags open trades valued at cost when no market price is available, and false when priced or closed", () => {
    const log = computeTrades({
      transactions: [
        {
          instrumentId: "inst-unpriced",
          type: "buy",
          quantity: "10",
          price: "100",
          fees: "0",
          currency: "EUR",
          executedAt: new Date("2024-01-01"),
        },
        {
          instrumentId: "inst-priced",
          type: "buy",
          quantity: "5",
          price: "50",
          fees: "0",
          currency: "EUR",
          executedAt: new Date("2024-01-02"),
        },
        {
          instrumentId: "inst-closed",
          type: "buy",
          quantity: "4",
          price: "25",
          fees: "0",
          currency: "EUR",
          executedAt: new Date("2024-01-03"),
        },
        {
          instrumentId: "inst-closed",
          type: "sell",
          quantity: "4",
          price: "30",
          fees: "0",
          currency: "EUR",
          executedAt: new Date("2024-02-01"),
        },
      ],
      prices: {
        "inst-priced": { price: "60", currency: "EUR" },
      },
      displayCurrency: "EUR",
      fx: () => "1",
      now: new Date("2024-06-01"),
    });

    const unpriced = log.trades.find((t) => t.instrumentId === "inst-unpriced");
    const priced = log.trades.find((t) => t.instrumentId === "inst-priced");
    const closed = log.trades.find((t) => t.instrumentId === "inst-closed");

    expect(unpriced?.status).toBe("open");
    expect(unpriced?.valuedAtCost).toBe(true);
    expect(unpriced?.unrealizedPnL).toBe("0");

    expect(priced?.status).toBe("open");
    expect(priced?.valuedAtCost).toBe(false);
    expect(priced?.unrealizedPnL).toBe("50");

    expect(closed?.status).toBe("closed");
    expect(closed?.valuedAtCost).toBe(false);
  });
});
