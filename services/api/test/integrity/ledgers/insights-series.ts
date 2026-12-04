import type { Ledger } from "../ledger.js";

// The three display series on `/insights` (#1358): the monthly returns, the underwater curve and
// the benchmark box's cumulative legs. One EUR depot, cash outside, values supplied as stored
// snapshots; no flow after the first day, so the chained index is 100 × V / 800. Every daily
// growth is a terminating decimal (1.25, 1.1, 0.8, 1.125, 1.2, 0.9, 1.1), so the index is exact.
//
//   date   V        growth             index    running high   drawdown (index / high − 1)
//   01-30   800     first point        100      100            0
//   01-31  1000     1000/800 = 1.25    125      125            0          ← Jan month end
//   02-10  1100     1.1                137.5    137.5          0
//   02-17   880     0.8                110      137.5          0.8 − 1 = −0.2   ← trough, mid-month
//   02-28   990     1.125              123.75   137.5          0.9 − 1 = −0.1   ← Feb month end
//   03-16  1188     1.2                148.5    148.5          0
//   03-31  1069.2   0.9                133.65   148.5          0.9 − 1 = −0.1   ← Mar month end
//   04-15  1176.12  1.1                147.015  148.5          0.99 − 1 = −0.01 ← last day
//
// Max drawdown −0.2 (peak 02-10, trough 02-17); current drawdown −0.01. The underwater series
// keeps the month ends plus the mid-month trough: 01-31 0, 02-17 −0.2, 02-28 −0.1, 03-31 −0.1,
// 04-15 −0.01, so its minimum is the max drawdown and its last point the current drawdown.
//
// Monthly returns from the month-end index (January, the first month, has no previous end):
//   Feb 123.75 / 125    − 1 = 0.99 − 1 = −0.01
//   Mar 133.65 / 123.75 − 1 = 1.08 − 1 =  0.08
//   Apr 147.015 / 133.65 − 1 = 1.1 − 1 =  0.1
// These are computed in floating point (as bestMonth/worstMonth always were), so they are exact
// only to ~1e-16: compare with a tolerance.
//
// Benchmark (EUR, the display currency, so no FX): closes 200 on 01-31 and 02-10, 190 on 02-17
// and 02-28, 209 from 03-16. No close on 01-30, so the common window starts 01-31 (`since`), one
// day after the portfolio index's base (01-27 is only there so the gap is carried, not fetched).
//   portfolio leg  (1 + 47.015/100) / (1 + 25/100) − 1 = 1.47015 / 1.25 − 1 = 0.17612
//   benchmark leg  chained 200 → 190 (0.95) → 209 (1.1): 0.95 × 1.1 − 1 = 1.045 − 1 = 0.045
//   active return  0.17612 − 0.045 = 0.13112
export const insightsSeries: Ledger = {
  name: "insights-series",
  asOf: "2026-04-15T12:00:00.000Z",
  displayCurrency: "EUR",
  portfolios: {
    depot: { name: "Depot", baseCurrency: "EUR", cashCounted: false },
  },
  instruments: {},
  snapshots: [
    ["2026-01-30", "800"],
    ["2026-01-31", "1000"],
    ["2026-02-10", "1100"],
    ["2026-02-17", "880"],
    ["2026-02-28", "990"],
    ["2026-03-16", "1188"],
    ["2026-03-31", "1069.2"],
    ["2026-04-15", "1176.12"],
  ].map(([date, v], i) => ({
    portfolio: "depot",
    date: date!,
    netWorth: v!,
    marketValue: v!,
    ...(i === 0 ? { effectiveFlow: v! } : {}),
  })),
  benchmark: {
    symbol: "INSIGHTS-BM",
    currency: "EUR",
    closes: [
      ["2026-01-27", "200"],
      ["2026-01-31", "200"],
      ["2026-02-10", "200"],
      ["2026-02-17", "190"],
      ["2026-02-28", "190"],
      ["2026-03-16", "209"],
      ["2026-03-31", "209"],
      ["2026-04-15", "209"],
    ].map(([date, close]) => ({ date: date!, close: close! })),
  },
  transactions: [],
};

export const insightsSeriesExpected = {
  drawdown: {
    maxDrawdownPct: "-0.2",
    peakDate: "2026-02-10",
    troughDate: "2026-02-17",
    currentDrawdownPct: "-0.01",
    underwater: [
      { date: "2026-01-31", pct: "0" },
      { date: "2026-02-17", pct: "-0.2" },
      { date: "2026-02-28", pct: "-0.1" },
      { date: "2026-03-31", pct: "-0.1" },
      { date: "2026-04-15", pct: "-0.01" },
    ],
  },
  months: [
    { month: "2026-02", returnPct: "-0.01" },
    { month: "2026-03", returnPct: "0.08" },
    { month: "2026-04", returnPct: "0.1" },
  ],
  benchmark: {
    since: "2026-01-31",
    portfolioReturn: "0.17612",
    benchmarkReturn: "0.045",
    activeReturn: "0.13112",
  },
};
