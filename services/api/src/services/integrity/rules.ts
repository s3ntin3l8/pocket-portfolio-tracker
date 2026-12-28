import { Decimal } from "decimal.js";

// Cross-endpoint invariants over already-fetched response bodies. Every rule is a pure function
// from bodies to findings, so the same code checks a hand-built ledger in a test and a real
// user's data (read-only) — a failing rule names itself, its scope, and expected vs. actual.
//
// A rule belongs here only if it follows strictly from a documented definition. A convenient
// identity that fees/taxes/boundaries legitimately break (e.g. value − contributed =
// unrealized + realized + income) would report false positives on real data; leave it out.

export const RULE_IDS = [
  "NW_SUM_PORTFOLIOS",
  "GAIN_MATCHES_TOTALS",
  "HOLDINGS_SUM",
  "NW_COMPOSITION",
  "FX_MISSING_DISCLOSED",
  "VALUED_AT_COST_NO_GAIN",
  "CONTRIB_PARITY",
  "REALIZED_PARITY",
  "INCOME_PARITY",
  "ANOMALY_UNION",
  "HISTORY_ORDERED",
  "HISTORY_SUMS_PORTFOLIOS",
  "BY_PORTFOLIO_SUMS",
  "DRAWDOWN_UNDERWATER",
  "BENCHMARK_LEGS",
  "STREAK_MONTHS",
  "TAX_SUMMARY_POTS",
  "TAX_SUMMARY_FOREIGN_CREDIT",
  "TAX_SUMMARY_SPLIT",
  "FEES_TRADING_PARITY",
  "YEARS_TOTALS",
  "YEARS_EXPECTED_INCOME",
  "YEARS_NET_WORTH",
  "YEARS_GAIN",
  "YEARS_TAX",
] as const;

export type RuleId = (typeof RULE_IDS)[number];

/**
 * Why a rule did not evaluate (part of) the data. An abstention is NOT a pass: the rule never
 * compared anything there, so a report that lists a rule as run must also say where it did not.
 */
export type AbstainReason =
  /** The app has no exchange rate for a currency the comparison needs. */
  | "no_fx_rate"
  /** The two endpoints answer in different currencies, so their numbers are not comparable. */
  | "currency_mismatch"
  /** The figure the rule compares against is absent from the response. */
  | "not_available"
  /** A portfolio is in another currency than the display currency (summing would need FX). */
  | "foreign_currency"
  /** The per-portfolio series the rule sums was not collected. */
  | "history_not_collected";

export interface Abstention {
  rule: RuleId;
  /** `"networth"`, `"portfolio:<id>"` or, for the tax rules, `"holder:<id>:<year>"`. */
  scope: string;
  reason: AbstainReason;
}

/** Called by a rule where it skips a scope instead of comparing it. */
export type Skip = (rule: RuleId, scope: string, reason: AbstainReason) => void;

export type RuleFn = (b: IntegrityBodies, skip?: Skip) => Finding[];

export interface Finding {
  rule: RuleId;
  /** `"networth"`, `"portfolio:<id>"` or, for the tax rules, `"holder:<id>:<year>"`. */
  scope: string;
  expected: string;
  actual: string;
  diff: string;
  tolerance: string;
  message: string;
}

export interface HoldingBody {
  instrumentId: string;
  currency: string | null;
  costCurrency?: string | null;
  marketValueDisplay: string | null;
  /** Null for an fxMissing holding (no display-currency figure). */
  costBasisDisplay: string | null;
  unrealizedPnLDisplay: string | null;
  valuedAtCost?: boolean;
  fxMissing?: boolean;
  /** Merged row whose open depots carry different cost currencies (`costCurrency` is null). */
  costCurrencyMixed?: boolean;
}

export interface GainBody {
  value: string;
  costOfOpen: string;
  netContributed: string;
  unrealized: string;
  realized: string;
  income: string;
}

/** The valuation block `/networth` and `/portfolios/:id/summary` share. */
export interface ValuationBody {
  /** A portfolio summary is in the portfolio's base currency; `/networth` in the user's. */
  displayCurrency: string;
  netWorth: string;
  totalCost: string;
  totalMarketValue: string;
  totalUnrealizedPnL: string;
  totalRealizedPnL: string;
  totalIncome: string;
  totalLiabilities: string;
  cashTracked: boolean;
  cashDisplay: Record<string, string>;
  holdings: HoldingBody[];
  fxMissingCurrencies: string[];
  gain?: GainBody;
}

/** One depot of `/networth`'s `byPortfolio`: that portfolio's own valuation, unmerged. */
export interface NetWorthPortfolioBody {
  portfolioId: string;
  netWorth: string;
  holdings: HoldingBody[];
}

/**
 * `/networth` also says which instant it was computed for, and carries its per-depot split.
 * `byPortfolio` is optional only so a hand-built body can leave it out (the rule then abstains);
 * the collector requires it.
 */
export type NetWorthBody = ValuationBody & { asOf: string; byPortfolio?: NetWorthPortfolioBody[] };

export interface AnomalyBody {
  code?: string;
  transactionId?: string | null;
  instrumentId?: string | null;
  meta?: Record<string, unknown>;
}

/** The other endpoints that restate a figure the valuation also carries. */
export interface ParityBodies {
  /** `/…/contributions`: `netContributed` is `gain.netContributed`. */
  contributions: {
    displayCurrency: string;
    netContributed: string;
    /** Optional for hand-built bodies; `YEARS_GAIN` abstains on the gain without it. */
    dailySeries?: { date: string; contributed: string }[];
  };
  /** `/…/trades`: `totalRealized` is the valuation's `totalRealizedPnL`. */
  trades: { displayCurrency: string; totalRealized: string };
  /** `/…/income`: `lifetimeTotal` is the valuation's `totalIncome` (one definition, #1167). */
  /** `forecastRestOfYear` is optional for hand-built bodies; the collector requires it. */
  income: { displayCurrency: string; lifetimeTotal: string; forecastRestOfYear?: string };
  /** `/…/anomalies`. */
  anomalies: { anomalies: AnomalyBody[] };
  /**
   * `/…/fees` and the transaction list's summary (`/…/transactions?page=1&pageSize=1`).
   * Optional so a hand-built body need not supply them; the collector always does.
   */
  fees?: {
    currency: string;
    total: { order: string; savingsPlan: string; total?: string };
    traded: { buys: string; sells: string };
  };
  txSummary?: { totalInvested: string; totalProceeds: string };
}

/** One point of a stored daily-snapshot series (`/networth/history`, `/portfolios/:id/history`). */
export interface HistoryPoint {
  date: string;
  netWorth: string;
  marketValue: string;
  /** Aggregate series only: a portfolio had no snapshot that day and its last value was carried. */
  netWorthCarried?: boolean;
}

/** The parts of `/insights` the display-series rules read (#1358). */
export interface InsightsBody {
  drawdown: {
    maxDrawdownPct: string;
    currentDrawdownPct: string;
    troughDate?: string | null;
    /** Absent from an API that predates it. */
    underwater?: { date: string; pct: string }[];
  };
  streaks: {
    positiveMonths: number;
    negativeMonths: number;
    totalMonths: number;
    bestMonth: { date: string; returnPct: string } | null;
    worstMonth: { date: string; returnPct: string } | null;
    /** Absent from an API that predates it. */
    months?: { month: string; returnPct: string }[];
  };
  benchmark: {
    activeReturn: string;
    /** Absent from an API that predates them. */
    portfolioReturn?: string;
    benchmarkReturn?: string;
  } | null;
}

/** The `/networth/tax` fields the tax rules read (one holder's entry). */
export interface TaxEntryBody {
  holder: { id: string };
  /** Absent under the ID regime. */
  allowanceUsage?: {
    estimatedTax: string;
    usedYtd: string;
    foreignTaxCredit: string;
    stockPot: { netGainLoss: string };
    generalPot: { netGainLoss: string };
  };
}

/** The `/networth/tax/summary` fields the tax rules read (one holder's entry). */
export interface TaxSummaryEntryBody {
  holder: { id: string };
  summary: {
    disposals: Record<"stock" | "general", { afterPartialExemption: { net: string } }>;
    income: { totalAfterPartialExemption: string };
    vorabpauschale: { netAfterPartialExemption: string };
    pots: Record<"stock" | "general", { net: string }>;
    foreignTax: { credited: string };
    estimatedTax: {
      total: string;
      abgeltungsteuer: string | null;
      solidaritaetszuschlag: string | null;
      kirchensteuer: string | null;
    };
  } | null;
}

/** `/networth/tax` and `/networth/tax/summary` for one tax year. */
export interface TaxYearBodies {
  year: number;
  tax: TaxEntryBody[];
  summary: TaxSummaryEntryBody[];
}

/** The `/networth/years` fields the year rules read. */
export interface YearsBody {
  currency: string;
  years: {
    year: number;
    netContributed: string;
    /** The current calendar year. */
    ytd?: boolean;
    income: { net: string; expectedRestOfYear?: string | null };
    fees: { total: string };
    tax: { estimated: string | null; allowanceUsed?: string | null };
    netWorthYearEnd: { value: string; date: string } | null;
    netWorthYearStart?: { value: string; date: string } | null;
    gain?: string | null;
  }[];
  fxMissingCurrencies?: string[];
}

export interface IntegrityBodies {
  networth: NetWorthBody;
  /** `/networth/years`. Optional so a hand-built body need not supply it. */
  years?: YearsBody;
  /**
   * The tax year bodies (the current and the previous year). Optional so a hand-built body need
   * not supply them; the collector always does, and the tax rules then have nothing to compare.
   */
  tax?: TaxYearBodies[];
  /**
   * `/insights?range=all` across every portfolio. Optional so a caller that builds bodies by hand
   * need not supply it; the collector always does, and the rules abstain without it.
   */
  insights?: InsightsBody;
  networthParity: ParityBodies;
  /** `/networth/history?range=all`: the aggregate of the stored daily snapshots. */
  networthHistory: HistoryPoint[];
  portfolios: {
    id: string;
    /** The portfolio's boundary (`/portfolios`). Optional so a hand-built body need not say. */
    cashCounted?: boolean;
    summary: ValuationBody;
    parity: ParityBodies;
    /**
     * `/portfolios/:id/history?range=all`, in the portfolio's base currency. Only collected when
     * every portfolio is already in the display currency (otherwise summing needs a per-date FX
     * lookup per currency, which the report does not do); `null` when not collected.
     */
    history: HistoryPoint[] | null;
    /** `/portfolios/:id/years`. Optional so a hand-built body need not supply it. */
    years?: YearsBody;
  }[];
  /**
   * Today's rate from each portfolio currency into `networth.displayCurrency` (`/fx-rate`);
   * `null` when the app has none. The same currency maps to "1".
   */
  fxToDisplay: Record<string, string | null>;
}

/** Relative 1e-9 with an absolute floor: Decimal strings carry ~20 significant digits. */
function tolerance(expected: Decimal): Decimal {
  return Decimal.max("1e-9", expected.abs().mul("1e-9"));
}

function compare(
  rule: RuleId,
  scope: string,
  message: string,
  expected: Decimal,
  actual: Decimal,
  tol: Decimal = tolerance(expected),
): Finding[] {
  const diff = actual.sub(expected).abs();
  if (diff.lte(tol)) return [];
  return [
    {
      rule,
      scope,
      expected: expected.toString(),
      actual: actual.toString(),
      diff: diff.toString(),
      tolerance: tol.toString(),
      message,
    },
  ];
}

const sum = (xs: Iterable<string>): Decimal =>
  [...xs].reduce((acc, x) => acc.add(x), new Decimal(0));

/**
 * /networth is the sum of the portfolios it aggregates, each converted from its own base
 * currency into the user's display currency. With no rate for one of those currencies the
 * app excludes it from /networth too, so there is nothing sound to compare: the rule abstains.
 *
 * Assumes the summary's base-currency total, converted by today's `/fx-rate`, agrees with
 * /networth converting each holding from its native currency. That holds while every
 * (from → base) rate comes from the same provider day; a degraded provider can carry one pair
 * forward (up to FX_MAX_CARRY_FORWARD_DAYS) and drift the two paths apart by real FX movement —
 * a finding then is a data-freshness signal, not necessarily a calculation bug.
 */
export function checkNetWorthSumsPortfolios(b: IntegrityBodies, skip?: Skip): Finding[] {
  let expected = new Decimal(0);
  for (const p of b.portfolios) {
    const rate =
      p.summary.displayCurrency === b.networth.displayCurrency
        ? "1"
        : b.fxToDisplay[p.summary.displayCurrency];
    if (rate == null) {
      skip?.("NW_SUM_PORTFOLIOS", "networth", "no_fx_rate");
      return [];
    }
    expected = expected.add(new Decimal(p.summary.netWorth).mul(rate));
  }
  return compare(
    "NW_SUM_PORTFOLIOS",
    "networth",
    "/networth netWorth differs from the sum of the portfolio summaries (converted at today's rate)",
    expected,
    new Decimal(b.networth.netWorth),
  );
}

/**
 * Whether every portfolio is already in the user's display currency. The ONE definition behind
 * three decisions that must agree: the collector fetches the per-portfolio history series only
 * when this holds (summing across currencies needs FX), and both history rules explain a missing
 * series, or a skipped sum, by the same reason when it does not.
 */
export function allInDisplayCurrency(
  displayCurrency: string,
  portfolios: { summary: { displayCurrency: string } }[],
): boolean {
  return portfolios.every((p) => p.summary.displayCurrency === displayCurrency);
}

function scopes(b: IntegrityBodies): { scope: string; v: ValuationBody; parity: ParityBodies }[] {
  return [
    { scope: "networth", v: b.networth, parity: b.networthParity },
    ...b.portfolios.map((p) => ({ scope: `portfolio:${p.id}`, v: p.summary, parity: p.parity })),
  ];
}

/** GainSummary is built from the same valuation: its fields must be the response's totals. */
export function checkGainMatchesTotals(b: IntegrityBodies, skip?: Skip): Finding[] {
  const out: Finding[] = [];
  for (const { scope, v } of scopes(b)) {
    if (!v.gain) {
      skip?.("GAIN_MATCHES_TOTALS", scope, "not_available");
      continue;
    }
    const pairs: [string, string, string][] = [
      ["value", v.netWorth, v.gain.value],
      ["costOfOpen", v.totalCost, v.gain.costOfOpen],
      ["unrealized", v.totalUnrealizedPnL, v.gain.unrealized],
      ["realized", v.totalRealizedPnL, v.gain.realized],
      ["income", v.totalIncome, v.gain.income],
    ];
    for (const [field, total, gain] of pairs) {
      out.push(
        ...compare(
          "GAIN_MATCHES_TOTALS",
          scope,
          `gain.${field} differs from the response's own total`,
          new Decimal(total),
          new Decimal(gain),
        ),
      );
    }
  }
  return out;
}

/**
 * Totals are the sums of their holdings' display figures. A holding the app could not convert
 * carries null display values, so the null-skip is what excludes it. Do NOT also filter on
 * `fxMissing`: the aggregate OR-merges that flag while summing the display values, so a merged
 * holding can be flagged and still carry the other depot's value (`aggregatePortfolios`).
 */
export function checkHoldingsSum(b: IntegrityBodies): Finding[] {
  const out: Finding[] = [];
  for (const { scope, v } of scopes(b)) {
    const counted = v.holdings;
    out.push(
      ...compare(
        "HOLDINGS_SUM",
        scope,
        "totalMarketValue differs from the sum of the holdings' marketValueDisplay",
        sum(counted.flatMap((h) => (h.marketValueDisplay == null ? [] : [h.marketValueDisplay]))),
        new Decimal(v.totalMarketValue),
      ),
      ...compare(
        "HOLDINGS_SUM",
        scope,
        "totalUnrealizedPnL differs from the sum of the holdings' unrealizedPnLDisplay",
        sum(
          counted.flatMap((h) => (h.unrealizedPnLDisplay == null ? [] : [h.unrealizedPnLDisplay])),
        ),
        new Decimal(v.totalUnrealizedPnL),
      ),
    );
  }
  return out;
}

/** Net worth = securities + counted cash − liabilities (cash only when tracked and inside). */
export function checkNetWorthComposition(b: IntegrityBodies): Finding[] {
  const out: Finding[] = [];
  for (const { scope, v } of scopes(b)) {
    const cash = v.cashTracked ? sum(Object.values(v.cashDisplay)) : new Decimal(0);
    const expected = new Decimal(v.totalMarketValue).add(cash).sub(v.totalLiabilities);
    out.push(
      ...compare(
        "NW_COMPOSITION",
        scope,
        "netWorth differs from totalMarketValue + counted cash − liabilities",
        expected,
        new Decimal(v.netWorth),
      ),
    );
  }
  return out;
}

/** A holding that could not be converted must be disclosed, not silently dropped. */
export function checkFxMissingDisclosed(b: IntegrityBodies): Finding[] {
  const out: Finding[] = [];
  for (const { scope, v } of scopes(b)) {
    const flagged = v.holdings.some((h) => h.fxMissing);
    if (flagged && v.fxMissingCurrencies.length === 0) {
      out.push({
        rule: "FX_MISSING_DISCLOSED",
        scope,
        expected: "at least one currency in fxMissingCurrencies",
        actual: "[]",
        diff: "n/a",
        tolerance: "n/a",
        message: "a holding is flagged fxMissing but fxMissingCurrencies is empty",
      });
    }
    // The inverse also holds for a holding's own currencies.
    for (const h of v.holdings) {
      // A merged row with mixed cost currencies names none of them (#1302): the check needs them.
      if (!h.fxMissing || h.costCurrencyMixed) continue;
      const ccys = [h.currency, h.costCurrency].filter((c): c is string => !!c);
      if (ccys.length > 0 && !ccys.some((c) => v.fxMissingCurrencies.includes(c))) {
        out.push({
          rule: "FX_MISSING_DISCLOSED",
          scope,
          expected: `one of ${ccys.join(",")} in fxMissingCurrencies`,
          actual: `[${v.fxMissingCurrencies.join(",")}]`,
          diff: "n/a",
          tolerance: "n/a",
          message: `fxMissing holding ${h.instrumentId} is not covered by fxMissingCurrencies`,
        });
      }
    }
  }
  return out;
}

/** A holding valued at cost has no measured gain: null or zero, never a phantom P&L. */
export function checkValuedAtCostHasNoGain(b: IntegrityBodies): Finding[] {
  const out: Finding[] = [];
  for (const { scope, v } of scopes(b)) {
    for (const h of v.holdings) {
      if (!h.valuedAtCost || h.unrealizedPnLDisplay == null) continue;
      out.push(
        ...compare(
          "VALUED_AT_COST_NO_GAIN",
          scope,
          `valuedAtCost holding ${h.instrumentId} reports an unrealized gain`,
          new Decimal(0),
          new Decimal(h.unrealizedPnLDisplay),
          new Decimal("1e-9"),
        ),
      );
    }
  }
  return out;
}

/**
 * Two endpoints are only comparable in the same currency; the parity endpoints use the
 * valuation's display currency, so a differing one means the pair is not comparable (abstain).
 */
function sameCurrency(a: string, b: string): boolean {
  return a === b;
}

/** The Savings page's net contributed is the gain summary's, on the same boundary. */
export function checkContributionParity(b: IntegrityBodies, skip?: Skip): Finding[] {
  return scopes(b).flatMap(({ scope, v, parity }) => {
    if (!v.gain) {
      skip?.("CONTRIB_PARITY", scope, "not_available");
      return [];
    }
    if (!sameCurrency(parity.contributions.displayCurrency, v.displayCurrency)) {
      skip?.("CONTRIB_PARITY", scope, "currency_mismatch");
      return [];
    }
    return compare(
      "CONTRIB_PARITY",
      scope,
      "contributions netContributed differs from gain.netContributed",
      new Decimal(v.gain.netContributed),
      new Decimal(parity.contributions.netContributed),
    );
  });
}

/**
 * The trade log's realized total is the valuation's. The collector asks for the trade log's
 * default method (average cost), which is what the valuation's realized comes from; a `?method=`
 * (fifo/lifo) would make this comparison meaningless.
 */
export function checkRealizedParity(b: IntegrityBodies, skip?: Skip): Finding[] {
  return scopes(b).flatMap(({ scope, v, parity }) => {
    if (!sameCurrency(parity.trades.displayCurrency, v.displayCurrency)) {
      skip?.("REALIZED_PARITY", scope, "currency_mismatch");
      return [];
    }
    return compare(
      "REALIZED_PARITY",
      scope,
      "trades totalRealized differs from the valuation's totalRealizedPnL",
      new Decimal(v.totalRealizedPnL),
      new Decimal(parity.trades.totalRealized),
    );
  });
}

/**
 * The Income page's lifetime total is the valuation's `totalIncome`: both are `incomeFlow` summed
 * over the same transactions (dividends, coupons, interest, bonus cash, net of fees and the
 * standalone tax debit). Per-instrument views and yields are deliberately not compared: they are
 * about securities only.
 */
export function checkIncomeParity(b: IntegrityBodies, skip?: Skip): Finding[] {
  return scopes(b).flatMap(({ scope, v, parity }) => {
    if (!sameCurrency(parity.income.displayCurrency, v.displayCurrency)) {
      skip?.("INCOME_PARITY", scope, "currency_mismatch");
      return [];
    }
    return compare(
      "INCOME_PARITY",
      scope,
      "income lifetimeTotal differs from the valuation's totalIncome",
      new Decimal(v.totalIncome),
      new Decimal(parity.income.lifetimeTotal),
    );
  });
}

/**
 * What makes two anomalies the same one. `meta` is where same-code anomalies differ
 * (`negative_cash` per currency, `reconciliation_gap` per broker), so it is part of the key;
 * its keys are sorted so serialisation order cannot matter.
 */
const anomalyKey = (a: AnomalyBody): string => {
  const meta = Object.fromEntries(
    Object.entries(a.meta ?? {}).sort(([x], [y]) => (x < y ? -1 : 1)),
  );
  return `${a.code ?? ""}|${a.transactionId ?? ""}|${a.instrumentId ?? ""}|${JSON.stringify(meta)}`;
};

/** /networth/anomalies is the union of every portfolio's own anomalies. */
export function checkAnomalyUnion(b: IntegrityBodies): Finding[] {
  const expected = new Set(
    b.portfolios.flatMap((p) => p.parity.anomalies.anomalies.map(anomalyKey)),
  );
  const actual = new Set(b.networthParity.anomalies.anomalies.map(anomalyKey));
  const missing = [...expected].filter((k) => !actual.has(k));
  const extra = [...actual].filter((k) => !expected.has(k));
  if (missing.length === 0 && extra.length === 0) return [];
  return [
    {
      rule: "ANOMALY_UNION",
      scope: "networth",
      expected: `${expected.size} anomalies (the union of the portfolios')`,
      actual: `${actual.size} anomalies`,
      diff: `${missing.length} missing, ${extra.length} extra`,
      tolerance: "exact",
      message: "/networth/anomalies is not the union of the per-portfolio anomalies",
    },
  ];
}

const MAX_HISTORY_FINDINGS = 5;

/** Stored snapshots are one row per portfolio and day: a series must be strictly ascending. */
export function checkHistoryOrdered(b: IntegrityBodies, skip?: Skip): Finding[] {
  const series: { scope: string; points: HistoryPoint[] }[] = [
    { scope: "networth", points: b.networthHistory },
  ];
  // The collector leaves the per-portfolio series out when the account mixes currencies (summing
  // needs FX). Give the same reason as HISTORY_SUMS_PORTFOLIOS, currency first, so one cause is
  // never explained two ways.
  const mixedCurrencies = !allInDisplayCurrency(b.networth.displayCurrency, b.portfolios);
  for (const p of b.portfolios) {
    const scope = `portfolio:${p.id}`;
    if (p.history) series.push({ scope, points: p.history });
    else
      skip?.(
        "HISTORY_ORDERED",
        scope,
        mixedCurrencies ? "foreign_currency" : "history_not_collected",
      );
  }
  const out: Finding[] = [];
  for (const { scope, points } of series) {
    for (let i = 1; i < points.length; i++) {
      if (points[i - 1]!.date < points[i]!.date) continue;
      out.push({
        rule: "HISTORY_ORDERED",
        scope,
        expected: `a date after ${points[i - 1]!.date}`,
        actual: points[i]!.date,
        diff: "n/a",
        tolerance: "n/a",
        message: "history dates are not strictly ascending (a duplicate or out-of-order point)",
      });
      break; // one finding per series: the rest follows from the same defect
    }
  }
  return out;
}

/**
 * The aggregate history's `netWorth` at a date is the sum of that date's portfolio snapshots;
 * a portfolio with none that day keeps its last known value (from the day it first has one),
 * like `marketValue` does, so a skipped portfolio is not a phantom dip (#1172). With every
 * portfolio already in the display currency no conversion is involved.
 * Abstains when any portfolio is in another currency or its history was not collected.
 *
 * Only `netWorth` is compared. The aggregate's `marketValue` comes from `aggregateValueFlows`,
 * which also substitutes a value it judges implausible, so it is not a plain carried sum.
 */
export function checkHistorySumsPortfolios(b: IntegrityBodies, skip?: Skip): Finding[] {
  if (b.portfolios.length === 0) return []; // nothing to sum: vacuous, not an abstention
  // Currency first: the collector leaves the per-portfolio series out exactly when a portfolio
  // is in another currency, so "history not collected" would hide the real reason.
  if (!allInDisplayCurrency(b.networth.displayCurrency, b.portfolios)) {
    skip?.("HISTORY_SUMS_PORTFOLIOS", "networth", "foreign_currency");
    return [];
  }
  if (b.portfolios.some((p) => p.history === null)) {
    skip?.("HISTORY_SUMS_PORTFOLIOS", "networth", "history_not_collected");
    return [];
  }

  const expected = new Map<string, Decimal>();
  const expectedCarried = new Set<string>();
  const grid = [...new Set(b.portfolios.flatMap((p) => p.history!.map((pt) => pt.date)))].sort();
  for (const p of b.portfolios) {
    const own = new Map(p.history!.map((pt) => [pt.date, new Decimal(pt.netWorth)]));
    let last: Decimal | null = null;
    for (const date of grid) {
      if (!own.has(date) && last !== null) expectedCarried.add(date);
      last = own.get(date) ?? last;
      if (last !== null) expected.set(date, (expected.get(date) ?? new Decimal(0)).add(last));
    }
  }
  const actual = new Map(b.networthHistory.map((pt) => [pt.date, pt]));
  const dates = [...new Set([...expected.keys(), ...actual.keys()])].sort();

  const out: Finding[] = [];
  // Capped by differing DATES, so a systematic defect does not bury the report in hundreds of rows.
  let datesListed = 0;
  let skipped = 0;
  const push = (f: Finding[]) => {
    if (f.length === 0) return;
    if (datesListed < MAX_HISTORY_FINDINGS) {
      out.push(...f);
      datesListed++;
    } else {
      skipped++;
    }
  };
  for (const date of dates) {
    const e = expected.get(date);
    const a = actual.get(date);
    if (!e || !a) {
      push([
        {
          rule: "HISTORY_SUMS_PORTFOLIOS",
          scope: "networth",
          expected: e ? "a point" : "no point",
          actual: a ? "a point" : "no point",
          diff: "n/a",
          tolerance: "n/a",
          message: `${date}: the aggregate and the per-portfolio histories disagree on whether this date exists`,
        },
      ]);
      continue;
    }
    // The flag must mark exactly the dates a leg was carried: independent of the sum above, so
    // a wrong carry shape (a leg carried backwards, twice) shows up even if the sums agree.
    const flagged = a.netWorthCarried === true;
    const carried = expectedCarried.has(date);
    push([
      ...compare(
        "HISTORY_SUMS_PORTFOLIOS",
        "networth",
        `${date}: aggregate netWorth differs from the sum of the portfolio histories`,
        e,
        new Decimal(a.netWorth),
      ),
      ...(flagged === carried
        ? []
        : [
            {
              rule: "HISTORY_SUMS_PORTFOLIOS" as const,
              scope: "networth",
              expected: carried ? "netWorthCarried" : "no netWorthCarried",
              actual: flagged ? "netWorthCarried" : "no netWorthCarried",
              diff: "n/a",
              tolerance: "n/a",
              message: `${date}: the carried-forward flag does not match the portfolios that have no snapshot that day`,
            },
          ]),
    ]);
  }
  if (skipped > 0) {
    out.push({
      rule: "HISTORY_SUMS_PORTFOLIOS",
      scope: "networth",
      expected: "no further differences",
      actual: `${skipped} more date(s) differ`,
      diff: String(skipped),
      tolerance: "n/a",
      message: `only the first ${MAX_HISTORY_FINDINGS} differing dates are listed`,
    });
  }
  return out;
}

/**
 * `/networth`'s `byPortfolio` is the unmerged input of its own `holdings` and `netWorth`
 * (`aggregatePortfolios` over the same per-depot summaries, #1316), so in the display currency:
 * Σ byPortfolio[].netWorth = netWorth, and per instrument the depots' `marketValueDisplay` sum to
 * the merged row's. A depot that could not convert carries null (null-skipped, like
 * HOLDINGS_SUM; never filter on `fxMissing`, which the merge OR-combines): the merged row is null
 * exactly when no depot has a value. An instrument on only one side is a finding.
 */
export function checkByPortfolioSums(b: IntegrityBodies, skip?: Skip): Finding[] {
  const depots = b.networth.byPortfolio;
  if (!depots) {
    skip?.("BY_PORTFOLIO_SUMS", "networth", "not_available");
    return [];
  }
  const out: Finding[] = compare(
    "BY_PORTFOLIO_SUMS",
    "networth",
    "/networth netWorth differs from the sum of its byPortfolio[].netWorth",
    sum(depots.map((d) => d.netWorth)),
    new Decimal(b.networth.netWorth),
  );

  const perInstrument = new Map<string, (string | null)[]>();
  for (const d of depots) {
    for (const h of d.holdings) {
      const values = perInstrument.get(h.instrumentId) ?? [];
      values.push(h.marketValueDisplay);
      perInstrument.set(h.instrumentId, values);
    }
  }
  const merged = new Map(b.networth.holdings.map((h) => [h.instrumentId, h]));
  for (const id of new Set([...perInstrument.keys(), ...merged.keys()])) {
    const parts = perInstrument.get(id);
    const row = merged.get(id);
    if (!parts || !row) {
      out.push({
        rule: "BY_PORTFOLIO_SUMS",
        scope: "networth",
        expected: parts ? "a merged holdings row" : "a row in some byPortfolio[].holdings",
        actual: "none",
        diff: "n/a",
        tolerance: "n/a",
        message: `instrument ${id} is in ${parts ? "byPortfolio but not in holdings" : "holdings but in no byPortfolio entry"}`,
      });
      continue;
    }
    const valued = parts.filter((v): v is string => v != null);
    if (valued.length === 0 || row.marketValueDisplay == null) {
      if (valued.length === 0 && row.marketValueDisplay == null) continue;
      out.push({
        rule: "BY_PORTFOLIO_SUMS",
        scope: "networth",
        expected: valued.length === 0 ? "null" : sum(valued).toString(),
        actual: row.marketValueDisplay ?? "null",
        diff: "n/a",
        tolerance: "n/a",
        message: `instrument ${id}: the merged marketValueDisplay and its depots disagree on whether it has a value`,
      });
      continue;
    }
    out.push(
      ...compare(
        "BY_PORTFOLIO_SUMS",
        "networth",
        `instrument ${id}: merged marketValueDisplay differs from the sum of its depots'`,
        sum(valued),
        new Decimal(row.marketValueDisplay),
      ),
    );
  }
  return out;
}

/**
 * The underwater curve is the drawdown figure's own series: the same step on the same index,
 * sampled at month ends plus the trough day. So its deepest point is `maxDrawdownPct` and its last
 * point (the last day) is `currentDrawdownPct`. An empty curve (no positive index value) goes with
 * a zero drawdown.
 */
export function checkDrawdownUnderwater(b: IntegrityBodies, skip?: Skip): Finding[] {
  const dd = b.insights?.drawdown;
  if (!dd?.underwater) {
    skip?.("DRAWDOWN_UNDERWATER", "networth", "not_available");
    return [];
  }
  const maxDd = new Decimal(dd.maxDrawdownPct);
  // No curve and no drawdown: nothing was measured (no snapshots), so this is not a pass.
  if (dd.underwater.length === 0 && maxDd.isZero()) {
    skip?.("DRAWDOWN_UNDERWATER", "networth", "not_available");
    return [];
  }
  const pts = dd.underwater.map((p) => new Decimal(p.pct));
  const min = pts.reduce((a, x) => Decimal.min(a, x), new Decimal(0));
  const last = pts.at(-1) ?? new Decimal(0);
  // The deepest point must be the trough itself, not the same depth on another day: the curve
  // keeps the trough day, and maxDrawdown's trough is the first day that depth is reached.
  const troughFindings: Finding[] = [];
  const firstMin = dd.underwater.find((_, i) => pts[i]!.eq(min));
  if (min.lt(0) && dd.troughDate && firstMin && firstMin.date !== dd.troughDate) {
    troughFindings.push({
      rule: "DRAWDOWN_UNDERWATER",
      scope: "networth",
      expected: dd.troughDate,
      actual: firstMin.date,
      diff: "n/a",
      tolerance: "0",
      message: "insights underwater minimum is not on troughDate",
    });
  }
  return [
    ...troughFindings,
    ...compare(
      "DRAWDOWN_UNDERWATER",
      "networth",
      "insights underwater minimum differs from maxDrawdownPct",
      new Decimal(dd.maxDrawdownPct),
      min,
    ),
    ...compare(
      "DRAWDOWN_UNDERWATER",
      "networth",
      "insights underwater last point differs from currentDrawdownPct",
      new Decimal(dd.currentDrawdownPct),
      last,
    ),
  ];
}

/**
 * The benchmark box's active return is the portfolio's cumulative return minus the benchmark's,
 * over the one window (`since` to the last common date) both legs are measured on.
 */
export function checkBenchmarkLegs(b: IntegrityBodies, skip?: Skip): Finding[] {
  const bm = b.insights?.benchmark;
  if (!bm || bm.portfolioReturn === undefined || bm.benchmarkReturn === undefined) {
    skip?.("BENCHMARK_LEGS", "networth", "not_available");
    return [];
  }
  return compare(
    "BENCHMARK_LEGS",
    "networth",
    "insights activeReturn differs from portfolioReturn − benchmarkReturn",
    new Decimal(bm.portfolioReturn).sub(bm.benchmarkReturn),
    new Decimal(bm.activeReturn),
  );
}

/**
 * The monthly series is the one the streak figures are computed from: one entry per counted
 * month, a non-negative month counted positive, and the best and worst month two of its entries
 * (same month and return). No months at all (no snapshots, or a single month) is not a pass: the
 * rule skips it as not measured.
 */
export function checkStreakMonths(b: IntegrityBodies, skip?: Skip): Finding[] {
  const st = b.insights?.streaks;
  if (!st?.months || (st.months.length === 0 && st.totalMonths === 0)) {
    skip?.("STREAK_MONTHS", "networth", "not_available");
    return [];
  }
  const count = (expected: number, actual: number, message: string): Finding[] =>
    compare("STREAK_MONTHS", "networth", message, new Decimal(expected), new Decimal(actual));
  const positive = st.months.filter((m) => new Decimal(m.returnPct).gte(0)).length;
  const findings = [
    ...count(st.totalMonths, st.months.length, "insights months length differs from totalMonths"),
    ...count(
      st.positiveMonths,
      positive,
      "insights non-negative months differ from positiveMonths",
    ),
    ...count(
      st.negativeMonths,
      st.months.length - positive,
      "insights negative months differ from negativeMonths",
    ),
  ];
  for (const [label, m] of [
    ["bestMonth", st.bestMonth],
    ["worstMonth", st.worstMonth],
  ] as const) {
    if (!m) continue;
    const entry = st.months.find((x) => x.month === m.date);
    if (!entry || !new Decimal(entry.returnPct).eq(m.returnPct)) {
      findings.push({
        rule: "STREAK_MONTHS",
        scope: "networth",
        expected: m.returnPct,
        actual: entry?.returnPct ?? "missing",
        diff: entry ? new Decimal(entry.returnPct).sub(m.returnPct).abs().toString() : "n/a",
        tolerance: "0",
        message: `insights ${label} (${m.date}) is not an entry of the months series`,
      });
    }
  }
  return findings;
}

/** Every figure of the year summary is rounded to the cent on its own: a sum of `n` of them may
 *  differ from the figure rounded once by up to half a cent per term. */
const centTolerance = (terms: number): Decimal => new Decimal("0.005").mul(terms);

/** The DE holders both tax bodies carry, per year; the rest abstain (ID regime, absent entry). */
function taxPairs(
  b: IntegrityBodies,
  rule: RuleId,
  skip?: Skip,
): {
  scope: string;
  usage: NonNullable<TaxEntryBody["allowanceUsage"]>;
  summary: NonNullable<TaxSummaryEntryBody["summary"]>;
}[] {
  const out = [];
  for (const y of b.tax ?? []) {
    const summaries = new Map(y.summary.map((e) => [e.holder.id, e.summary]));
    for (const t of y.tax) {
      const scope = `holder:${t.holder.id}:${y.year}`;
      const summary = summaries.get(t.holder.id);
      if (!t.allowanceUsage || !summary) {
        skip?.(rule, scope, "not_available");
        continue;
      }
      out.push({ scope, usage: t.allowanceUsage, summary });
    }
  }
  return out;
}

/**
 * The year summary breaks the pots of `/networth/tax` down, so it must add back up to them
 * (docs/tax.md "Year summary"): the stock pot is its disposals' gains − losses after
 * Teilfreistellung; the general pot is those of its disposals plus income and the Vorabpauschale,
 * each after Teilfreistellung; and both equal `allowanceUsage`'s `netGainLoss`.
 */
export function checkTaxSummaryPots(b: IntegrityBodies, skip?: Skip): Finding[] {
  return taxPairs(b, "TAX_SUMMARY_POTS", skip).flatMap(({ scope, usage, summary: s }) => {
    const generalParts = new Decimal(s.disposals.general.afterPartialExemption.net)
      .add(s.income.totalAfterPartialExemption)
      .add(s.vorabpauschale.netAfterPartialExemption);
    return [
      ...compare(
        "TAX_SUMMARY_POTS",
        scope,
        "summary stock pot differs from /networth/tax stockPot.netGainLoss",
        new Decimal(usage.stockPot.netGainLoss),
        new Decimal(s.pots.stock.net),
        centTolerance(2),
      ),
      ...compare(
        "TAX_SUMMARY_POTS",
        scope,
        "summary general pot differs from /networth/tax generalPot.netGainLoss",
        new Decimal(usage.generalPot.netGainLoss),
        new Decimal(s.pots.general.net),
        centTolerance(2),
      ),
      ...compare(
        "TAX_SUMMARY_POTS",
        scope,
        "stock disposals (gains − losses) differ from the summary's stock pot",
        new Decimal(s.pots.stock.net),
        new Decimal(s.disposals.stock.afterPartialExemption.net),
        centTolerance(2),
      ),
      ...compare(
        "TAX_SUMMARY_POTS",
        scope,
        "general disposals + income + Vorabpauschale differ from the summary's general pot",
        new Decimal(s.pots.general.net),
        generalParts,
        centTolerance(4),
      ),
    ];
  });
}

/** The summary's credited foreign tax is `/networth/tax`'s `foreignTaxCredit` (same rows, same
 *  year cap). */
export function checkTaxSummaryForeignCredit(b: IntegrityBodies, skip?: Skip): Finding[] {
  return taxPairs(b, "TAX_SUMMARY_FOREIGN_CREDIT", skip).flatMap(({ scope, usage, summary }) =>
    compare(
      "TAX_SUMMARY_FOREIGN_CREDIT",
      scope,
      "summary credited foreign tax differs from /networth/tax foreignTaxCredit",
      new Decimal(usage.foreignTaxCredit),
      new Decimal(summary.foreignTax.credited),
      centTolerance(1),
    ),
  );
}

/**
 * The estimated tax split into Abgeltungsteuer, Solidaritätszuschlag and Kirchensteuer sums to
 * `/networth/tax`'s `estimatedTax`. An unsplit total (a holder-specific rate) is compared as is.
 */
export function checkTaxSummarySplit(b: IntegrityBodies, skip?: Skip): Finding[] {
  return taxPairs(b, "TAX_SUMMARY_SPLIT", skip).flatMap(({ scope, usage, summary }) => {
    const e = summary.estimatedTax;
    const parts =
      e.abgeltungsteuer === null
        ? new Decimal(e.total)
        : new Decimal(e.abgeltungsteuer)
            .add(e.solidaritaetszuschlag ?? "0")
            .add(e.kirchensteuer ?? "0");
    return compare(
      "TAX_SUMMARY_SPLIT",
      scope,
      "summary estimated tax parts do not sum to /networth/tax estimatedTax",
      new Decimal(usage.estimatedTax),
      parts,
      centTolerance(1),
    );
  });
}

/**
 * The trading fees of `/…/fees` are the fees the transaction summary folds into Invested and
 * Proceeds (docs/fees.md): both read the same confirmed buys and sells and convert each at its
 * own date, so order + savings-plan fees = (totalInvested − traded buys) + (traded sells −
 * totalProceeds). Abstains when either body is absent or they answer in different currencies.
 */
export function checkFeesTradingParity(b: IntegrityBodies, skip?: Skip): Finding[] {
  const scoped = [
    { scope: "networth", v: b.networth, parity: b.networthParity },
    ...b.portfolios.map((p) => ({ scope: `portfolio:${p.id}`, v: p.summary, parity: p.parity })),
  ];
  return scoped.flatMap(({ scope, v, parity }) => {
    const { fees, txSummary } = parity;
    if (!fees || !txSummary) {
      skip?.("FEES_TRADING_PARITY", scope, "not_available");
      return [];
    }
    if (!sameCurrency(fees.currency, v.displayCurrency)) {
      skip?.("FEES_TRADING_PARITY", scope, "currency_mismatch");
      return [];
    }
    return compare(
      "FEES_TRADING_PARITY",
      scope,
      "fees order + savingsPlan differ from the fees folded into the transaction summary",
      new Decimal(txSummary.totalInvested)
        .sub(fees.traded.buys)
        .add(fees.traded.sells)
        .sub(txSummary.totalProceeds),
      new Decimal(fees.total.order).add(fees.total.savingsPlan),
      // Both sides are small differences of large totals summed in a different order (per
      // day-bucket vs per row), so the tolerance scales with the totals, not with the fees.
      tolerance(
        new Decimal(txSummary.totalInvested).abs().add(new Decimal(txSummary.totalProceeds).abs()),
      ),
    );
  });
}

/**
 * The year ledger's columns add up to their sources' totals (docs/years.md): Σ net contributed =
 * `/networth/contributions`' `netContributed`, Σ net income = `/networth/income`'s
 * `lifetimeTotal`, Σ fees = `/networth/fees`' `total.total`. (Realized gains are not compared:
 * the per-year figure sums the legs, the trade log's total sums each trade's realized P&L.)
 */
export function checkYearsTotals(b: IntegrityBodies, skip?: Skip): Finding[] {
  const y = b.years;
  if (!y) {
    skip?.("YEARS_TOTALS", "networth", "not_available");
    return [];
  }
  if (!sameCurrency(y.currency, b.networth.displayCurrency)) {
    skip?.("YEARS_TOTALS", "networth", "currency_mismatch");
    return [];
  }
  const p = b.networthParity;
  const out: Finding[] = [];
  const total = (pick: (r: YearsBody["years"][number]) => string) =>
    sum(y.years.map((r) => pick(r)));
  out.push(
    ...compare(
      "YEARS_TOTALS",
      "networth",
      "years netContributed do not sum to /networth/contributions netContributed",
      new Decimal(p.contributions.netContributed),
      total((r) => r.netContributed),
    ),
    ...compare(
      "YEARS_TOTALS",
      "networth",
      "years income.net do not sum to /networth/income lifetimeTotal",
      new Decimal(p.income.lifetimeTotal),
      total((r) => r.income.net),
    ),
  );
  if (p.fees?.total.total !== undefined && sameCurrency(p.fees.currency, y.currency)) {
    out.push(
      ...compare(
        "YEARS_TOTALS",
        "networth",
        "years fees.total do not sum to /networth/fees total",
        new Decimal(p.fees.total.total),
        total((r) => r.fees.total),
      ),
    );
  }
  return out;
}

/**
 * The ledger's expected figure is `/income`'s own `forecastRestOfYear` (docs/years.md): the `ytd`
 * row equals `/networth/income` (`/portfolios/:id/income` for a one-portfolio ledger), and a
 * finished year has none.
 */
export function checkYearsExpectedIncome(b: IntegrityBodies, skip?: Skip): Finding[] {
  const check = (
    scope: string,
    ledger: YearsBody | undefined,
    income: ParityBodies["income"],
  ): Finding[] => {
    if (!ledger) {
      skip?.("YEARS_EXPECTED_INCOME", scope, "not_available");
      return [];
    }
    if (!sameCurrency(ledger.currency, income.displayCurrency)) {
      skip?.("YEARS_EXPECTED_INCOME", scope, "currency_mismatch");
      return [];
    }
    return ledger.years.flatMap((row) => {
      const actual = row.income.expectedRestOfYear;
      if (row.ytd && actual != null && income.forecastRestOfYear !== undefined) {
        return compare(
          "YEARS_EXPECTED_INCOME",
          scope,
          "years expectedRestOfYear differs from /income forecastRestOfYear",
          new Decimal(income.forecastRestOfYear),
          new Decimal(actual),
        );
      }
      const expected = row.ytd ? (income.forecastRestOfYear ?? null) : null;
      if (expected === (actual ?? null)) return [];
      return [
        {
          rule: "YEARS_EXPECTED_INCOME" as const,
          scope: `${scope}:${row.year}`,
          expected: expected ?? "none",
          actual: actual ?? "none",
          diff: "n/a",
          tolerance: "0",
          message: row.ytd
            ? "years ytd row has no expectedRestOfYear"
            : "years finished year has an expectedRestOfYear",
        },
      ];
    });
  };
  return [
    ...check("networth", b.years, b.networthParity.income),
    // The collector always loads a portfolio's ledger; a hand-built body may leave it out.
    ...b.portfolios.flatMap((p) =>
      p.years ? check(`portfolio:${p.id}`, p.years, p.parity.income) : [],
    ),
  ];
}

/** Each year's net worth at year end is the last `/networth/history?range=all` point of that
 *  year, with its date (null when the history has none that year). */
export function checkYearsNetWorth(b: IntegrityBodies, skip?: Skip): Finding[] {
  const y = b.years;
  if (!y) {
    skip?.("YEARS_NET_WORTH", "networth", "not_available");
    return [];
  }
  return y.years.flatMap((row) => {
    const scope = `networth:${row.year}`;
    const last = b.networthHistory.filter((p) => p.date.startsWith(`${row.year}-`)).at(-1);
    if (!last || !row.netWorthYearEnd) {
      if (Boolean(last) === Boolean(row.netWorthYearEnd)) return [];
      return [
        {
          rule: "YEARS_NET_WORTH" as const,
          scope,
          expected: last ? `${last.netWorth} on ${last.date}` : "none",
          actual: row.netWorthYearEnd
            ? `${row.netWorthYearEnd.value} on ${row.netWorthYearEnd.date}`
            : "none",
          diff: "n/a",
          tolerance: "0",
          message: "years netWorthYearEnd differs from the year's last history point",
        },
      ];
    }
    if (last.date !== row.netWorthYearEnd.date) {
      return [
        {
          rule: "YEARS_NET_WORTH" as const,
          scope,
          expected: last.date,
          actual: row.netWorthYearEnd.date,
          diff: "n/a",
          tolerance: "0",
          message: "years netWorthYearEnd is not dated on the year's last history point",
        },
      ];
    }
    return compare(
      "YEARS_NET_WORTH",
      scope,
      "years netWorthYearEnd differs from the year's last history point",
      new Decimal(last.netWorth),
      new Decimal(row.netWorthYearEnd.value),
    );
  });
}

/**
 * `netWorthYearStart` is the previous year's `netWorthYearEnd` (where that year has one), and
 * `gain` is `end − start − flows`, null without both ends.
 *
 * The flows are rebuilt from `/…/contributions`' `dailySeries`, which is the same figure only
 * where every portfolio in scope counts cash (deposits, withdrawals and transfers are then all
 * that cross the boundary) and nothing needs FX (contributions convert at today's rate, the
 * ledger at each flow's date). Elsewhere the amount is not compared.
 */
export function checkYearsGain(b: IntegrityBodies, skip?: Skip): Finding[] {
  const check = (
    scope: string,
    ledger: YearsBody,
    contributions: ParityBodies["contributions"],
    pfs: IntegrityBodies["portfolios"],
  ): Finding[] => {
    const finding = (year: number, expected: string, actual: string, message: string): Finding => ({
      rule: "YEARS_GAIN",
      scope: `${scope}:${year}`,
      expected,
      actual,
      diff: "n/a",
      tolerance: "0",
      message,
    });
    const foreign = pfs.some((p) =>
      [
        p.summary.displayCurrency,
        ...Object.keys(p.summary.cashDisplay),
        ...p.summary.holdings.flatMap((h) => [h.currency, h.costCurrency]),
      ].some((c) => c != null && !sameCurrency(c, ledger.currency)),
    );
    const unrated = (ledger.fxMissingCurrencies?.length ?? 0) > 0;
    let unmeasurable: AbstainReason | null = null;
    if (unrated) unmeasurable = "no_fx_rate";
    else if (!sameCurrency(ledger.currency, contributions.displayCurrency))
      unmeasurable = "currency_mismatch";
    else if (foreign) unmeasurable = "foreign_currency";
    else if (!contributions.dailySeries || pfs.some((p) => p.cashCounted !== true))
      unmeasurable = "not_available";

    return ledger.years.flatMap((row, i) => {
      if (row.gain === undefined) return [];
      const out: Finding[] = [];
      const start = row.netWorthYearStart ?? null;
      const end = row.netWorthYearEnd;
      const prevEnd = ledger.years[i - 1]?.netWorthYearEnd;
      if (prevEnd && (start?.date !== prevEnd.date || start.value !== prevEnd.value)) {
        out.push(
          finding(
            row.year,
            `${prevEnd.value} on ${prevEnd.date}`,
            start ? `${start.value} on ${start.date}` : "none",
            "years netWorthYearStart differs from the previous year's netWorthYearEnd",
          ),
        );
      }
      if (!start || !end) {
        if (row.gain !== null) {
          out.push(finding(row.year, "none", row.gain, "years gain without both ends of the year"));
        }
        return out;
      }
      if (unmeasurable) {
        skip?.("YEARS_GAIN", `${scope}:${row.year}`, unmeasurable);
        return out;
      }
      if (row.gain === null) {
        out.push(finding(row.year, "a figure", "none", "years gain is missing"));
        return out;
      }
      // Net contributed, so it comes off the change. A flow after the running year's latest
      // snapshot is not in its end value.
      const flows = sum(
        contributions
          .dailySeries!.filter(
            (d) => d.date.startsWith(`${row.year}-`) && (!row.ytd || d.date <= end.date),
          )
          .map((d) => d.contributed),
      );
      return [
        ...out,
        ...compare(
          "YEARS_GAIN",
          `${scope}:${row.year}`,
          "years gain differs from end − start − net external flows",
          new Decimal(end.value).sub(start.value).sub(flows),
          new Decimal(row.gain),
          tolerance(new Decimal(end.value).abs().add(new Decimal(start.value).abs())),
        ),
      ];
    });
  };
  if (!b.years) skip?.("YEARS_GAIN", "networth", "not_available");
  return [
    ...(b.years ? check("networth", b.years, b.networthParity.contributions, b.portfolios) : []),
    ...b.portfolios.flatMap((p) =>
      p.years ? check(`portfolio:${p.id}`, p.years, p.parity.contributions, [p]) : [],
    ),
  ];
}

/** For the tax years the collector fetched, the year's estimated tax is the sum of
 *  `/networth/tax`'s `allowanceUsage.estimatedTax` over its holders (DE), and its
 *  `allowanceUsed` the sum of their `allowanceUsage.usedYtd`. Abstains under ID, and where the
 *  year row has no estimate. */
export function checkYearsTax(b: IntegrityBodies, skip?: Skip): Finding[] {
  const y = b.years;
  if (!y) {
    skip?.("YEARS_TAX", "networth", "not_available");
    return [];
  }
  return (b.tax ?? []).flatMap((t) => {
    const scope = `networth:${t.year}`;
    const row = y.years.find((r) => r.year === t.year);
    if (!row || row.tax.estimated === null || t.tax.some((e) => !e.allowanceUsage)) {
      skip?.("YEARS_TAX", scope, "not_available");
      return [];
    }
    return [
      ...compare(
        "YEARS_TAX",
        scope,
        "years tax.estimated differs from the holders' /networth/tax estimatedTax",
        sum(t.tax.map((e) => e.allowanceUsage!.estimatedTax)),
        new Decimal(row.tax.estimated),
        centTolerance(1),
      ),
      ...(row.tax.allowanceUsed != null
        ? compare(
            "YEARS_TAX",
            scope,
            "years tax.allowanceUsed differs from the holders' /networth/tax usedYtd",
            sum(t.tax.map((e) => e.allowanceUsage!.usedYtd)),
            new Decimal(row.tax.allowanceUsed),
            centTolerance(1),
          )
        : []),
    ];
  });
}

/**
 * Keyed by `RuleId` so the compiler enforces that the ids in `RULE_IDS` and the rules that
 * actually run are the same set: a rule added here without an id (or the reverse) is a type
 * error, and `rulesRun` in the report cannot under-report.
 */
export const RULES: Record<RuleId, RuleFn> = {
  NW_SUM_PORTFOLIOS: checkNetWorthSumsPortfolios,
  GAIN_MATCHES_TOTALS: checkGainMatchesTotals,
  HOLDINGS_SUM: checkHoldingsSum,
  NW_COMPOSITION: checkNetWorthComposition,
  FX_MISSING_DISCLOSED: checkFxMissingDisclosed,
  VALUED_AT_COST_NO_GAIN: checkValuedAtCostHasNoGain,
  CONTRIB_PARITY: checkContributionParity,
  REALIZED_PARITY: checkRealizedParity,
  INCOME_PARITY: checkIncomeParity,
  ANOMALY_UNION: checkAnomalyUnion,
  HISTORY_ORDERED: checkHistoryOrdered,
  HISTORY_SUMS_PORTFOLIOS: checkHistorySumsPortfolios,
  BY_PORTFOLIO_SUMS: checkByPortfolioSums,
  DRAWDOWN_UNDERWATER: checkDrawdownUnderwater,
  BENCHMARK_LEGS: checkBenchmarkLegs,
  STREAK_MONTHS: checkStreakMonths,
  TAX_SUMMARY_POTS: checkTaxSummaryPots,
  TAX_SUMMARY_FOREIGN_CREDIT: checkTaxSummaryForeignCredit,
  TAX_SUMMARY_SPLIT: checkTaxSummarySplit,
  FEES_TRADING_PARITY: checkFeesTradingParity,
  YEARS_TOTALS: checkYearsTotals,
  YEARS_EXPECTED_INCOME: checkYearsExpectedIncome,
  YEARS_NET_WORTH: checkYearsNetWorth,
  YEARS_GAIN: checkYearsGain,
  YEARS_TAX: checkYearsTax,
};

export interface IntegrityResult {
  findings: Finding[];
  /** Where a rule skipped data instead of comparing it; absent from `findings` by definition. */
  abstentions: Abstention[];
}

/** Run every rule, keeping what each skipped alongside what it found. */
export function runIntegrity(b: IntegrityBodies): IntegrityResult {
  const abstentions: Abstention[] = [];
  const skip: Skip = (rule, scope, reason) => abstentions.push({ rule, scope, reason });
  const findings = RULE_IDS.flatMap((id) => RULES[id](b, skip));
  return { findings, abstentions };
}

export function checkIntegrity(b: IntegrityBodies): Finding[] {
  return runIntegrity(b).findings;
}
