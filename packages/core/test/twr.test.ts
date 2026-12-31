import { describe, it, expect } from "vitest";
import {
  buildDailyValueFlows,
  chainIndex,
  aggregateValueFlows,
  twrFields,
  splitAdjustmentFactor,
  computeHoldings,
  type DailyValueFlow,
  type PriceSeriesKind,
} from "../src/index.js";
import type { CoreTransaction, CorporateAction } from "../src/index.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const noFx = () => (_from: string, _to: string) => "1";

function tx(p: Partial<CoreTransaction> & { instrumentId: string }): CoreTransaction {
  return {
    type: "buy",
    quantity: "0",
    price: "0",
    fees: "0",
    currency: "IDR",
    executedAt: new Date("2026-01-01"),
    ...p,
  };
}

/**
 * Build a minimal pipeline: transactions → DailyValueFlows → IndexPoints.
 * priceMap: { [instrumentId]: { [date]: string } }
 * kindsMap: { [instrumentId]: PriceSeriesKind }
 * cas: corporate actions (optional)
 * flowDateOf: optional override
 */
function pipeline(opts: {
  transactions: CoreTransaction[];
  priceMap: Record<string, Record<string, string>>;
  dates: string[];
  kindsMap?: Record<string, PriceSeriesKind>;
  cas?: CorporateAction[];
  flowDateOf?: (tx: CoreTransaction) => string;
}) {
  const { transactions, priceMap, dates, kindsMap = {}, cas = [], flowDateOf } = opts;

  const flows = buildDailyValueFlows({
    transactions,
    corporateActions: cas,
    dates,
    priceAt: (instrumentId, date) => {
      const dayClose = priceMap[instrumentId]?.[date];
      if (dayClose == null) return null;
      return { close: dayClose, currency: "IDR" };
    },
    fxAt: noFx,
    baseCurrency: "IDR",
    kindOf: (id) => kindsMap[id] ?? "realSeries",
    ...(flowDateOf ? { flowDateOf } : {}),
  });

  return { flows, index: chainIndex(flows) };
}

// ---------------------------------------------------------------------------
// 1. splitAdjustmentFactor unit tests
// ---------------------------------------------------------------------------

describe("splitAdjustmentFactor", () => {
  const STOCK = "inst-stock";

  it("returns 1 when there are no corporate actions", () => {
    const factor = splitAdjustmentFactor([], STOCK, "2026-01-01");
    expect(factor.toNumber()).toBe(1);
  });

  it("returns the split ratio for a CA whose exDate is after the query date", () => {
    const cas: CorporateAction[] = [
      { instrumentId: STOCK, type: "split", ratio: "2", exDate: new Date("2026-01-02") },
    ];
    // Querying day 01 — split ex-date 02 is AFTER → factor = 2
    const factor = splitAdjustmentFactor(cas, STOCK, "2026-01-01");
    expect(factor.toNumber()).toBe(2);
  });

  it("returns 1 for a CA whose exDate equals the query date (not strictly after)", () => {
    const cas: CorporateAction[] = [
      { instrumentId: STOCK, type: "split", ratio: "2", exDate: new Date("2026-01-01") },
    ];
    const factor = splitAdjustmentFactor(cas, STOCK, "2026-01-01");
    expect(factor.toNumber()).toBe(1);
  });

  it("returns 1 for a CA whose exDate is before the query date", () => {
    const cas: CorporateAction[] = [
      { instrumentId: STOCK, type: "split", ratio: "2", exDate: new Date("2025-12-31") },
    ];
    const factor = splitAdjustmentFactor(cas, STOCK, "2026-01-01");
    expect(factor.toNumber()).toBe(1);
  });

  it("chains multiple splits multiplicatively", () => {
    const cas: CorporateAction[] = [
      { instrumentId: STOCK, type: "split", ratio: "2", exDate: new Date("2026-02-01") },
      { instrumentId: STOCK, type: "split", ratio: "3", exDate: new Date("2026-03-01") },
    ];
    // Both exDates after 2026-01-01 → factor = 2 × 3 = 6
    const factor = splitAdjustmentFactor(cas, STOCK, "2026-01-01");
    expect(factor.toNumber()).toBe(6);
  });

  it("ignores corporate actions for other instruments", () => {
    const cas: CorporateAction[] = [
      { instrumentId: "other-inst", type: "split", ratio: "5", exDate: new Date("2026-02-01") },
    ];
    const factor = splitAdjustmentFactor(cas, STOCK, "2026-01-01");
    expect(factor.toNumber()).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 2. Flat price → constant index
// ---------------------------------------------------------------------------

describe("TWR: flat price keeps index at 100", () => {
  it("index stays at 100 when price does not move", () => {
    // Buy 100 shares at 100 IDR; price stays at 100 for 3 days.
    const INST = "inst-flat";
    const txs = [
      tx({
        instrumentId: INST,
        type: "buy",
        quantity: "100",
        price: "100",
        executedAt: new Date("2026-01-01"),
      }),
    ];
    const priceMap = {
      [INST]: { "2026-01-01": "100", "2026-01-02": "100", "2026-01-03": "100" },
    };
    const { index } = pipeline({
      transactions: txs,
      priceMap,
      dates: ["2026-01-01", "2026-01-02", "2026-01-03"],
    });

    expect(index).toHaveLength(3);
    // First day: index base = 100
    expect(index[0].index).toBe("100");
    // Subsequent days: price flat → no return → index stays at 100
    expect(Number(index[1].index)).toBeCloseTo(100, 6);
    expect(Number(index[2].index)).toBeCloseTo(100, 6);
    expect(Number(index[0].pct)).toBeCloseTo(0, 6);
    expect(Number(index[1].pct)).toBeCloseTo(0, 6);
    expect(Number(index[2].pct)).toBeCloseTo(0, 6);
  });
});

// ---------------------------------------------------------------------------
// 3. Split-adjustment: 2:1 split does not show as a gain
// ---------------------------------------------------------------------------

describe("TWR: 2:1 split does not dent or inflate the index", () => {
  it("index stays flat when raw prices are back-adjusted through a 2:1 split", () => {
    /**
     * Setup:
     *   Day 01: buy 100 shares at 1000 IDR. computeHoldings always returns
     *           post-split qty (200) regardless of asOf — so priceAt must
     *           return adjusted prices to keep MV consistent.
     *   Day 01: raw close 1000 → splitAdjFactor (exDate=02 > 01) = 2
     *            → adjustedClose = 1000/2 = 500, MV = 200 × 500 = 100000
     *   Day 02 (split ex-date): raw 500 → splitAdjFactor (exDate=02 not > 02) = 1
     *            → adjustedClose = 500, MV = 200 × 500 = 100000
     *   Day 03: raw 500 → adjustedClose = 500, MV = 200 × 500 = 100000
     *   No performance change → index stays at 100.
     */
    const INST = "inst-split";
    const cas: CorporateAction[] = [
      { instrumentId: INST, type: "split", ratio: "2", exDate: new Date("2026-01-02") },
    ];

    const txs = [
      tx({
        instrumentId: INST,
        type: "buy",
        quantity: "100",
        price: "1000",
        executedAt: new Date("2026-01-01"),
      }),
    ];

    const dates = ["2026-01-01", "2026-01-02", "2026-01-03"];

    // Prices injected are ALREADY split-adjusted by the caller (as the production
    // code expects): adjustedClose(d) = rawClose(d) / splitAdjustmentFactor(cas, id, d)
    // Day 01: raw 1000 / factor(2) = 500
    // Day 02: raw 500  / factor(1) = 500
    // Day 03: raw 500  / factor(1) = 500
    const priceMap = {
      [INST]: { "2026-01-01": "500", "2026-01-02": "500", "2026-01-03": "500" },
    };

    const { index } = pipeline({ transactions: txs, priceMap, dates, cas });

    expect(Number(index[0].index)).toBeCloseTo(100, 6);
    expect(Number(index[1].index)).toBeCloseTo(100, 6);
    expect(Number(index[2].index)).toBeCloseTo(100, 6);
    expect(Number(index[0].pct)).toBeCloseTo(0, 6);
    expect(Number(index[1].pct)).toBeCloseTo(0, 6);
    expect(Number(index[2].pct)).toBeCloseTo(0, 6);
  });
});

// ---------------------------------------------------------------------------
// 4. Sell doesn't dent the performance line
// ---------------------------------------------------------------------------

describe("TWR: sell does not drop the performance index", () => {
  it("index shows +10% gain after price rises, and holds after selling all shares", () => {
    /**
     * Day 01: buy 100 shares at 100. MV = 10000. effectiveFlow = +10000 (cost).
     *         prevMv = null → index = 100.
     * Day 02: price 110. MV = 11000. effectiveFlow = 0.
     *         rt = (11000 - 0) / 10000 - 1 = 0.10. index = 110.
     * Day 03: sell 100 shares at 110. MV = 0.
     *         effectiveFlow = -(-cashFlow(sell)) = -11000 (proceeds subtracted → flow negative).
     *         Actually: cashFlow(sell) = +11000; flow = -cashFlow = -11000.
     *         rt = (0 - (-11000)) / 11000 - 1 = 11000/11000 - 1 = 0. index = 110.
     */
    const INST = "inst-sell";
    const txs = [
      tx({
        instrumentId: INST,
        type: "buy",
        quantity: "100",
        price: "100",
        executedAt: new Date("2026-01-01"),
      }),
      tx({
        instrumentId: INST,
        type: "sell",
        quantity: "100",
        price: "110",
        executedAt: new Date("2026-01-03"),
      }),
    ];
    const priceMap = {
      [INST]: { "2026-01-01": "100", "2026-01-02": "110" },
      // Day 03: after sell, holding is zero — priceAt returns null is fine
    };
    const { index } = pipeline({
      transactions: txs,
      priceMap,
      dates: ["2026-01-01", "2026-01-02", "2026-01-03"],
    });

    // Day 01: base = 100
    expect(Number(index[0].index)).toBeCloseTo(100, 6);
    // Day 02: +10%
    expect(Number(index[1].index)).toBeCloseTo(110, 6);
    // Day 03: sell does NOT drop index back to 100
    expect(Number(index[2].index)).toBeCloseTo(110, 6);
    expect(Number(index[2].pct)).toBeCloseTo(10, 6);
  });
});

// ---------------------------------------------------------------------------
// 5. Dividend (realSeries) → flat on ex-date
// ---------------------------------------------------------------------------

describe("TWR: dividend on ex-date keeps index flat for realSeries", () => {
  it("price drop on ex-date is neutralised by netting the dividend income", () => {
    /**
     * Day 01: buy 100 shares at 1000. MV = 100000. Flow = +100000.
     *         prevMv = null → index = 100.
     * Day 02 (ex-date): price 990 (reflects 10 IDR/share × 100 = 1000 total dividend).
     *         Dividend txn (quantity=0, price=1000, total=1000) attributed to day 02.
     *         For realSeries: flow = -cashFlow(dividend) = -1000 (income subtracted from flow).
     *         effectiveFlow = 0 (no buy/sell) + (-1000) = -1000.
     *         MV = 100 × 990 = 99000.
     *         rt = (99000 - (-1000)) / 100000 - 1 = 100000/100000 - 1 = 0 → index = 100.
     */
    const INST = "inst-dividend";
    const txs = [
      tx({
        instrumentId: INST,
        type: "buy",
        quantity: "100",
        price: "1000",
        executedAt: new Date("2026-01-01"),
      }),
      // Dividend of 1000 IDR total (10/share × 100 shares). executedAt = ex-date.
      tx({
        instrumentId: INST,
        type: "dividend",
        quantity: "0",
        price: "1000",
        executedAt: new Date("2026-01-02"),
      }),
    ];
    const priceMap = {
      [INST]: { "2026-01-01": "1000", "2026-01-02": "990" },
    };
    const { index } = pipeline({
      transactions: txs,
      priceMap,
      dates: ["2026-01-01", "2026-01-02"],
      kindsMap: { [INST]: "realSeries" },
    });

    expect(Number(index[0].index)).toBeCloseTo(100, 6);
    // Ex-date: dividend + price drop cancel out → index stays flat
    expect(Number(index[1].index)).toBeCloseTo(100, 6);
    expect(Number(index[1].pct)).toBeCloseTo(0, 6);
  });
});

// ---------------------------------------------------------------------------
// 6. Bond flat-proxy + coupon → index does NOT jump
// ---------------------------------------------------------------------------

describe("TWR: coupon on a flatProxy bond does not inflate the index", () => {
  it("index stays flat when a coupon is received but the bond price does not drop", () => {
    /**
     * Bond with face value 1,000,000 IDR; kindOf = "flatProxy".
     * Day 01: buy 1 bond at 1000000. MV = 1000000.
     * Day 02: price still 1000000 (NAV/flat proxy — no ex-date drop).
     *         Coupon txn 25000 IDR. For flatProxy: NOT netted in effectiveFlow.
     *         effectiveFlow = 0. rt = 1000000/1000000 - 1 = 0. index = 100.
     *
     * If coupon WERE netted (realSeries): flow = -25000,
     *         rt = (1000000 - (-25000)) / 1000000 - 1 = +2.5% → index = 102.5.
     * We assert the index is NOT 102.5.
     */
    const INST = "inst-bond";
    const txs = [
      tx({
        instrumentId: INST,
        type: "buy",
        quantity: "1",
        price: "1000000",
        executedAt: new Date("2026-01-01"),
      }),
      tx({
        instrumentId: INST,
        type: "coupon",
        quantity: "0",
        price: "25000",
        executedAt: new Date("2026-01-02"),
      }),
    ];
    const priceMap = {
      [INST]: { "2026-01-01": "1000000", "2026-01-02": "1000000" },
    };
    const { index } = pipeline({
      transactions: txs,
      priceMap,
      dates: ["2026-01-01", "2026-01-02"],
      kindsMap: { [INST]: "flatProxy" },
    });

    expect(Number(index[0].index)).toBeCloseTo(100, 6);
    // Must NOT be +2.5%
    expect(Number(index[1].index)).toBeCloseTo(100, 6);
    expect(Number(index[1].pct)).toBeCloseTo(0, 6);
  });
});

// ---------------------------------------------------------------------------
// 7. V₋₁ = 0 reset: buy after zero state carries forward without divide-by-zero
// ---------------------------------------------------------------------------

describe("TWR: V_{t-1} = 0 carry-forward (no divide-by-zero)", () => {
  it("index stays at 100 and is finite when portfolio starts from zero", () => {
    /**
     * Day 01: no holdings → MV = 0. Index base = 100 (first day, no prev).
     *         prevMv = 0.
     * Day 02: buy 100 shares at 100 (executedAt=01-01 but processed on 01-02 via flow date).
     *         Actually, buy at 01-01 so computeHoldings gives 100 shares from day 01.
     *
     * Easier: use priceAt returning null on day 01 → MV = 0.
     *         Day 01: priceAt returns null → MV = 0. Index = 100 (first). prevMv = 0.
     *         Day 02: priceAt returns 100 → MV = 10000.
     *         prevMv = 0 → carry-forward: index stays at 100.
     */
    const INST = "inst-zero";
    const txs = [
      tx({
        instrumentId: INST,
        type: "buy",
        quantity: "100",
        price: "100",
        executedAt: new Date("2026-01-01"),
      }),
    ];
    const priceMap = {
      // Day 01: no price yet → priceAt returns null → MV=0
      [INST]: { "2026-01-02": "100", "2026-01-03": "110" },
    };
    const { index } = pipeline({
      transactions: txs,
      priceMap,
      dates: ["2026-01-01", "2026-01-02", "2026-01-03"],
    });

    // All index values must be finite numbers
    for (const pt of index) {
      expect(Number.isFinite(Number(pt.index))).toBe(true);
      expect(Number.isNaN(Number(pt.index))).toBe(false);
    }

    // Day 01: first point, index = 100 (base)
    expect(Number(index[0].index)).toBeCloseTo(100, 6);
    // Day 02: prevMv = 0 → carry-forward, index still 100
    expect(Number(index[1].index)).toBeCloseTo(100, 6);
    // Day 03: price rises from 100 to 110, prevMv = 10000 (non-zero now)
    //         rt = 11000/10000 - 1 = 0.10 → index = 110
    expect(Number(index[2].index)).toBeCloseTo(110, 6);
  });
});

// ---------------------------------------------------------------------------
// 8b. Price-gap collapse: a single unpriced day for a held instrument must not
//     permanently zero the index (the real-world bug behind a phantom -100%
//     drawdown / "-176% vs benchmark").
// ---------------------------------------------------------------------------

describe("TWR: a single MV=0/flow=0 gap day does not permanently zero the index", () => {
  it("carries the index forward through a price-gap day instead of collapsing to 0", () => {
    /**
     * Reproduces a snapshot-generation gap: a held instrument's price goes missing for
     * one day (recorded upstream as marketValue=0, effectiveFlow=0) with no compensating
     * flow, then the price returns.
     *   Day 01: mv=1000, flow=1000 (initial buy) → index = 100 (first point).
     *   Day 02: mv=1100, flow=0 → +10% → index = 110.
     *   Day 03 (gap): mv=0, flow=0 → naive rt = (0-0)/1100 - 1 = -1 → would zero the index.
     *   Day 04 (recovered): mv=1150, flow=0.
     */
    const series: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "1000", effectiveFlow: "1000" },
      { date: "2026-01-02", marketValue: "1100", effectiveFlow: "0" },
      { date: "2026-01-03", marketValue: "0", effectiveFlow: "0" }, // gap day
      { date: "2026-01-04", marketValue: "1150", effectiveFlow: "0" },
    ];

    const index = chainIndex(series);

    expect(Number(index[0].index)).toBeCloseTo(100, 6);
    expect(Number(index[1].index)).toBeCloseTo(110, 6);
    // Gap day: index carries forward at 110, NOT collapsed to 0 (-100%).
    expect(Number(index[2].index)).toBeCloseTo(110, 6);
    expect(Number(index[2].pct)).toBeCloseTo(10, 6);
    // Recovery day: prevMv is 0 (the gap day's mv) → carries forward again, matching the
    // existing V_{t-1}=0 reset-proof semantics (see test 7) rather than computing a
    // spurious jump from 0 to 1150.
    expect(Number(index[3].index)).toBeCloseTo(110, 6);

    // Every point stays finite and never goes to (or through) zero.
    for (const pt of index) {
      expect(Number.isFinite(Number(pt.index))).toBe(true);
      expect(Number(pt.index)).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------
// 8. Aggregate ≠ average of per-portfolio indices (dollar-weighted)
// ---------------------------------------------------------------------------

describe("TWR: aggregateValueFlows then chainIndex ≠ average of per-portfolio indices", () => {
  it("uses unequal-size portfolios to show aggregate ≠ arithmetic average", () => {
    /**
     * Portfolio A (large): MV 10000 → 11000 (= +10%)
     * Portfolio B (small): MV 1000  → 900  (= -10%)
     *
     * Per-portfolio indices (chained from a setup day):
     *   A: day 2 index = 110
     *   B: day 2 index = 90
     *   Arithmetic average = (110 + 90) / 2 = 100
     *
     * Aggregate:
     *   Summed MV day 1 = 11000, summed MV day 2 = 11900
     *   rt = 11900/11000 - 1 = 8.18...%
     *   Aggregate index day 2 ≈ 108.18 ≠ 100
     */
    // Build DailyValueFlow series directly (bypasses pipeline for clarity)
    const seriesA: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "10000", effectiveFlow: "10000" }, // setup day
      { date: "2026-01-02", marketValue: "11000", effectiveFlow: "0" },
    ];
    const seriesB: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "1000", effectiveFlow: "1000" }, // setup day
      { date: "2026-01-02", marketValue: "900", effectiveFlow: "0" },
    ];

    const indexA = chainIndex(seriesA);
    const indexB = chainIndex(seriesB);

    // Per-portfolio day-2 indices
    const idxA2 = Number(indexA[1].index); // ≈ 110
    const idxB2 = Number(indexB[1].index); // ≈ 90
    const arithmeticAvg = (idxA2 + idxB2) / 2; // = 100

    // Aggregate path
    const aggregated = aggregateValueFlows([seriesA, seriesB]);
    const aggregateIndex = chainIndex(aggregated);
    const aggIdx2 = Number(aggregateIndex[1].index); // ≈ 108.18

    // Sanity: confirm per-portfolio returns
    expect(idxA2).toBeCloseTo(110, 4);
    expect(idxB2).toBeCloseTo(90, 4);
    expect(arithmeticAvg).toBeCloseTo(100, 4);

    // Aggregate must NOT equal the arithmetic average
    expect(aggIdx2).not.toBeCloseTo(arithmeticAvg, 4);
    // Aggregate is ≈ 108.18 (dollar-weighted toward the large portfolio)
    expect(aggIdx2).toBeCloseTo(108.18, 1);
    // And the aggregate pct
    expect(Number(aggregateIndex[1].pct)).toBeCloseTo(8.18, 1);
  });
});

// ---------------------------------------------------------------------------
// 9. Artifact guard: single-day moves beyond threshold are carried forward
// ---------------------------------------------------------------------------

describe("TWR: artifact guard drops implausible single-day moves", () => {
  it("carries index forward when |rt| > maxSingleDayReturn (default 50%)", () => {
    const series: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "1000", effectiveFlow: "1000" },
      { date: "2026-01-02", marketValue: "1100", effectiveFlow: "0" }, // +10% → index 110
      { date: "2026-01-03", marketValue: "2200", effectiveFlow: "0" }, // +100% artifact → dropped
      { date: "2026-01-04", marketValue: "2310", effectiveFlow: "0" }, // +5% from 2200
    ];

    const index = chainIndex(series);

    expect(Number(index[0].index)).toBeCloseTo(100, 6);
    expect(Number(index[1].index)).toBeCloseTo(110, 6);
    // Artifact day: index carries forward at 110 (not 220)
    expect(Number(index[2].index)).toBeCloseTo(110, 6);
    // Recovery: prevMv = 2200 (the artifact day's mv), +5% applied to carried index
    expect(Number(index[3].index)).toBeCloseTo(115.5, 6);
  });

  it("carries index forward when growth ≤ 0 (≥100% loss)", () => {
    const series: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "1000", effectiveFlow: "1000" },
      { date: "2026-01-02", marketValue: "1100", effectiveFlow: "0" }, // +10%
      { date: "2026-01-03", marketValue: "0", effectiveFlow: "0" }, // -100% gap → dropped
      { date: "2026-01-04", marketValue: "1150", effectiveFlow: "0" },
    ];

    const index = chainIndex(series);

    expect(Number(index[0].index)).toBeCloseTo(100, 6);
    expect(Number(index[1].index)).toBeCloseTo(110, 6);
    // Gap day: index carries forward at 110 (not collapsed to 0)
    expect(Number(index[2].index)).toBeCloseTo(110, 6);
    // Recovery: prevMv = 0 (gap day), carry-forward again
    expect(Number(index[3].index)).toBeCloseTo(110, 6);
  });

  it("respects custom maxSingleDayReturn threshold", () => {
    const series: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "1000", effectiveFlow: "1000" },
      { date: "2026-01-02", marketValue: "1100", effectiveFlow: "0" }, // +10%
      { date: "2026-01-03", marketValue: "1210", effectiveFlow: "0" }, // +10% → allowed at 0.2 threshold
    ];

    // With maxSingleDayReturn = 0.2 (20%), +10% is allowed
    const index = chainIndex(series, 100, 0.2);

    expect(Number(index[0].index)).toBeCloseTo(100, 6);
    expect(Number(index[1].index)).toBeCloseTo(110, 6);
    expect(Number(index[2].index)).toBeCloseTo(121, 6);
  });
});

// ---------------------------------------------------------------------------
// 10. aggregateValueFlows: per-leg sanitization before summing (regression for
//     the /insights "all portfolios" aggregate artifacts).
// ---------------------------------------------------------------------------

describe("aggregateValueFlows: a missing row is carried forward, not zeroed", () => {
  it("does not crash the aggregate when one portfolio has a gap day another portfolio doesn't", () => {
    const seriesA: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "1000", effectiveFlow: "1000" },
      { date: "2026-01-02", marketValue: "1010", effectiveFlow: "0" }, // +1%
      { date: "2026-01-03", marketValue: "1020", effectiveFlow: "0" }, // +~1%
    ];
    // Portfolio B has no row at all for 2026-01-02 (e.g. a missed snapshot run).
    const seriesB: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "500", effectiveFlow: "500" },
      { date: "2026-01-03", marketValue: "520", effectiveFlow: "0" },
    ];

    const aggregated = aggregateValueFlows([seriesA, seriesB]);

    expect(aggregated.map((p) => p.date)).toEqual(["2026-01-01", "2026-01-02", "2026-01-03"]);
    // Day 2: A's real 1010 + B carried forward at its last known 500, zero flow.
    expect(aggregated[1].marketValue).toBe("1510");
    expect(aggregated[1].effectiveFlow).toBe("0");
    // Day 3: both portfolios have real rows again.
    expect(aggregated[2].marketValue).toBe("1540");

    // The gap must not read as a crash-and-recover in the chained index.
    const index = chainIndex(aggregated);
    expect(Number(index[1].pct)).toBeCloseTo(0.6667, 3); // ≈ +1% on A's 2/3 share
    expect(Number(index[2].pct)).toBeGreaterThan(Number(index[1].pct));
  });

  it("a portfolio contributes nothing before its own first point, never a synthetic zero", () => {
    const seriesA: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "1000", effectiveFlow: "1000" },
      { date: "2026-01-02", marketValue: "1010", effectiveFlow: "0" },
    ];
    // Portfolio B doesn't exist until day 2.
    const seriesB: DailyValueFlow[] = [
      { date: "2026-01-02", marketValue: "500", effectiveFlow: "500" },
    ];

    const aggregated = aggregateValueFlows([seriesA, seriesB]);

    expect(aggregated[0].marketValue).toBe("1000"); // B absent, not a "0" row
    expect(aggregated[1].marketValue).toBe("1510"); // B's first point counted once it exists
    expect(aggregated[1].effectiveFlow).toBe("500"); // B's inflow explains its own appearance
  });
});

describe("aggregateValueFlows: an implausible non-zero row is carried forward, not summed", () => {
  it("a stale/missing-price dip in one leg does not corrupt the other legs' real returns", () => {
    const seriesA: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "10000", effectiveFlow: "10000" },
      { date: "2026-01-02", marketValue: "10100", effectiveFlow: "0" }, // +1%
      { date: "2026-01-03", marketValue: "10200", effectiveFlow: "0" }, // +~1%
    ];
    // Leg B: 1000 → 5 (a ~99.5% implausible dip, not zero) → 1010 (recovers).
    const seriesB: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "1000", effectiveFlow: "1000" },
      { date: "2026-01-02", marketValue: "5", effectiveFlow: "0" },
      { date: "2026-01-03", marketValue: "1010", effectiveFlow: "0" },
    ];

    const aggregated = aggregateValueFlows([seriesA, seriesB]);

    // Day 2: B's implausible "5" is dropped; B's last known value (1000) carries forward.
    expect(aggregated[1].marketValue).toBe("11100"); // 10100 + 1000, not 10105
    expect(aggregated[1].effectiveFlow).toBe("0");
    // Day 3: B's 1010 is plausible relative to its carried baseline (1000, +1%) and is accepted.
    expect(aggregated[2].marketValue).toBe("11210"); // 10200 + 1010

    const index = chainIndex(aggregated);
    // No day should have been dropped by chainIndex's own aggregate-level guard —
    // the per-leg sanitization already absorbed the artifact. Day 2's move is just
    // A's own +1% weighted by A's 10000/11000 share of the prior total (≈ +0.91%),
    // not a collapse from B's implausible "5".
    expect(Number(index[1].pct)).toBeCloseTo(0.9091, 3);
    expect(Number(index[2].pct)).toBeGreaterThan(0);
  });

  it("accepts a new baseline after MAX_IMPLAUSIBLE_STREAK_BEFORE_REANCHOR consecutive implausible days, instead of freezing forever", () => {
    // Leg B settles at a genuinely new, distant price level (a real rebase, or a
    // provider correction) that never lands back within range of the pre-gap anchor —
    // without an escape hatch, every subsequent day would be judged against the same
    // stale 1000 anchor and rejected forever, even though B's OWN day-over-day moves
    // after the rebase are perfectly ordinary (2000 → 2020 → 2040, +1%/day).
    const seriesB: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "1000", effectiveFlow: "1000" },
      { date: "2026-01-02", marketValue: "2000", effectiveFlow: "0" }, // implausible (1/3)
      { date: "2026-01-03", marketValue: "2000", effectiveFlow: "0" }, // implausible (2/3)
      { date: "2026-01-04", marketValue: "2000", effectiveFlow: "0" }, // implausible (3/3)
      { date: "2026-01-05", marketValue: "2000", effectiveFlow: "0" }, // streak > 3 → accepted as new baseline
      { date: "2026-01-06", marketValue: "2020", effectiveFlow: "0" }, // +1% vs the NEW baseline → plausible
    ];

    const aggregated = aggregateValueFlows([seriesB]);

    // Days 2–4: still frozen at the old anchor (1000) while the streak builds.
    expect(aggregated[1].marketValue).toBe("1000");
    expect(aggregated[2].marketValue).toBe("1000");
    expect(aggregated[3].marketValue).toBe("1000");
    // Day 5: the 4th consecutive implausible day — the new value is finally accepted.
    expect(aggregated[4].marketValue).toBe("2000");
    // Day 6: judged against the NEW baseline (2000), not the old one — accepted as +1%.
    expect(aggregated[5].marketValue).toBe("2020");
  });

  // Regression guard documenting how the two guard layers compose: the per-leg
  // reanchor path (above) accepts a leg's raw value UNCONDITIONALLY on the 4th
  // consecutive implausible day, with no magnitude check of its own — it exists to
  // stop a leg from freezing forever, not to bound how large the reanchor jump can
  // be. That means a large-enough reanchor can still push the AGGREGATE's own
  // day-over-day move past chainIndex's SINGLE_DAY_MAX_PCT guard, even though
  // aggregateValueFlows let the (very real, per-leg-accepted) value through. This
  // is intentional layering, not a gap: aggregateValueFlows's job is to stop a
  // SINGLE leg's artifact from corrupting every OTHER leg's genuine return on the
  // same day; chainIndex's own guard is what still protects the final index from
  // an extreme aggregate-level move, from whatever source.
  it("lets chainIndex's own guard catch an aggregate-level move produced by a per-leg reanchor", () => {
    const legA: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "10000", effectiveFlow: "10000" },
      { date: "2026-01-02", marketValue: "10000", effectiveFlow: "0" },
      { date: "2026-01-03", marketValue: "10000", effectiveFlow: "0" },
      { date: "2026-01-04", marketValue: "10000", effectiveFlow: "0" },
      { date: "2026-01-05", marketValue: "10000", effectiveFlow: "0" },
    ];
    // Leg B rebases to a value 10x its old anchor — implausible every day until the
    // reanchor fires on the 4th consecutive implausible day (2026-01-05).
    const legB: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "10000", effectiveFlow: "10000" },
      { date: "2026-01-02", marketValue: "100000", effectiveFlow: "0" },
      { date: "2026-01-03", marketValue: "100000", effectiveFlow: "0" },
      { date: "2026-01-04", marketValue: "100000", effectiveFlow: "0" },
      { date: "2026-01-05", marketValue: "100000", effectiveFlow: "0" },
    ];

    const aggregated = aggregateValueFlows([legA, legB]);
    // Day 5: legB's reanchor is accepted as-is by aggregateValueFlows — the
    // aggregate now reflects the full jump (10000 + 100000), not a bounded one.
    expect(aggregated[4].marketValue).toBe("110000");

    const index = chainIndex(aggregated);
    // But chainIndex's own aggregate-level guard rejects that day's implied
    // ~450% move and holds the index at its prior level instead of compounding it.
    expect(index[3].index).toBe(index[4].index);
  });
});

describe("aggregateValueFlows: a large buy into a near-empty leg", () => {
  const dates = Array.from({ length: 7 }, (_, i) => `2026-01-0${i + 1}`);
  const large = dates.map((date) => ({ date, marketValue: "100000", effectiveFlow: "0" }));
  const funded = (marketValues: string[]) =>
    dates.map((date, i) => ({
      date,
      marketValue: marketValues[i]!,
      effectiveFlow: i === 2 ? "5000" : "0",
    }));

  it("accepts the funded day and books its flow instead of a +4.98% aggregate gain", () => {
    const small = funded(["10", "10", "4995", "4995", "4995", "4995", "4995"]);
    const aggregate = aggregateValueFlows([large, small]);

    expect(aggregate[2]).toMatchObject({ marketValue: "104995", effectiveFlow: "5000" });
    // The buy day is judged against opening capital 10 + 5,000: the residual
    // (4,995 − 5,000 − 10) / 5,010 ≈ −0.3% is plausible, so the value and flow are accepted.
    // Aggregate return: (104,995 − 5,000 − 100,010) / 100,010 = −15 / 100,010 ≈ −0.015%,
    // far from the pre-fix +4.98% that booked the 5,000 as a market gain.
    const lastPct = Number(chainIndex(aggregate).at(-1)?.pct);
    expect(lastPct).toBeCloseTo((-15 / 100010) * 100, 8);
  });

  it("defers a still-implausible funded day and books its flow exactly once on re-anchor", () => {
    // B buys 5,000 and closes 60% lower at 2,010: the residual gain
    // (2,010 − 5,000 − 10) / 5,010 ≈ −59.9% is still outside the ±50% guard.
    const small = funded(["10", "10", "2010", "2010", "2010", "2010", "2010"]);
    const aggregate = aggregateValueFlows([large, small]);

    // Days 1–5: B is carried at 10 and the 5,000 buy is not booked yet.
    for (let i = 0; i < 5; i++) {
      expect(aggregate[i]).toMatchObject({ marketValue: "100010", effectiveFlow: "0" });
    }
    // Day 6: 4th consecutive implausible day re-anchors on 2,010, booking the deferred
    // 5,000 once; day 7's flat 2,010 is plausible against the new anchor.
    expect(aggregate[5]).toMatchObject({ marketValue: "102010", effectiveFlow: "5000" });
    expect(aggregate[6]).toMatchObject({ marketValue: "102010", effectiveFlow: "0" });
    expect(aggregate.reduce((sum, row) => sum + Number(row.effectiveFlow), 0)).toBe(5000);
  });

  it("nets the pending flow on the first ordinary day after a carried funded day", () => {
    // B's funded day (2,010, flow 5,000) is implausible and carried. On Jan 4 B is worth
    // 5,009 with no flow: netting the deferred 5,000 gives (5,009 − 5,000) / 10 − 1 =
    // −9%, which is plausible, so both the value and the deferred flow are accepted then.
    const small = funded(["10", "10", "2010", "5009", "5009", "5009", "5009"]);
    const aggregate = aggregateValueFlows([large, small]);

    expect(aggregate[2]).toMatchObject({ marketValue: "100010", effectiveFlow: "0" });
    expect(aggregate[3]).toMatchObject({ marketValue: "105009", effectiveFlow: "5000" });
    expect(aggregate.slice(4).every((row) => row.effectiveFlow === "0")).toBe(true);
  });

  it("settles a deferred buy once when the leg liquidates and later reopens", () => {
    const small = funded(["10", "10", "2010", "0", "10", "10", "10"]);
    small[3]!.effectiveFlow = "-2010";
    small[4]!.effectiveFlow = "10";
    const aggregate = aggregateValueFlows([large, small]);

    expect(aggregate[3]).toMatchObject({ marketValue: "100000", effectiveFlow: "2990" });
    expect(aggregate[4]).toMatchObject({ marketValue: "100010", effectiveFlow: "10" });
  });

  it("books a recovery day against prior value plus the net flow", () => {
    // B's funded day (2,010 / 5,000) is deferred. On Jan 4 it buys 1 more and is worth
    // 5,001: the residual is (5,001 − 1 − 5,000 − 10) / (10 + 5,000 + 1) ≈ −0.2%, so the
    // day is plausible and books both the deferred 5,000 and today's 1.
    const small = funded(["10", "10", "2010", "5001", "5001", "5001", "5001"]);
    small[3]!.effectiveFlow = "1";
    const aggregate = aggregateValueFlows([large, small]);

    expect(aggregate[2]).toMatchObject({ marketValue: "100010", effectiveFlow: "0" });
    expect(aggregate[3]).toMatchObject({ marketValue: "105001", effectiveFlow: "5001" });
  });

  it("does not stack a carried outflow on the inferred termination outflow", () => {
    const legA = dates.map((date) => ({ date, marketValue: "100000", effectiveFlow: "0" }));
    // B records an outflow of 50 and falls to 100 — implausible against 1,000, so both the
    // outflow and the value are carried. On day 3 B's value is exactly zero with no flow.
    const legB = [
      { date: "2026-01-01", marketValue: "1000", effectiveFlow: "0" },
      { date: "2026-01-02", marketValue: "100", effectiveFlow: "-50" },
      { date: "2026-01-03", marketValue: "0", effectiveFlow: "0" },
      { date: "2026-01-04", marketValue: "0", effectiveFlow: "0" },
    ];
    const aggregate = aggregateValueFlows([legA, legB]);

    expect(aggregate[1]).toMatchObject({ marketValue: "101000", effectiveFlow: "0" });
    // Day 3 books the recorded outflow alone (-50), not -50 plus the inferred -1,000.
    expect(aggregate[2]).toMatchObject({ marketValue: "100000", effectiveFlow: "-50" });
    const lastPct = Number(chainIndex(aggregate).at(-1)?.pct);
    expect(lastPct).toBeCloseTo((-950 / 101000) * 100, 8);
    expect(lastPct).toBeLessThan(0);
  });

  it("books a pending flow when a leg's series ends before it accepts another value", () => {
    const shortSeries: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "10", effectiveFlow: "0" },
      { date: "2026-01-02", marketValue: "10", effectiveFlow: "0" },
      { date: "2026-01-03", marketValue: "2010", effectiveFlow: "5000" },
    ];
    const aggregate = aggregateValueFlows([shortSeries]);

    // The last raw value is accepted together with the pending flow; booking 5,000 against
    // the carried 10 would read as a −50,000% day instead of the leg's real −59.9% move.
    expect(aggregate[2]).toMatchObject({ marketValue: "2010", effectiveFlow: "5000" });
    expect(aggregate.reduce((sum, row) => sum + Number(row.effectiveFlow), 0)).toBe(5000);
  });

  it("accepts a positive pending flow at series end with the leg's last value", () => {
    const legA: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "100000", effectiveFlow: "0" },
      { date: "2026-01-02", marketValue: "100000", effectiveFlow: "0" },
      { date: "2026-01-03", marketValue: "100000", effectiveFlow: "0" },
    ];
    const legB: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "10", effectiveFlow: "0" },
      { date: "2026-01-02", marketValue: "10", effectiveFlow: "0" },
      { date: "2026-01-03", marketValue: "2010", effectiveFlow: "5000" },
    ];
    const aggregate = aggregateValueFlows([legA, legB]);

    expect(aggregate[2]).toMatchObject({ marketValue: "102010", effectiveFlow: "5000" });
    // (102,010 − 5,000) / 100,010 − 1 = −3,000 / 100,010 ≈ −2.9997%, not a fake gain.
    const lastPct = Number(chainIndex(aggregate).at(-1)?.pct);
    expect(lastPct).toBeCloseTo((-3000 / 100010) * 100, 8);
  });

  it("carries the accepted series-end value to later dates where the leg has no row", () => {
    const legA: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "100000", effectiveFlow: "0" },
      { date: "2026-01-02", marketValue: "100000", effectiveFlow: "0" },
      { date: "2026-01-03", marketValue: "100000", effectiveFlow: "0" },
      { date: "2026-01-04", marketValue: "100000", effectiveFlow: "0" },
    ];
    const legB: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "10", effectiveFlow: "0" },
      { date: "2026-01-02", marketValue: "10", effectiveFlow: "0" },
      { date: "2026-01-03", marketValue: "2010", effectiveFlow: "5000" },
    ];
    const aggregate = aggregateValueFlows([legA, legB]);

    expect(aggregate[2]).toMatchObject({ marketValue: "102010", effectiveFlow: "5000" });
    // Jan 4 has no row for B: carry the accepted 2,010, not the stale 10, so the
    // aggregate value stays flat instead of booking a spurious loss.
    expect(aggregate[3]).toMatchObject({ marketValue: "102010", effectiveFlow: "0" });
    const index = chainIndex(aggregate);
    expect(Number(index[3]!.pct)).toBeCloseTo(Number(index[2]!.pct), 8);
  });

  it("accepts a negative pending flow at series end with the leg's last value", () => {
    const legA: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "100000", effectiveFlow: "0" },
      { date: "2026-01-02", marketValue: "100000", effectiveFlow: "0" },
    ];
    const legB: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "1000", effectiveFlow: "0" },
      { date: "2026-01-02", marketValue: "100", effectiveFlow: "-50" },
    ];
    const aggregate = aggregateValueFlows([legA, legB]);

    expect(aggregate[1]).toMatchObject({ marketValue: "100100", effectiveFlow: "-50" });
    // (100,100 − (−50)) / 101,000 − 1 = −850 / 101,000 ≈ −0.8416%, not the pre-fix +0.05%.
    const lastPct = Number(chainIndex(aggregate).at(-1)?.pct);
    expect(lastPct).toBeCloseTo((-850 / 101000) * 100, 8);
  });
});

describe("aggregateValueFlows: a leg going to exact zero is booked as an outflow, not a −100% return", () => {
  it("does not read a portfolio's transactions being removed as an aggregate crash", () => {
    const seriesA: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "30000", effectiveFlow: "30000" },
      { date: "2026-01-02", marketValue: "30300", effectiveFlow: "0" }, // +1%
      { date: "2026-01-03", marketValue: "30603", effectiveFlow: "0" }, // +1%
    ];
    // Leg B ("Leona"): real history, then its transactions are removed — the snapshot
    // writer records a genuine marketValue: 0, effectiveFlow: 0 from that day on.
    const seriesB: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "18000", effectiveFlow: "18000" },
      { date: "2026-01-02", marketValue: "18582", effectiveFlow: "0" },
      { date: "2026-01-03", marketValue: "0", effectiveFlow: "0" },
    ];

    const aggregated = aggregateValueFlows([seriesA, seriesB]);

    // Day 3: B contributes 0 market value but books its prior 18582 as an outflow —
    // not a return — so the aggregate flow goes negative rather than mv silently dropping.
    expect(aggregated[2].marketValue).toBe("30603"); // A only; B's 0 does not subtract anything extra
    expect(aggregated[2].effectiveFlow).toBe("-18582");

    const index = chainIndex(aggregated);
    // Day 3 pct must reflect only A's real +1% move on its own share of the prior
    // total, not a −36%-style collapse from B vanishing.
    expect(Number(index[2].pct)).toBeGreaterThan(Number(index[1].pct));
    expect(Number(index[2].pct) - Number(index[1].pct)).toBeLessThan(2);
  });

  it("accepts a leg reappearing from zero unconditionally, mirroring chainIndex's own reset handling", () => {
    const seriesB: DailyValueFlow[] = [
      { date: "2026-01-01", marketValue: "18582", effectiveFlow: "18582" },
      { date: "2026-01-02", marketValue: "0", effectiveFlow: "0" }, // termination
      { date: "2026-01-03", marketValue: "5000", effectiveFlow: "5000" }, // new transactions
    ];

    const aggregated = aggregateValueFlows([seriesB]);

    expect(aggregated[1].marketValue).toBe("0");
    expect(aggregated[1].effectiveFlow).toBe("-18582");
    // The reappearance is not sanity-checked against the zero baseline (would be a
    // divide-by-zero) — it's accepted as-is, fully explained by its own inflow.
    expect(aggregated[2].marketValue).toBe("5000");
    expect(aggregated[2].effectiveFlow).toBe("5000");
  });
});

// ---------------------------------------------------------------------------
// 9. buildDailyValueFlows: never-priced holdings valued at cost (issue #744)
// ---------------------------------------------------------------------------

describe("buildDailyValueFlows: never-priced holding valued at cost (issue #744)", () => {
  const PRICED = "inst-baseline-priced";
  const UNPRICED = "inst-never-priced";
  const DATES = ["2026-01-01", "2026-01-02", "2026-01-03"];

  // A stable baseline holding bought before the test window, so it contributes a flat
  // 10,000 MV and zero flow across all three test dates — isolating UNPRICED's own
  // contribution to the index.
  const baseline = tx({
    instrumentId: PRICED,
    type: "buy",
    quantity: "10",
    price: "1000",
    executedAt: new Date("2025-12-01"),
  });

  it("contributes cost basis to marketValue instead of being excluded, keeping the index flat when no real gain has occurred", () => {
    const unpriced = tx({
      instrumentId: UNPRICED,
      type: "buy",
      quantity: "10",
      price: "100",
      executedAt: new Date("2026-01-01"),
    });

    const flows = buildDailyValueFlows({
      transactions: [baseline, unpriced],
      corporateActions: [],
      dates: DATES,
      priceAt: (id, date) => {
        if (id === PRICED) return { close: "1000", currency: "IDR" };
        if (id === UNPRICED && date === "2026-01-03") return { close: "100", currency: "IDR" };
        return null; // UNPRICED has no price on 01-01/01-02
      },
      // UNPRICED has never had a price before 01-03 (its first raw candle).
      hasEverPriced: (id, date) => id === PRICED || date >= "2026-01-03",
      fxAt: noFx,
      baseCurrency: "IDR",
      kindOf: () => "realSeries",
    });

    // Every day: 10,000 (PRICED) + 1,000 (UNPRICED, at cost basis on 01-01/01-02, then
    // at its revealed price — which happens to equal cost, so no real gain occurred).
    expect(flows.map((f) => f.marketValue)).toEqual(["11000", "11000", "11000"]);

    const index = chainIndex(flows);
    // No artificial jump when the price is revealed on 01-03 — the reveal price equals
    // cost, so nothing economic happened; the index must stay flat throughout.
    for (const pt of index) expect(Number(pt.index)).toBeCloseTo(100, 6);
  });

  it("without hasEverPriced (pre-#744 behavior), the same reveal manufactures a fake return", () => {
    const unpriced = tx({
      instrumentId: UNPRICED,
      type: "buy",
      quantity: "10",
      price: "100",
      executedAt: new Date("2026-01-01"),
    });

    const flows = buildDailyValueFlows({
      transactions: [baseline, unpriced],
      corporateActions: [],
      dates: DATES,
      priceAt: (id, date) => {
        if (id === PRICED) return { close: "1000", currency: "IDR" };
        if (id === UNPRICED && date === "2026-01-03") return { close: "100", currency: "IDR" };
        return null;
      },
      // hasEverPriced omitted — UNPRICED is simply excluded until priced, exactly
      // like every consumer behaved before #744.
      fxAt: noFx,
      baseCurrency: "IDR",
      kindOf: () => "realSeries",
    });

    expect(flows.map((f) => f.marketValue)).toEqual(["10000", "10000", "11000"]);

    const index = chainIndex(flows);
    // The 01-03 reveal reads as a genuine +10% single-day return on the WHOLE
    // portfolio, even though the only thing that happened is a feed starting to
    // cover an instrument that was there — and priced at cost — all along.
    expect(Number(index[2].index)).toBeCloseTo(110, 6);
  });

  it("an in-series gap (previously priced, temporarily missing) stays excluded — not cost — so a real instrument doesn't bounce", () => {
    const gapped = tx({
      instrumentId: UNPRICED,
      type: "buy",
      quantity: "10",
      price: "100",
      executedAt: new Date("2026-01-01"),
    });

    const flows = buildDailyValueFlows({
      transactions: [baseline, gapped],
      corporateActions: [],
      dates: DATES,
      priceAt: (id, date) => {
        if (id === PRICED) return { close: "1000", currency: "IDR" };
        // UNPRICED priced on 01-01, gap on 01-02, priced again on 01-03.
        if (id === UNPRICED && date !== "2026-01-02") return { close: "100", currency: "IDR" };
        return null;
      },
      // Priced at least once at/before every date in range — a gap, not "never priced".
      hasEverPriced: (id) => id === PRICED || id === UNPRICED,
      fxAt: noFx,
      baseCurrency: "IDR",
      kindOf: () => "realSeries",
    });

    // 01-02: UNPRICED excluded (not valued at cost) — unchanged from pre-#744 behavior,
    // since it HAS been priced before; only "never priced at all" gets the cost fallback.
    expect(flows.map((f) => f.marketValue)).toEqual(["11000", "10000", "11000"]);
  });
});

// ---------------------------------------------------------------------------
// Depot transfers are return-neutral in the securities-sleeve TWR (audit B1)
// ---------------------------------------------------------------------------

describe("TWR: depot transfers are flows, not returns (audit B1)", () => {
  const INST = "inst-xfer";
  const dates = ["2026-01-01", "2026-01-02", "2026-01-03"];
  const flat = { [INST]: { "2026-01-01": "100", "2026-01-02": "100", "2026-01-03": "100" } };
  const buy = tx({
    instrumentId: INST,
    type: "buy",
    quantity: "10",
    price: "100",
    executedAt: new Date("2026-01-01"),
  });

  it("transfer_in on day 2 at flat prices leaves the index unchanged", () => {
    const { flows, index } = pipeline({
      transactions: [
        buy,
        // Carried cost (60) deliberately differs from the market price (100): the flow
        // must be the market value added, not the cost basis.
        tx({
          instrumentId: INST,
          type: "transfer_in",
          quantity: "10",
          price: "60",
          executedAt: new Date("2026-01-02"),
        }),
      ],
      priceMap: flat,
      dates,
    });
    expect(flows[1].marketValue).toBe("2000");
    expect(flows[1].effectiveFlow).toBe("1000");
    for (const p of index) expect(Number(p.pct)).toBeCloseTo(0, 9);
  });

  it("transfer_out on day 2 at flat prices leaves the index unchanged (row price 0)", () => {
    const { flows, index } = pipeline({
      transactions: [
        buy,
        tx({
          instrumentId: INST,
          type: "transfer_out",
          quantity: "4",
          price: "0",
          executedAt: new Date("2026-01-02"),
        }),
      ],
      priceMap: flat,
      dates,
    });
    expect(flows[1].marketValue).toBe("600");
    expect(flows[1].effectiveFlow).toBe("-400");
    for (const p of index) expect(Number(p.pct)).toBeCloseTo(0, 9);
  });

  it("a legacy bonus+kind:'transfer_in' row is treated as a transfer; a plain bonus stays return", () => {
    const legacy = pipeline({
      transactions: [
        buy,
        tx({
          instrumentId: INST,
          type: "bonus",
          kind: "transfer_in",
          quantity: "10",
          price: "60",
          executedAt: new Date("2026-01-02"),
        }),
      ],
      priceMap: flat,
      dates,
    });
    expect(legacy.flows[1].effectiveFlow).toBe("1000");
    expect(Number(legacy.index[2].pct)).toBeCloseTo(0, 9);

    // A free-share bonus of 1 share (10% more value at flat prices) is genuine return.
    const plain = pipeline({
      transactions: [
        buy,
        tx({
          instrumentId: INST,
          type: "bonus",
          quantity: "1",
          price: "0",
          executedAt: new Date("2026-01-02"),
        }),
      ],
      priceMap: flat,
      dates,
    });
    expect(plain.flows[1].effectiveFlow).toBe("0");
    expect(Number(plain.index[1].pct)).toBeCloseTo(10, 6);
  });

  it("an unpriced, never-priced instrument transferred in falls back to carried cost", () => {
    const OTHER = "inst-unpriced";
    const flows = buildDailyValueFlows({
      transactions: [
        buy,
        tx({
          instrumentId: OTHER,
          type: "transfer_in",
          quantity: "5",
          price: "40",
          fees: "2",
          executedAt: new Date("2026-01-02"),
        }),
      ],
      corporateActions: [],
      dates,
      priceAt: (id, date) => (id === INST ? { close: flat[INST][date], currency: "IDR" } : null),
      hasEverPriced: () => false,
      fxAt: noFx,
      baseCurrency: "IDR",
      kindOf: () => "realSeries",
    });
    // MV gains the at-cost value 5×40+2 = 202; the flow offsets exactly that.
    expect(flows[1].marketValue).toBe("1202");
    expect(flows[1].effectiveFlow).toBe("202");
    const index = chainIndex(flows);
    for (const p of index) expect(Number(p.pct)).toBeCloseTo(0, 9);
  });

  it("stays return-neutral when a split happens after the transfer", () => {
    const cas: CorporateAction[] = [
      { instrumentId: INST, type: "split", ratio: "2", exDate: new Date("2026-01-03") },
    ];
    // Prices back-adjusted for the later split (caller convention): 100 raw → 50.
    const adjusted = { [INST]: { "2026-01-01": "50", "2026-01-02": "50", "2026-01-03": "50" } };
    const { index } = pipeline({
      transactions: [
        buy,
        tx({
          instrumentId: INST,
          type: "transfer_in",
          // Small enough (+20%) that the >50% artifact guard can't mask a wrong flow.
          quantity: "2",
          price: "100",
          executedAt: new Date("2026-01-02"),
        }),
      ],
      priceMap: adjusted,
      dates,
      cas,
    });
    for (const p of index) expect(Number(p.pct)).toBeCloseTo(0, 9);
  });

  it("transfers in another currency are FX-converted at the day's rate", () => {
    const flows = buildDailyValueFlows({
      transactions: [
        tx({
          instrumentId: INST,
          type: "transfer_in",
          quantity: "10",
          price: "5",
          currency: "EUR",
          executedAt: new Date("2026-01-02"),
        }),
      ],
      corporateActions: [],
      dates: ["2026-01-02"],
      priceAt: () => ({ close: "6", currency: "EUR" }),
      fxAt: () => (from, to) => (from === to ? "1" : "17000"),
      baseCurrency: "IDR",
      kindOf: () => "realSeries",
    });
    expect(flows[0].marketValue).toBe("1020000");
    expect(flows[0].effectiveFlow).toBe("1020000");
  });
});

// ---------------------------------------------------------------------------
// onHoldings: callers reuse the per-day holdings instead of replaying (audit D6)
// ---------------------------------------------------------------------------

describe("buildDailyValueFlows onHoldings", () => {
  it("emits each date's end-of-day holdings, identical to computeHoldings(asOf)", () => {
    const txns = [
      tx({ instrumentId: "A", quantity: "10", price: "5", executedAt: new Date("2026-01-01") }),
      tx({
        instrumentId: "A",
        type: "sell",
        quantity: "4",
        price: "6",
        executedAt: new Date("2026-01-03"),
      }),
    ];
    const dates = ["2026-01-01", "2026-01-02", "2026-01-03"];
    const seen = new Map<string, string>();
    buildDailyValueFlows({
      transactions: txns,
      corporateActions: [],
      dates,
      priceAt: () => ({ close: "5", currency: "IDR" }),
      fxAt: noFx,
      baseCurrency: "IDR",
      kindOf: () => "realSeries",
      onHoldings: (date, holdings) => seen.set(date, holdings[0]?.quantity ?? "none"),
    });
    expect([...seen]).toEqual([
      ["2026-01-01", "10"],
      ["2026-01-02", "10"],
      ["2026-01-03", "6"],
    ]);
  });

  it("emits holdings deep-equal to computeHoldings(asOf) for every date, with splits and transfers", () => {
    const txns = [
      tx({
        instrumentId: "A",
        quantity: "10",
        price: "5",
        executedAt: new Date("2026-01-01T09:00:00Z"),
      }),
      tx({
        instrumentId: "B",
        quantity: "3",
        price: "9",
        executedAt: new Date("2026-01-02T09:00:00Z"),
      }),
      tx({
        instrumentId: "A",
        type: "transfer_in",
        quantity: "5",
        price: "6",
        executedAt: new Date("2026-01-03T09:00:00Z"),
      }),
      tx({
        instrumentId: "B",
        type: "sell",
        quantity: "1",
        price: "10",
        executedAt: new Date("2026-01-04T09:00:00Z"),
      }),
    ];
    const cas: CorporateAction[] = [
      { instrumentId: "A", type: "split", ratio: "2", exDate: new Date("2026-01-03T00:00:00Z") },
      { instrumentId: "C", type: "split", ratio: "3", exDate: new Date("2026-01-02T00:00:00Z") },
    ];
    const dates = ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05"];
    const seen = new Map<string, unknown>();
    buildDailyValueFlows({
      transactions: txns,
      corporateActions: cas,
      dates,
      priceAt: () => ({ close: "5", currency: "IDR" }),
      fxAt: noFx,
      baseCurrency: "IDR",
      kindOf: () => "realSeries",
      onHoldings: (date, holdings) => seen.set(date, holdings),
    });
    for (const date of dates) {
      expect(seen.get(date)).toEqual(computeHoldings(txns, cas, new Date(`${date}T23:59:59.999Z`)));
    }
  });
});

// ---------------------------------------------------------------------------
// twrFields — a missing percentage is not 0 % (audit R4-E5)
// ---------------------------------------------------------------------------

describe("twrFields", () => {
  const point = { date: "2026-01-02", index: "101.5", pct: "1.5" };

  it("returns the index and the percentage of a date that has one", () => {
    const indexById = new Map([[point.date, point]]);
    expect(twrFields(indexById, point.date)).toEqual({ index: "101.5", pct: "1.5" });
  });

  it("leaves both fields off for a date that has no index point", () => {
    // The point that matters: no "0" percentage and no "100" index. A fabricated 0 % is
    // drawn as a −100 % cliff on a base-100 rebased chart (audit R4-E5).
    const indexById = new Map([[point.date, point]]);
    expect(twrFields(indexById, "2026-01-03")).toEqual({});
    expect(twrFields(indexById, "2026-01-03")).not.toHaveProperty("pct");
    expect(twrFields(indexById, "2026-01-03")).not.toHaveProperty("index");
  });

  it("returns nothing at all for an empty index map", () => {
    expect(twrFields(new Map(), "2026-01-02")).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// 10. V-pair rule: a single-day artifact and its rebound cancel (#1263)
// ---------------------------------------------------------------------------

describe("TWR: V-shaped single-day artifact pair is neutral", () => {
  const row = (date: string, marketValue: string, effectiveFlow = "0"): DailyValueFlow => ({
    date,
    marketValue,
    effectiveFlow,
  });

  it("chainIndex: −35% then +53.8% stays flat", () => {
    // 1000 → 650 (g = 0.65, under the 50% cap: accepted today) → 1000 (g ≈ 1.5385, over the
    // cap: dropped today). g1 × g2 = 1.0 → the pair is neutral.
    const index = chainIndex([
      row("2026-01-01", "1000", "1000"),
      row("2026-01-02", "650"),
      row("2026-01-03", "1000"),
      row("2026-01-04", "1010"), // +1% afterwards still chains normally
    ]);
    expect(index.map((p) => Number(p.index))).toEqual([100, 100, 100, expect.closeTo(101, 6)]);
  });

  it("chainIndex: a small flow on the artifact day does not break the cancellation", () => {
    // Day 2: 5 deposited, value 650 (artifact). g1 = (650−5)/1000 = 0.645;
    // g2 = 1005/650 ≈ 1.5462 (over cap). Product ≈ 0.9973 → within 1%.
    const index = chainIndex([
      row("2026-01-01", "1000", "1000"),
      row("2026-01-02", "650", "5"),
      row("2026-01-03", "1005"),
    ]);
    expect(Number(index[2]!.index)).toBeCloseTo(100, 6);
  });

  it("chainIndex: a large flow that stops the growths cancelling is not paired", () => {
    // Day 2: 100 deposited, artifact value 715: g1 = 0.615; g2 = 1100/715 ≈ 1.538;
    // product ≈ 0.946 → outside tolerance → today's behaviour (step stays, rebound dropped).
    const index = chainIndex([
      row("2026-01-01", "1000", "1000"),
      row("2026-01-02", "715", "100"),
      row("2026-01-03", "1100"),
    ]);
    expect(Number(index[1]!.index)).toBeCloseTo(61.5, 6);
    expect(Number(index[2]!.index)).toBeCloseTo(61.5, 6);
  });

  it("chainIndex: a genuine −40% day stays, and a +60% many days later is not paired with it", () => {
    const index = chainIndex([
      row("2026-01-01", "1000", "1000"),
      row("2026-01-02", "600"), // −40%: accepted
      row("2026-01-03", "600"),
      row("2026-01-04", "600"),
      row("2026-01-05", "960"), // +60%: over the cap, dropped as before
    ]);
    expect(Number(index[1]!.index)).toBeCloseTo(60, 6);
    expect(Number(index[4]!.index)).toBeCloseTo(60, 6);
  });

  it("chainIndex: a lone genuine +60% day is dropped as today", () => {
    const index = chainIndex([
      row("2026-01-01", "1000", "1000"),
      row("2026-01-02", "1600"),
      row("2026-01-03", "1616"),
    ]);
    expect(Number(index[1]!.index)).toBeCloseTo(100, 6);
    expect(Number(index[2]!.index)).toBeCloseTo(101, 6);
  });

  it("chainIndex: a rebound that does not cancel (−35% then +80%) is not paired", () => {
    const index = chainIndex([
      row("2026-01-01", "1000", "1000"),
      row("2026-01-02", "650"),
      row("2026-01-03", "1170"), // +80%: over the cap, product 1.44
    ]);
    expect(Number(index[2]!.index)).toBeCloseTo(65, 6);
  });

  it("chainIndex: a transfer-neutral day next to a pair does not fake or break it", () => {
    // Day 2 is a transfer-in at market value (flow = value added, return-neutral);
    // days 3/4 are the V. The transfer day itself is g = 1 and never pairs.
    const index = chainIndex([
      row("2026-01-01", "1000", "1000"),
      row("2026-01-02", "1500", "500"),
      row("2026-01-03", "975"), // −35%
      row("2026-01-04", "1500"), // +53.8%
    ]);
    expect(index.map((p) => Number(p.index))).toEqual([100, 100, 100, 100]);
  });

  it("aggregateValueFlows: a leg's V-pair is neutral in the aggregate", () => {
    const a = [
      row("2026-01-01", "1000", "1000"),
      row("2026-01-02", "650"),
      row("2026-01-03", "1000"),
    ];
    const b = [
      row("2026-01-01", "1000", "1000"),
      row("2026-01-02", "1000"),
      row("2026-01-03", "1000"),
    ];
    const agg = aggregateValueFlows([a, b]);
    expect(agg.map((p) => Number(p.marketValue))).toEqual([2000, 2000, 2000]);
    const index = chainIndex(agg);
    expect(Number(index[2]!.index)).toBeCloseTo(100, 6);
  });

  it("aggregateValueFlows: a lone large leg move keeps today's behaviour", () => {
    const a = [
      row("2026-01-01", "1000", "1000"),
      row("2026-01-02", "600"),
      row("2026-01-03", "600"),
    ];
    const agg = aggregateValueFlows([a]);
    expect(agg.map((p) => Number(p.marketValue))).toEqual([1000, 600, 600]);
  });
});
