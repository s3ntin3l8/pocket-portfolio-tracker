import type { Decimal } from "decimal.js";
import { D, ZERO } from "./decimal.js";

export interface NetWorthPoint {
  date: string;
  netWorth: string;
}

export interface DrawdownResult {
  maxDrawdownPct: string;
  peakDate: string | null;
  troughDate: string | null;
  recoveryDate?: string;
  recoveryDays?: number;
  currentDrawdownPct: string;
  /** The running all-time-high date `currentDrawdownPct` is measured against. It is the same day as
   *  `peakDate` only when the deepest drawdown was also measured from the all-time high. Null when
   *  the series has no positive value. */
  currentPeakDate: string | null;
}

/** One point of the drawdown walk: the running (positive) peak and the drawdown from it. */
interface DrawdownStep {
  date: string;
  peak: Decimal;
  peakDate: string;
  /** `value / peak − 1`: a fraction, ≤ 0. */
  dd: Decimal;
}

/**
 * The per-point step `maxDrawdown` and `underwaterSeries` share, so the curve and the figure can
 * never disagree: peak tracking starts at the first positive value (`firstPositive`), a new peak
 * needs a strictly higher value, and the drawdown is `value / peak − 1`.
 */
function* drawdownSteps(series: NetWorthPoint[], firstPositive: number): Generator<DrawdownStep> {
  let peak = D(series[firstPositive].netWorth);
  let peakDate = series[firstPositive].date;
  for (const point of series.slice(firstPositive)) {
    const value = D(point.netWorth);
    if (value.gt(peak)) {
      peak = value;
      peakDate = point.date;
    }
    yield { date: point.date, peak, peakDate, dd: value.div(peak).sub(1) };
  }
}

export interface UnderwaterPoint {
  date: string;
  /** Drawdown from the running high, a fraction (`"-0.12"` = 12% below the high), ≤ 0. */
  pct: string;
}

/**
 * The underwater curve of `series`: each point's drawdown from the running high, by the same step
 * `maxDrawdown` uses, sampled at the last point of every calendar month, plus the deepest point
 * (the first point where `maxDrawdown` finds its trough, when that falls mid-month). The last
 * point of the series is the last point of its month, so it is always included and its `pct` is
 * `currentDrawdownPct`; the minimum `pct` is `maxDrawdownPct`, as the same string.
 *
 * Points before the first positive value have no running high and are left out, as
 * `maxDrawdown` leaves them out; a series with no positive value gives `[]`.
 */
export function underwaterSeries(series: NetWorthPoint[]): UnderwaterPoint[] {
  const firstPositive = series.findIndex((p) => D(p.netWorth).gt(0));
  if (firstPositive === -1) return [];
  const steps = [...drawdownSteps(series, firstPositive)];
  // The trough as maxDrawdown picks it: the first step strictly below every earlier one.
  let troughAt = -1;
  let deepest = ZERO;
  steps.forEach((s, i) => {
    if (s.dd.lt(deepest)) {
      deepest = s.dd;
      troughAt = i;
    }
  });
  const out: UnderwaterPoint[] = [];
  steps.forEach((s, i) => {
    const monthEnd = i === steps.length - 1 || steps[i + 1].date.slice(0, 7) !== s.date.slice(0, 7);
    if (monthEnd || i === troughAt) out.push({ date: s.date, pct: s.dd.toString() });
  });
  return out;
}

export function maxDrawdown(series: NetWorthPoint[]): DrawdownResult {
  if (series.length === 0) {
    return {
      maxDrawdownPct: "0",
      peakDate: null,
      troughDate: null,
      currentDrawdownPct: "0",
      currentPeakDate: null,
    };
  }

  // A drawdown is measured against a POSITIVE running peak. A non-positive value (an
  // empty portfolio before the first deposit, an index reset to 0, a net-debt day) is
  // not a peak: dividing by it yields NaN (0/0), ±Infinity (x/0) or a sign-flipped
  // ratio (x/negative). Peak tracking therefore starts at the first positive value and
  // the points before it contribute no drawdown (audit B13).
  const firstPositive = series.findIndex((p) => D(p.netWorth).gt(0));
  // No positive value at all: no drawdown. Dates point at the series start (rather than
  // the empty-input nulls) because the series does exist — same shape as the "no
  // drawdown" result for a rising series below.
  if (firstPositive === -1) {
    return {
      maxDrawdownPct: "0",
      peakDate: series[0].date,
      troughDate: series[0].date,
      currentDrawdownPct: "0",
      currentPeakDate: null,
    };
  }

  let peak = D(series[firstPositive].netWorth);
  let peakDate = series[firstPositive].date;
  let maxDd = ZERO;
  let maxDdPeakDate = peakDate;
  let maxDdTroughDate = peakDate;
  let peakAtMaxDd = peak; // value at the peak that produced max drawdown

  const lastValue = D(series[series.length - 1].netWorth);

  for (const step of drawdownSteps(series, firstPositive)) {
    peak = step.peak;
    peakDate = step.peakDate;
    if (step.dd.lt(maxDd)) {
      maxDd = step.dd;
      maxDdPeakDate = step.peakDate;
      maxDdTroughDate = step.date;
      peakAtMaxDd = step.peak;
    }
  }

  // `peak` is positive here by construction, so this division is always finite.
  const currentDrawdown = lastValue.div(peak).sub(1);

  if (maxDd.isZero()) {
    return {
      maxDrawdownPct: "0",
      peakDate: series[firstPositive].date,
      troughDate: series[firstPositive].date,
      currentDrawdownPct: currentDrawdown.toString(),
      currentPeakDate: peakDate,
    };
  }

  const peakValue = peakAtMaxDd;
  let recoveryDate: string | undefined;
  for (const point of series) {
    const value = D(point.netWorth);
    if (value.gte(peakValue) && point.date > maxDdTroughDate) {
      recoveryDate = point.date;
      break;
    }
  }

  let recoveryDays: number | undefined;
  if (recoveryDate) {
    const trough = new Date(maxDdTroughDate);
    const recovery = new Date(recoveryDate);
    recoveryDays = Math.round((recovery.getTime() - trough.getTime()) / 86_400_000);
  }

  return {
    maxDrawdownPct: maxDd.toString(),
    peakDate: maxDdPeakDate,
    troughDate: maxDdTroughDate,
    ...(recoveryDate ? { recoveryDate, recoveryDays } : {}),
    currentDrawdownPct: currentDrawdown.toString(),
    currentPeakDate: peakDate,
  };
}
