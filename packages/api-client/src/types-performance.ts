/** User dashboard preferences (period selector, KPI layout). */
export interface BenchmarkSymbolEntry {
  symbol: string;
  displayName: string;
  displayOrder: number;
}

/** A point on a net-worth-over-time series (display/base currency). */
export interface NetWorthPoint {
  date: string; // YYYY-MM-DD
  netWorth: string;
}

/**
 * A point on a TWR performance series. Superset of NetWorthPoint — existing callers
 * that only read `netWorth` continue to work.
 */
export interface PerformancePoint {
  date: string; // YYYY-MM-DD
  /** Net worth in display currency (incl. cash + liabilities). */
  netWorth: string;
  /**
   * True on an aggregate point where at least one portfolio had no snapshot that day (the daily
   * job skipped it, e.g. for a missing FX rate) and its last known net worth was carried forward.
   */
  netWorthCarried?: boolean;
  /** Holdings market value only (excl. cash), in display/base currency. Optional for back-compat. */
  marketValue?: string;
  /** TWR index level (base 100). Optional for back-compat. */
  index?: string;
  /** Percentage return since inception: (index/100 − 1) × 100. Optional for back-compat. */
  pct?: string;
  /** TWR index of the user's benchmark symbol (e.g. S&P 500), base 100. */
  benchmarkIndex?: string;
  /** Benchmark percentage return since inception. */
  benchmarkPct?: string;
}

/**
 * A timestamped intraday point (range=1d/7d), from the timestamped intraday-snapshot
 * table rather than the day-grained one. Uses a distinct `at` (ISO datetime) key
 * instead of `date` so callers can tell the two shapes apart. No TWR index/pct —
 * that needs day-level flow data the intraday table doesn't carry.
 */
export interface IntradayPoint {
  at: string; // ISO datetime
  netWorth: string;
  marketValue: string;
}

/** A point on either the daily (`date`) or intraday (`at`) history series. */
export type HistoryPoint = PerformancePoint | IntradayPoint;

/** True when a HistoryPoint came from the 1d/7d intraday branch. */
export function isIntradayPoint(p: HistoryPoint): p is IntradayPoint {
  return "at" in p;
}

// ── Insights (risk metrics, drawdown, streaks, benchmark comparison) ──────

export interface InsightsDrawdown {
  maxDrawdownPct: string;
  peakDate: string | null;
  troughDate: string | null;
  recoveryDate?: string;
  recoveryDays?: number;
  currentDrawdownPct: string;
  /** The running all-time-high date `currentDrawdownPct` is measured against. */
  currentPeakDate?: string | null;
  /** Holdings value (display currency) on `peakDate`, on `currentPeakDate` and on the last day. The
   *  drawdown is time-weighted, so these say how big the book was when the high was set. */
  peakValue?: string | null;
  currentPeakValue?: string | null;
  currentValue?: string | null;
  /** The drawdown curve on the same index: each point's drawdown from the running high (a
   *  fraction, ≤ 0), sampled at month ends plus the trough day. Its minimum is
   *  `maxDrawdownPct` and its last point `currentDrawdownPct`. Optional for older APIs. */
  underwater?: { date: string; pct: string }[];
}

export interface InsightsVolatility {
  annualizedVolatility: string | null;
  sharpeRatio: string | null;
  sortinoRatio: string | null;
}

export interface InsightsStreak {
  length: number;
  totalReturnPct: string;
  start: string;
  end: string;
}

export interface InsightsStreaks {
  bestStreak: InsightsStreak | null;
  worstStreak: InsightsStreak | null;
  bestMonth: { date: string; returnPct: string } | null;
  worstMonth: { date: string; returnPct: string } | null;
  bestYear: { year: number; returnPct: string } | null;
  worstYear: { year: number; returnPct: string } | null;
  positiveMonths: number;
  negativeMonths: number;
  totalMonths: number;
  /** Every calendar month's TWR return (`YYYY-MM`, a fraction), oldest first: `totalMonths`
   *  entries, the first month of the range excluded (no previous month end). Optional for
   *  older APIs. */
  months?: { month: string; returnPct: string }[];
}

export interface InsightsBenchmark {
  symbol: string;
  /** Cumulative portfolio return minus cumulative benchmark return over the window from
   *  `since` to the last date both series cover (a fraction, not annualized). */
  activeReturn: string;
  /** The portfolio's and the benchmark's cumulative TWR over that same window (fractions);
   *  `activeReturn` is `portfolioReturn − benchmarkReturn`. Optional for older APIs. */
  portfolioReturn?: string;
  benchmarkReturn?: string;
  /** Annualized with the series' own sampling frequency (a fraction, unsigned); null when
   *  that frequency can't be measured. */
  trackingError: string | null;
  /** Pearson's r between daily returns; null when either series has zero variance (not
   *  measurable). "0" is a real measured zero. */
  correlation: string | null;
  /** First date both series cover (YYYY-MM-DD). Optional for responses that predate it. */
  since?: string;
}

export interface ConcentrationPoint {
  date: string;
  hhi: number;
  top1Pct: number;
  classCount: number;
}

export interface PeriodMover {
  instrumentId: string;
  symbol: string;
  name: string | null;
  assetClass: string;
  pct: number;
}

/** One benchmark's per-year TWR and active return. */
export interface YearlyReturnBenchmark {
  symbol: string;
  displayName: string;
  /** The index's quote currency (e.g. "USD" for ^GSPC), a label only: `twr` and
   *  `activeReturn` are measured in the display currency (#1020). */
  nativeCurrency: string;
  twr: string | null;
  activeReturn: string | null;
}

/** One row in the per-year returns table. */
export interface YearlyReturnRow {
  year: number;
  isCurrentYear: boolean;
  portfolioTwr: string | null;
  portfolioXirr: string | null;
  benchmarks: YearlyReturnBenchmark[];
}

export interface InsightsResponse {
  drawdown: InsightsDrawdown;
  volatility: InsightsVolatility;
  streaks: InsightsStreaks;
  benchmark: InsightsBenchmark | null;
  concentrationTrend: ConcentrationPoint[];
  bestWorstMonthly: {
    best: PeriodMover | null;
    worst: PeriodMover | null;
    /** Set to "stale_prices" when best/worst are null because at least one otherwise-
     *  qualifying instrument's price feed hasn't updated recently enough to compare. */
    reason: "stale_prices" | null;
  };
  bestWorstYearly: {
    best: PeriodMover | null;
    worst: PeriodMover | null;
    reason: "stale_prices" | null;
  };
  /**
   * Per-calendar-year portfolio TWR / XIRR plus each selected benchmark's TWR
   * and the active return (portfolio TWR − benchmark TWR). Ordered oldest →
   * newest; the current year is the last row with `isCurrentYear: true` and is
   * labelled "YTD" in the UI.
   */
  yearlyReturns: YearlyReturnRow[];
}
