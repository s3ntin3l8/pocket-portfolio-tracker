/**
 * Where each Insights box sits on the bento grid (the agreed `r4-insights` sketch):
 *
 * - Phone (below 760px): one column in reading order (DOM order): return, per-year returns, best
 *   and worst, drawdown and risk, streaks, benchmark, rebalancing, concentration, composition.
 * - Tablet (`tab:`, 760px): two columns. The per-year table, best and worst and composition
 *   span both; the rest take one column each and pack densely so no hole is left beside a
 *   single box.
 * - Desktop (page column 72rem and wider, the same container step as Holdings): 14 columns in
 *   four rows. Each row's boxes share its 14 columns by weight (return 4 + per-year 10; best and
 *   worst 5 + risk 5 + streaks 4; benchmark 4 + rebalancing 5 + concentration 5; composition
 *   14). A box that is not shown (no insights payload, no allocation) gives its columns to the
 *   rest of its row, so a row never ends in a hole.
 *
 * Every class is a literal string so Tailwind sees it.
 */

export type InsightsBoxKey =
  | "hero"
  | "yearly"
  | "bestWorst"
  | "risk"
  | "streaks"
  | "benchmark"
  | "rebalancing"
  | "concentration"
  | "composition";

/** The grid; the page wraps it in `BENTO_CONTAINER` so the desktop step follows the column. */
export const INSIGHTS_GRID =
  "grid grid-cols-1 gap-3 tab:grid-cols-2 tab:grid-flow-row-dense @min-[72rem]:grid-cols-14";

const ROWS: readonly (readonly [InsightsBoxKey, number])[][] = [
  [
    ["hero", 4],
    ["yearly", 10],
  ],
  [
    ["bestWorst", 5],
    ["risk", 5],
    ["streaks", 4],
  ],
  [
    ["benchmark", 4],
    ["rebalancing", 5],
    ["concentration", 5],
  ],
  [["composition", 14]],
];

const TABLET_WIDE: ReadonlySet<InsightsBoxKey> = new Set(["yearly", "bestWorst", "composition"]);

/** `@min-[72rem]:col-span-N` for N = 1…14, as literals. */
const DESK_SPAN = [
  "",
  "@min-[72rem]:col-span-1",
  "@min-[72rem]:col-span-2",
  "@min-[72rem]:col-span-3",
  "@min-[72rem]:col-span-4",
  "@min-[72rem]:col-span-5",
  "@min-[72rem]:col-span-6",
  "@min-[72rem]:col-span-7",
  "@min-[72rem]:col-span-8",
  "@min-[72rem]:col-span-9",
  "@min-[72rem]:col-span-10",
  "@min-[72rem]:col-span-11",
  "@min-[72rem]:col-span-12",
  "@min-[72rem]:col-span-13",
  "@min-[72rem]:col-span-14",
] as const;

/** Spread 14 columns over the given weights, largest remainders first; every entry gets ≥ 1. */
export function shareColumns(weights: readonly number[], columns = 14): number[] {
  if (weights.length === 0) return [];
  const total = weights.reduce((a, w) => a + w, 0);
  const exact = weights.map((w) => (w / total) * columns);
  const spans = exact.map((x) => Math.max(1, Math.floor(x)));
  let left = columns - spans.reduce((a, s) => a + s, 0);
  const order = exact
    .map((x, i) => ({ i, r: x - Math.floor(x) }))
    .sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) spans[order[k]!.i]! += 1;
  return spans;
}

/**
 * The placement class of every shown box. `shown` lists the boxes the page renders; a box not
 * in it gets no entry.
 */
export function insightsPlacement(
  shown: ReadonlySet<InsightsBoxKey>,
): Partial<Record<InsightsBoxKey, string>> {
  const out: Partial<Record<InsightsBoxKey, string>> = {};
  for (const row of ROWS) {
    const present = row.filter(([key]) => shown.has(key));
    const spans = shareColumns(present.map(([, w]) => w));
    present.forEach(([key], i) => {
      const tab = TABLET_WIDE.has(key) ? "tab:col-span-2" : "tab:col-span-1";
      out[key] = `min-w-0 ${tab} ${DESK_SPAN[spans[i]!]}`;
    });
  }
  return out;
}
