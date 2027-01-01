import type { DriftRow, TradeAction } from "./types-portfolio.js";

/** A projected future coupon payment for a held bond (instrument currency). */
export interface ProjectedCoupon {
  instrumentId: string;
  symbol: string;
  name: string | null;
  date: string; // YYYY-MM-DD
  amount: string;
  currency: string;
}

/**
 * A single entry in the upcoming-payments table, covering bond coupons and equity
 * dividends at every stage of the lifecycle:
 * - "scheduled"      — coupon from a bond's fixed schedule
 * - "projected"      — dividend projected from last year's actual (seasonal heuristic)
 * - "grown"          — projected with a YoY per-share growth multiplier applied
 * - "announced"      — ex-date announced by the issuer; amount may still change
 * - "paid"           — cash has settled; amount is final
 */
export interface UpcomingPayment {
  instrumentId: string;
  symbol: string;
  name: string | null;
  /** Clean display name resolved by the metadata enrichment job, when available.
   *  UI should prefer `displayName ?? name` so a raw broker-style name doesn't leak. */
  displayName: string | null;
  date: string; // YYYY-MM-DD — ex-date for dividends, coupon date for bonds
  amount: string;
  currency: string;
  kind: "coupon" | "dividend";
  status: "scheduled" | "projected" | "grown" | "announced" | "paid";
  /** The YoY per-share growth multiplier applied when `status === "grown"`. */
  growthApplied?: number;
  /** True when the projected amount assumes continued savings-plan share accumulation. */
  assumesContributions?: boolean;
  /**
   * Per-share dividend amount in `currency` (split-adjusted). Absent for coupons and
   * unlinked rows. Multiply by `quantity` to reproduce `amount`.
   */
  perShare?: string;
  /** Share count used for this payment (split-adjusted, same basis as `perShare`). */
  quantity?: string;
  /** Internal market/venue (e.g. IDX, XETRA, US) — needed alongside `symbol` for a
   *  correct logo.dev lookup; the same bare ticker can be a different company on
   *  different exchanges. Mirrors `InstrumentYield.market`. */
  market: string | null;
  /** Asset class for icon/tint (e.g. equity, etf, bond). Mirrors `InstrumentYield.assetClass`.
   *  `null` when the instrument isn't in the local metadata cache. */
  assetClass: string | null;
  /** Portfolios in scope that currently hold this instrument (> 0 shares) and will receive
   *  this payment. One row per (instrument, date) is kept so totals, the calendar and Coming up
   *  stay unchanged across multi-depot holdings. */
  portfolioIds: string[];
}

/** Trailing-12-month income + yield for an income-paying holding (display currency). */
export interface InstrumentYield {
  instrumentId: string;
  symbol: string;
  name: string | null;
  /** Clean display name resolved by the metadata enrichment job, when available. */
  displayName: string | null;
  /** Asset class for icon/tint (e.g. equity, etf, bond). Mirrors the
   *  `instrument.assetClass` shape used by holdings/trades tables. */
  assetClass: string | null;
  /** Internal market/venue (e.g. IDX, XETRA, US) — needed alongside `symbol` for a
   *  correct logo.dev lookup; the same bare ticker can be a different company on
   *  different exchanges (e.g. `ANTM` US vs `ANTM.JK` IDX). */
  market: string | null;
  trailingIncome: string;
  marketValue: string;
  costBasis: string;
  /** Trailing income ÷ market value (current yield), or null when value is zero. */
  yield: string | null;
  /** Trailing income ÷ cost basis (yield on cost), or null when cost is zero. */
  yieldOnCost: string | null;
  currency: string;
}

/** A single dividend/coupon cash event (native currency), for the event log. */
export interface IncomeEvent {
  /** The underlying transaction id, when known — lets the UI open its detail sheet. */
  transactionId?: string | null;
  /** The portfolio the underlying transaction belongs to. */
  portfolioId?: string | null;
  instrumentId: string | null;
  symbol: string | null;
  name: string | null;
  /** Clean display name resolved by the metadata enrichment job, when available. */
  displayName: string | null;
  type: string; // "dividend" | "coupon"
  date: string; // YYYY-MM-DD
  amount: string;
  currency: string;
  /**
   * Per-share dividend amount in `currency` (split-adjusted). Absent for coupons and
   * unlinked rows. Multiply by `quantity` to reproduce `amount`.
   */
  perShare?: string;
  /** Share count at the time of payment (split-adjusted, same basis as `perShare`). */
  quantity?: string;
  /**
   * Tax withheld on this payment, in the event's own `currency`; omitted when the stored tax
   * was null or zero. Producers: `buildIncomeStats` and the `?eventsYear=` branch of
   * `GET /networth/income` (`services/api/src/routes/transactions/income.ts`); consumer:
   * `InstrumentIncomeSection` (`lastPayment` sums the day's rows).
   */
  tax?: string | null;
}

export interface YearIncome {
  year: string;
  /** Net received, after fees and withholding. */
  total: string;
  paymentCount: number;
  /** Withholding on the year's payments plus its tax debits (Vorabpauschale): `total +
   *  taxWithheld` is the income before tax. Optional only for responses that predate it. */
  taxWithheld?: string;
  /** Of `total`: account interest (no paying instrument), already inside `total`. Optional only
   *  for responses that predate it, like `taxWithheld`; the year ledger's own copy is required. */
  cashInterest?: string;
}

export interface MonthIncome {
  month: string; // YYYY-MM
  total: string;
}

export interface InstrumentIncome {
  instrumentId: string | null;
  symbol: string | null;
  name: string | null;
  /** Clean display name resolved by the metadata enrichment job, when available. */
  displayName: string | null;
  total: string;
  pct: number;
  /**
   * Number of income transactions for this instrument over its lifetime: the same rows `total`
   * sums (one per row, the unit the scope-wide `paymentCount` and `byYear[].paymentCount` use).
   * A payment held in two depots on the same day therefore counts twice. Producer:
   * `aggregateIncome`; consumer: `InstrumentIncomeSection`.
   */
  paymentCount: number;
}

export interface AssetClassIncome {
  assetClass: string;
  total: string;
  pct: number;
}

export interface CurrencyIncome {
  currency: string;
  totalNative: string;
  totalNormalized: string;
}

/**
 * Cash-interest subtotal — a standalone figure, NOT part of the dividend/coupon
 * headline totals on IncomeStats. All amounts are in `currency` (the display currency).
 */
export interface IncomeInterest {
  ytd: string;
  ttm: string;
  lifetime: string;
  currency: string;
}

/**
 * Dividend/coupon analytics + forward outlook for the active scope. All monetary
 * fields are in `displayCurrency` unless noted; `byCurrency` keeps the native sums.
 */
/** One gold holding in the gold report, valued at its buyback rate (display-currency values). */
export interface GoldHoldingRow {
  portfolioId: string;
  instrumentId: string;
  symbol: string;
  name: string;
  /** Buyback market (ANTAM / GALERI24 / UBS) or the spot market. */
  market: string;
  grams: string;
  /** Buyback price per gram in the instrument's own `currency`; null when unpriced. */
  pricePerGram: string | null;
  /** ISO timestamp of the buyback price used; null when unpriced or historical close. */
  priceAsOf: string | null;
  currency: string | null;
  value: string | null;
  /** Display-currency cost; null for an `fxMissing` row (no rate, so no display-currency figure). */
  cost: string | null;
  unrealized: string | null;
  /** No usable price: valued at cost, so no measured gain. */
  valuedAtCost: boolean;
  /** No FX rate into the display currency: excluded from every total. */
  fxMissing: boolean;
}

export interface GoldPlanScheduleRow {
  n: number;
  dueDate: string;
  pokok: string;
  sewaModal: string;
  angsuran: string;
  /** A booked repayment settles this installment. */
  paid: boolean;
  /** Skipped by the user: not booked; its principal stays owed. */
  skipped: boolean;
  /** The loan was paid off early and this installment wasn't paid on its own. */
  closed: boolean;
  overdue: boolean;
}

/** A financed gold-purchase (cicilan) plan with its progress, in the contract's own currency. */
export interface GoldPlan {
  loanId: string;
  instrumentId: string;
  portfolioId: string;
  provider: string | null;
  contractNo: string | null;
  currency: string;
  grams: string;
  purchasePrice: string;
  downPayment: string;
  principal: string;
  marginTotal: string;
  tenorMonths: number;
  monthlyInstallment: string;
  startDate: string;
  paidCount: number;
  remainingCount: number;
  /** `YYYY-MM-DD` the loan was paid off early, or null. */
  closedAt: string | null;
  paidPrincipal: string;
  paidMargin: string;
  outstandingPrincipal: string;
  /** Remaining installments (principal + margin) in the contract currency; 0 once closed. */
  outstandingTotal: string;
  nextDue: { n: number; dueDate: string; amount: string; overdue: boolean } | null;
  schedule: GoldPlanScheduleRow[];
  completed: boolean;
  /** Current buyback value of the plan's gold in the display currency; null when unconvertible. */
  value: string | null;
  valuedAtCost: boolean;
  fxMissing: boolean;
}

/** A loan as offered by the manual-repayment picker (`GET /portfolios/:id/loans`). */
export interface LoanOption {
  loanId: string;
  provider: string | null;
  contractNo: string | null;
  currency: string;
  closedAt: string | null;
  installments: {
    n: number;
    dueDate: string;
    principal: string;
    margin: string;
    status: "paid" | "skipped" | "overdue" | "upcoming" | "closed";
  }[];
}

export interface GoldReport {
  displayCurrency: string;
  totals: {
    grams: string;
    value: string;
    cost: string;
    unrealized: string;
    /** Cost of the rows that have a measured gain (excludes at-cost and no-FX rows). */
    measuredCost: string;
    outstandingByCurrency: Record<string, string>;
    outstandingTotalByCurrency: Record<string, string>;
    /** Sum of `outstandingTotalByCurrency` converted into `displayCurrency`; null when any currency lacks FX. */
    outstandingDisplay: string | null;
  };
  holdings: GoldHoldingRow[];
  plans: GoldPlan[];
  fxMissingCurrencies?: string[];
}

export interface IncomeStats {
  /**
   * Currencies with no FX rate into the display currency (audit B2). Amounts in them are
   * excluded from this response's converted totals — never converted 1:1. Absent when
   * every rate resolved; the web shows `FxMissingBanner` when non-empty.
   */
  fxMissingCurrencies?: string[];
  displayCurrency: string;
  byYear: YearIncome[];
  monthly: MonthIncome[];
  ttm: string;
  thisYear: string;
  lastYear: string;
  deltaAbs: string;
  deltaPct: number | null;
  forecastNextYear: string;
  /** Cash interest inside `forecastNextYear`: the last twelve months' cash interest carried forward. */
  forecastNextYearCashInterest?: string;
  /** Projected income from now to Dec 31 of the current year. */
  forecastRestOfYear: string;
  /** Cash interest inside `forecastRestOfYear` (the carried-forward year's remaining share). */
  forecastRestOfYearCashInterest?: string;
  /** thisYear actuals + forecastRestOfYear (complete current-year outlook). */
  forecastFullYear: string;
  lifetimeTotal: string;
  byInstrument: InstrumentIncome[];
  byAssetClass: AssetClassIncome[];
  byAssetClassTtm: AssetClassIncome[];
  byCurrency: CurrencyIncome[];
  byCurrencyTtm: CurrencyIncome[];
  paymentCount: number;
  averagePerPayment: string;
  yields: InstrumentYield[];
  /** Upcoming bond coupons (next 12 months) and projected dividends (now → Dec 31). */
  upcoming: UpcomingPayment[];
  events: IncomeEvent[];
  /** Cash interest — a standalone subtotal, NOT part of the dividend/coupon headline
   *  totals above. Amounts in `displayCurrency`. */
  interest: IncomeInterest;
}

/** Contribution analytics + forecast seed for a savings/Sparplan account. */
export interface ContributionStats {
  /**
   * Currencies with no FX rate into the display currency (audit B2). Amounts in them are
   * excluded from this response's converted totals — never converted 1:1. Absent when
   * every rate resolved; the web shows `FxMissingBanner` when non-empty.
   */
  fxMissingCurrencies?: string[];
  displayCurrency: string;
  totalContributed: string;
  totalWithdrawn: string;
  netContributed: string;
  /** Elapsed calendar months from first contribution month through the current month
   * (inclusive). Denominator for monthlyAverage — idle months dilute the average. */
  monthsElapsed: number;
  /** Distinct months with non-zero net activity. Kept for backward compat. */
  monthsActive: number;
  /** Net contribution divided by monthsElapsed (all months since start). */
  monthlyAverage: string;
  /** Net contribution per calendar month, ascending by `month` (YYYY-MM). */
  series: { month: string; contributed: string }[];
  /** Net contribution per calendar DAY, ascending by `date` (YYYY-MM-DD). Day-resolution
   * companion to `series`, used by the overlay chart so the contributed step lands on the
   * actual transaction day. */
  dailySeries: { date: string; contributed: string }[];
  currentValue: string;
  /** (currentValue − netContributed) / netContributed, or null when no basis. */
  simpleGainPct: number | null;
  /**
   * Cumulative total return — adds received security income (dividends/coupons) and
   * realized gains to the unrealized headline, over gross contributed capital:
   * (currentValue + Σ positive boundary flows − totalContributed) / totalContributed.
   * `null` for a single cash-inside portfolio (its `simpleGainPct` is already total return).
   */
  totalReturnPct: number | null;
  xirr: number | null;
  /** Default annual return to seed the forecast (xirr clamped, else "0.07"). */
  seedAnnualReturn: string;
  /** Beneficiary birth year for the "to age 18" target (single portfolio only). */
  birthYear: number | null;
  /** "standard" | "child"; gates the "to age 18" forecast target. */
  portfolioType: "standard" | "child";
  /** User's target retirement age for the "to retirement" forecast target. */
  retirementAge: number | null;
  asOf: string;
  /**
   * Per-portfolio net contributed on each portfolio's own boundary, in `displayCurrency`.
   * Present on `GET /networth/contributions` (and `?holderId=`).
   */
  byPortfolio?: {
    portfolioId: string;
    netContributed: string;
    fxMissingCurrencies: string[];
  }[];
}

/** One recurring-amount tier within a detected Sparplan's history (native currency). */
export interface AmountLevel {
  /** Median per-execution amount in the plan's native currency. */
  amount: string;
  /** `amount` converted to the display currency. */
  amountDisplay: string;
  currency: string;
  /** YYYY-MM-DD: first execution at this level. */
  since: string;
  /** YYYY-MM-DD: last execution at this level; null = current (latest) level. */
  until: string | null;
  executionCount: number;
}

/** A detected recurring savings plan for one instrument. */
export interface DetectedPlan {
  instrumentId: string;
  /** Instrument symbol (null when metadata unavailable). */
  symbol: string | null;
  /** Instrument display name (null when metadata unavailable). */
  name: string | null;
  /** Native execution currency. */
  currency: string;
  /** Most likely cadence: 1 (monthly), 3 (quarterly), 6 (semi-annual), 12 (annual). */
  cadenceMonths: number;
  /** Latest level's representative amount in native currency. */
  currentAmount: string;
  /** `currentAmount` converted to the display currency. */
  currentAmountDisplay: string;
  status: "active" | "stopped";
  /** YYYY-MM-DD: first ever execution. */
  firstExecution: string;
  /** YYYY-MM-DD: most recent execution. */
  lastExecution: string;
  executionCount: number;
  /** "tagged" = explicit savings_plan type or savingsPlanId; "heuristic" = inferred. */
  source: "tagged" | "heuristic";
  /** Chronological amount levels. length > 1 means step-increases were detected. */
  levels: AmountLevel[];
}

/** Recommended contribution amount for one savings-plan sleeve. */
export interface SparplanContributionSplit {
  /** instrumentId of the savings-plan sleeve. */
  key: string;
  /** Recommended contribution in the display currency (decimal string). */
  amount: string;
  /** Share of the monthly total, 0–100. */
  sharePct: number;
}

export interface SparplanPortfolioStats {
  portfolioId: string;
  displayCurrency: string;
  plans: DetectedPlan[];
  activeMonthlyTotalDisplay: string;
  activePlanCount: number;
  drift?: DriftRow[];
  contributionSplit?: SparplanContributionSplit[];
}

export interface SparplanStats {
  displayCurrency: string;
  plans: DetectedPlan[];
  /**
   * Sum of active plans' monthly-equivalent amounts in the display currency.
   * Quarterly/semi-annual plans are normalised to monthly (÷ cadenceMonths).
   */
  activeMonthlyTotalDisplay: string;
  activePlanCount: number;
  /**
   * Per-portfolio sparplan detection (with each depot's `drift` and `contributionSplit`),
   * in `displayCurrency`. Present on `GET /networth/sparplan` (and `?holderId=`).
   */
  byPortfolio?: SparplanPortfolioStats[];
  /**
   * Per-instrument drift rows when instrument targets are set for this portfolio.
   * Only present on the portfolio-scoped endpoint (GET /portfolios/:id/sparplan).
   */
  drift?: DriftRow[];
  /**
   * Recommended split of the monthly total across savings-plan sleeves to converge
   * toward the target weights. Only present when `drift` is present.
   */
  contributionSplit?: SparplanContributionSplit[];
  /**
   * Phase D: sell + buy trade recommendations with sells capped by the remaining
   * Sparerpauschbetrag allowance. Only present when `?includeSales=true` is passed
   * and the portfolio's holder has a tax profile configured.
   */
  tradeActions?: TradeAction[];
  /**
   * Tf-adjusted gain that would be realised by the recommended sell actions
   * (display currency, decimal string). Only present when `tradeActions` is present.
   */
  allowanceUsed?: string;
  /**
   * Remaining Sparerpauschbetrag after YTD income and realised gains
   * (display currency, decimal string). Only present when `tradeActions` is present.
   */
  remainingAllowance?: string;
  /**
   * True when `?includeSales=true` was requested but the portfolio's holder has no
   * `taxAllowanceAnnual` configured — the toggle should be disabled in the UI.
   * Never set under the Indonesian regime (no allowance concept to require).
   */
  taxUnavailable?: boolean;
  /**
   * The user's global tax regime, echoed back so the frontend can gate German-only
   * labels (allowance/harvest) without a separate preferences fetch. Only present
   * when `tradeActions` is present (i.e. `?includeSales=true`).
   */
  taxRegime?: "DE" | "ID";
}
