import { forecastSeries } from "@portfolio/core";

/**
 * The Savings report's projection (STRUCTURE-reports round 8): a what-if drawn in the lead chart
 * right of a "Today" divider. Nothing here is saved; the compounding is `forecastSeries` from
 * `@portfolio/core` (the same derivation the old forecast box used), never a second formula.
 */

/** Pessimistic / optimistic scenarios sit this many percentage points below / above the
 *  expected return. */
export const PROJECTION_SPREAD = 3;
export const RETURN_MIN = 0;
export const RETURN_MAX = 15;
export const YEARS_MIN = 1;
export const YEARS_MAX = 50;
/** History keeps at least this share of the chart width when the projection is on. */
export const MIN_HISTORY_SHARE = 0.4;
/** Room above the highest line the scale follows. */
export const Y_HEADROOM = 1.06;
const DAYS_PER_MONTH = 365.25 / 12;

export interface ProjectionView {
  /** The switch (`?projection=1`). */
  on: boolean;
  /** The horizon (`?years=`), only meaningful while on; null when absent or invalid. */
  years: number | null;
}

/** Read `?projection=1&years=N`. An invalid or out-of-range `years` is ignored (null). */
export function parseProjectionView(params: { get(key: string): string | null }): ProjectionView {
  const on = params.get("projection") === "1";
  const raw = params.get("years");
  const n = raw != null && /^\d+$/.test(raw) ? Number(raw) : NaN;
  const years = Number.isInteger(n) && n >= YEARS_MIN && n <= YEARS_MAX ? n : null;
  return { on, years };
}

/** The URL for a projection view: `projection` and `years` are set while on, both removed
 *  when off. Other params (scope, overlays) stay. */
export function projectionHref(href: string, on: boolean, years: number): string {
  const url = new URL(href);
  if (on) {
    url.searchParams.set("projection", "1");
    url.searchParams.set("years", String(years));
  } else {
    url.searchParams.delete("projection");
    url.searchParams.delete("years");
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Clamp a number into a range; NaN becomes the minimum. */
export function clampNumber(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export type ScenarioKey = "pessimistic" | "expected" | "optimistic";

/** The three scenario rates in percent: expected ± `PROJECTION_SPREAD` points, never below 0. */
export function scenarioRates(ratePct: number): Record<ScenarioKey, number> {
  return {
    pessimistic: Math.max(RETURN_MIN, ratePct - PROJECTION_SPREAD),
    expected: ratePct,
    optimistic: ratePct + PROJECTION_SPREAD,
  };
}

export interface ProjectionInput {
  /** Today's value (decimal string): where every scenario starts. */
  presentValue: string;
  /** Today's net contributed (decimal string): where the contributed line continues from. */
  netContributed: string;
  /** Amount added per month. */
  monthly: number;
  /** Expected annual return in percent (7 = 7 % p.a.). */
  ratePct: number;
  years: number;
}

export interface Projection {
  months: number;
  rates: Record<ScenarioKey, number>;
  /** One value per month, index 0 = today, per scenario. */
  series: Record<ScenarioKey, number[]>;
  /** Net contributed per month: today's plus the plan amount added so far. */
  contributed: number[];
  end: Record<ScenarioKey, number> & { contributed: number };
}

/** The three scenarios over the horizon, each `forecastSeries` at its own rate. */
export function projectScenarios(input: ProjectionInput): Projection {
  const months = Math.max(0, Math.round(input.years * 12));
  const rates = scenarioRates(input.ratePct);
  const run = (ratePct: number) =>
    forecastSeries({
      presentValue: input.presentValue,
      monthlyContribution: String(input.monthly),
      annualReturnRate: String(ratePct / 100),
      horizonMonths: months,
    });
  const expected = run(rates.expected);
  const series = {
    pessimistic: run(rates.pessimistic).map((p) => Number(p.value)),
    expected: expected.map((p) => Number(p.value)),
    optimistic: run(rates.optimistic).map((p) => Number(p.value)),
  };
  const base = Number(input.netContributed);
  const contributed = expected.map((p) => base + Number(p.contributed));
  return {
    months,
    rates,
    series,
    contributed,
    end: {
      pessimistic: series.pessimistic[months]!,
      expected: series.expected[months]!,
      optimistic: series.optimistic[months]!,
      contributed: contributed[months]!,
    },
  };
}

/**
 * The share of the chart width history keeps: `max(40%, its share of the whole span)`. The
 * projection gets the rest, so its axis is compressed whenever the horizon is long. 1 when the
 * projection is off (no months).
 */
export function historyShare(historyDays: number, projectionMonths: number): number {
  if (projectionMonths <= 0) return 1;
  const projectionDays = projectionMonths * DAYS_PER_MONTH;
  const own = historyDays / Math.max(1, historyDays + projectionDays);
  return Math.max(MIN_HISTORY_SHARE, own);
}

/**
 * The top of the vertical scale (owner decision after round 8): it follows history and the
 * projection's EXPECTED and contributed end values, never the optimistic end, so a long horizon
 * does not squeeze the chart. The optimistic edge of the band runs off the top (clipped); the
 * range stays readable in the end label and the scenario table. Without a projection it is
 * history's own maximum.
 */
export function projectionYMax({
  historyMax,
  expectedEnd,
  contributedEnd,
}: {
  historyMax: number;
  expectedEnd?: number;
  contributedEnd?: number;
}): number {
  const top = Math.max(historyMax, expectedEnd ?? 0, contributedEnd ?? 0, 0);
  return top > 0 ? top * Y_HEADROOM : 1;
}

/** Projection year ticks: every 1/2/5/10 years for a horizon of ≤6/≤12/≤30/longer years. */
export function projectionTickStep(years: number): number {
  if (years <= 6) return 1;
  if (years <= 12) return 2;
  if (years <= 30) return 5;
  return 10;
}

/**
 * Push end labels apart: each label (sorted top to bottom by its y in px) sits at least `gap`
 * px below the one above it. Returns the new y per input index.
 */
export function separateLabels(ys: number[], gap: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let j = 1; j < order.length; j++) {
    if (order[j]!.y - order[j - 1]!.y < gap) order[j]!.y = order[j - 1]!.y + gap;
  }
  const out = new Array<number>(ys.length);
  for (const o of order) out[o.i] = o.y;
  return out;
}

/** Years to a target age (18 for a child depot, the retirement age for an adult), clamped to the
 *  horizon slider; null when there is no target or it has already been reached. */
export function yearsToTarget({
  birthYear,
  portfolioType,
  retirementAge,
  currentYear,
}: {
  birthYear: number | null;
  portfolioType: "standard" | "child";
  retirementAge: number | null;
  currentYear: number;
}): number | null {
  if (birthYear == null) return null;
  const age = currentYear - birthYear;
  const target = portfolioType === "child" ? 18 : retirementAge;
  if (target == null) return null;
  // A target age already reached is no preset at all (not "in 1 year").
  if (target - age < YEARS_MIN) return null;
  return clampNumber(target - age, YEARS_MIN, YEARS_MAX);
}

/**
 * Round value-axis ticks under the scale's top: 0 and multiples of a 1/2/2.5/5 × 10ⁿ step, about
 * `count` of them, never above `max` (the capped top is not a round number).
 */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}
