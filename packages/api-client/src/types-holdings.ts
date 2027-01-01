import type { FeeKind } from "./types-fees.js";
import type {
  InstrumentMeta,
  SourceSummary,
  AllocationBreakdown,
  DriftRow,
} from "./types-portfolio.js";

/** Visibility status of a transaction (see the API's transaction_status enum). */
export type TransactionStatus = "normal" | "archived" | "cash_neutral" | "draft";

export interface Transaction {
  /** True when the list was converted to a display currency but this row's currency
   *  had no FX rate — no `displayRate` is attached and it stays native (audit B2). */
  fxMissing?: boolean;
  /** True on rows the assistant proposed; absent otherwise. Set by the transaction lists. */
  viaAssistant?: true;
  id: string;
  portfolioId: string;
  instrumentId: string | null;
  type: string;
  quantity: string;
  price: string;
  fees: string;
  /** Informational only — broker price/cash already nets it; null = unknown. */
  tax: string | null;
  /** FX rate at execution for cross-currency holdings; null for same-currency. */
  fxRate: string | null;
  /** Dividend/coupon per-share rate, in the instrument's native currency (income rows only).
   *  Informational — `price`/`quantity` keep their existing net-cash/zero-quantity semantics. */
  perShare?: string | null;
  /** Shares the per-share rate above was paid on. NOT the same as `quantity` (always "0" for
   *  income transactions). */
  shares?: string | null;
  /** The instrument's native currency for a foreign-currency income payment, when it differs
   *  from `currency` (the cash actually credited, e.g. EUR). */
  nativeCurrency?: string | null;
  /** Gross payment amount in `nativeCurrency`, before FX conversion and withholding tax. */
  grossNative?: string | null;
  /** True when `shares`/`perShare` were derived read-time from holdings history (#508)
   *  rather than parsed from the source — the value is an approximation (own-currency
   *  gross/shares, not the native-currency rate a settlement PDF would print) and may
   *  disagree with a later-imported authoritative value for the same payment. */
  sharesEstimated?: boolean;
  /** Free-text memo (counterparty, merchant, transfer reference). */
  description: string | null;
  /** User-defined labels for filtering and reporting. */
  tags: string[] | null;
  currency: string;
  executedAt: string;
  source: string;
  /** Sub-type within an action (saveback/roundup/transfer_in/merger); null for most rows. */
  kind: string | null;
  /** Visibility status: "normal" (default), "archived" (ignored in all derivations),
   * or "cash_neutral" (keeps shares but contributes no cash). */
  status: TransactionStatus;
  importId: string | null;
  /** Import dedup key; null for manually-entered transactions. */
  externalId: string | null;
  /** The cicilan loan a `loan_repayment` belongs to, and the schedule installment it settles. */
  loanId?: string | null;
  installmentN?: number | null;
  /** The cost kind the row carries (the fees report's classifier); null when none. Set by the
   *  transaction lists and `/income-year`; absent on create/update responses. */
  feeKind?: FeeKind | null;
  /** Attested reinvestment of a dividend (PMK 18/2021). False unless the user set it. */
  idReinvested?: boolean;
  instrument: InstrumentMeta | null;
  /** True when the parent import has a retained source document available for download (#231). */
  hasDocument: boolean;
  /** True when at least one source row has per-component taxComponents (i.e. a settlement PDF was parsed). */
  hasFullTaxDetail: boolean;
  /** True when a source row's parse confidence is low (a lossy LLM-vision parse) — the table
   *  flags such draft rows for review. Deterministic imports are never flagged. */
  needsReview?: boolean;
  /** All source-provenance rows for this transaction; empty when none have been written yet. */
  sources: SourceSummary[];
  /** Present only when the list was fetched with `?convertTo=` (#465): the rate to
   *  multiply an amount in `currency` by to get `displayCurrency`, at this row's own
   *  trade date. `"1"` for same-currency rows and unknown FX pairs (unconverted). */
  displayRate?: string;
  /** The scope currency `displayRate` converts into; present alongside `displayRate`. */
  displayCurrency?: string;
}

/** A row of `GET /portfolios/:id/income-year` (`incomeYearResponseSchema`): a transaction with
 *  its instrument, but none of the list routes' sources/document enrichment. */
export type IncomeYearRow = Omit<Transaction, "hasDocument" | "hasFullTaxDetail" | "sources">;

/** Result of a read-only merge simulation (`previewMergeTransactions`). `ok: false` means the
 *  guardrails blocked it (different instrument, incompatible type, loan-linked or merger leg, or
 *  the transaction wasn't found) — `blockedReason` is a `cannot_merge_<reason>`-style key for i18n. */
export interface MergePreview {
  ok: boolean;
  blockedReason?:
    | "not_found"
    | "same_transaction"
    | "different_instrument"
    | "incompatible_type"
    | "loan_linked"
    | "merger_leg";
  merged?: {
    quantity: string;
    price: string;
    executedAt: string;
    type: string;
    currency: string;
    tax: string | null;
    fees: string | null;
    executedPrice: string | null;
    fxRate: string | null;
    venue: string | null;
    perShare: string | null;
    shares: string | null;
    nativeCurrency: string | null;
    grossNative: string | null;
    documentCount: number;
  };
}

export interface Holding {
  instrumentId: string;
  quantity: string;
  avgCost: string;
  costBasis: string;
  realizedPnL: string;
  /** Currency in which cost basis and realized P&L are denominated (the trade/buy currency).
   * Null when the instrument has had no price-bearing transactions. Usually the same as the
   * quote currency, but differs for cross-currency holdings (e.g. US stocks bought in EUR). */
  costCurrency: string | null;
}

export type AnomalyCode =
  | "oversell"
  | "sell_before_acquisition"
  | "negative_cash"
  | "income_on_non_held"
  | "missing_transfer_basis"
  | "zero_price"
  | "reconciliation_gap"
  | "reconciliation_drift"
  | "position_gap"
  | "unmapped_broker_events";

export interface Anomaly {
  code: AnomalyCode;
  severity: "error" | "warning";
  scope: "transaction" | "instrument" | "portfolio";
  transactionId?: string;
  instrumentId?: string;
  meta?: Record<string, unknown>;
  /** Portfolio-level gaps only: what a dismissal is recorded against. Echo it back as is. */
  fingerprint?: string;
  /** The user dismissed this exact figure: a display preference, the anomaly still holds. */
  dismissed?: boolean;
}

/** One dismissable portfolio-level anomaly, as the list reported it. */
export interface PortfolioAnomalyRef {
  code: AnomalyCode;
  fingerprint: string;
}

export interface HoldingsResult {
  holdings: Holding[];
  anomalies: Anomaly[];
}

export interface AnomaliesResult {
  anomalies: Anomaly[];
}

/** A standing open FIFO lot (acquisition order), for a per-lot cost-basis display. */
export interface LotView {
  acqDate: string; // ISO date (YYYY-MM-DD)
  qty: string;
  unitCost: string;
  cost: string;
}

export interface HoldingValuation extends Holding {
  price: string | null;
  currency: string | null;
  marketValue: string | null;
  unrealizedPnL: string | null;
  /** Market value FX-converted to the display currency (null when unpriced). */
  marketValueDisplay: string | null;
  /**
   * Cost basis FX-converted to the display currency; null when the holding is `fxMissing` and
   * has no display figures at all (a partial merged row keeps the sum of its convertible depots).
   */
  costBasisDisplay: string | null;
  /** Unrealized P&L in the display currency (null when unpriced). */
  unrealizedPnLDisplay: string | null;
  /**
   * True when this holding has no usable market price and is valued at cost basis
   * instead (`marketValueDisplay === costBasisDisplay`, `unrealizedPnLDisplay === "0"`) —
   * issue #744. Undefined for a normally-priced holding; the UI should disclose this
   * (e.g. a "shown at cost" badge) rather than let it read as a real, flat market value.
   */
  valuedAtCost?: boolean;
  /**
   * Merged all-portfolios row only: some, but not all, contributing depots hold it at cost, so
   * the P&L is real but partly measured (#1193). `valuedAtCost` is then unset.
   */
  valuedAtCostPartial?: boolean;
  /**
   * Merged all-portfolios row only: open depots carry different cost currencies, so native
   * `costBasis`/`avgCost` are a mixed sum (`costCurrency` is null): use the display figures (#1302).
   */
  costCurrencyMixed?: boolean;
  /**
   * True when this holding's currency has no known FX rate into the display currency
   * (audit B2). For a wholly unconvertible holding the display-currency fields are null and it
   * is excluded from totals rather than converted 1:1. Undefined when FX resolved normally.
   *
   * On a row merged across depots (all-portfolios view) the flag is OR-merged while the display
   * figures are the sums of the depots that could convert: a flagged row that still has a
   * `marketValueDisplay` is PARTIAL (its figures are real and counted, at least one depot's
   * share is left out); only one without it is wholly excluded (#1181).
   */
  fxMissing?: boolean;
  previousClose: string | null;
  dayChange: string | null;
  dayChangePct: string | null;
  /**
   * The instrument's price change since the last close before 1 January, split adjusted, in its
   * own currency, as a percent (decimal string, "25" = +25%), the same unit and serialization as
   * `dayChangePct`. A price move, the same for every depot, not the holder's return. The end
   * price is split adjusted at the day it belongs to (a close carried forward keeps its own
   * date; a live quote counts as today). Null, never 0, when it cannot be measured: no close
   * before 1 January (first priced during the year), the row is `valuedAtCost` or `fxMissing`, a
   * stale end price, a live quote with a split after the last stored close, or the move fails
   * the period sanity gate.
   */
  ytdChangePct: string | null;
  /**
   * The day (YYYY-MM-DD) of the market price the row is valued at (a stored close's date, else
   * the live quote's day); null for a row valued at cost, without an FX rate, or with an undated
   * price. Only `/portfolios/:id/summary` carries it.
   */
  priceAsOf?: string | null;
  instrument: InstrumentMeta | null;
  /** Standing open FIFO lots (oldest first); undefined when the API didn't attach them. */
  lots?: LotView[];
  /**
   * Recent daily closes (oldest→newest, instrument currency) for the mobile holdings
   * sparkline. Populated by the route layer from the `prices` table, not by
   * `summarizePortfolio` — same attach-after-valuing pattern as `lots`. Undefined or a
   * <2-length array when there isn't enough stored history to draw a line.
   */
  sparkline?: number[];
}

/**
 * The one gain story (audit G2): the fields every gain figure is built from, each with
 * its own basis. Decimal strings in `displayCurrency`. Mirrors `GainSummary` in
 * `@portfolio/core`; computed once server-side from the valuation + contribution stats.
 */
export interface GainSummary {
  displayCurrency: string;
  /** Boundary the value / net-contributed pair sits on; "mixed" for an aggregate whose portfolios differ. */
  boundary: "inside" | "outside" | "mixed";
  /** What the scope is worth now (net worth; cash included only for cash-inside portfolios). */
  value: string;
  /** Cost basis of the holdings still open — the "vs cost of holdings" basis. */
  costOfOpen: string;
  /** Net external capital that crossed the boundary — the "vs net contributed" basis. */
  netContributed: string;
  /** Market value of open holdings minus `costOfOpen` (holdings valued at cost add 0). */
  unrealized: string;
  /** Gains locked in by sells. */
  realized: string;
  /** Dividends, coupons and interest received. */
  income: string;
}

export interface PortfolioSummary {
  displayCurrency: string;
  holdings: HoldingValuation[];
  cash: Record<string, string>;
  /** Whether `cash` is meaningful (inside the boundary + funding recorded). When false,
   * `cash` is empty and excluded from net worth — UI shows "not tracked" vs a real 0. */
  cashTracked: boolean;
  /** `cash` converted into `displayCurrency`, keyed by the balance's own currency — what
   * net worth sums. A currency with no FX rate is absent (listed in `fxMissingCurrencies`). */
  cashDisplay: Record<string, string>;
  /** Native cash outside the boundary (shown as idle, never part of net worth); `{}` unless
   * `cashCounted` is false and a cash-account movement is recorded. */
  idleCash?: Record<string, string>;
  /** `idleCash` converted into `displayCurrency`; a currency with no FX rate is absent. */
  idleCashDisplay?: Record<string, string>;
  netWorth: string;
  totalCost: string;
  totalMarketValue: string;
  totalUnrealizedPnL: string;
  totalRealizedPnL: string;
  /** Outstanding loan liabilities in the display currency (already netted from netWorth). */
  totalLiabilities: string;
  totalIncome: string;
  totalDayChange: string;
  /** Wealth denominated in each currency (display-currency magnitudes). */
  exposureByCurrency: Record<string, string>;
  /**
   * Currencies with no known FX rate into the display currency (audit B2); amounts in
   * them are excluded from the totals above. Empty/absent when every rate resolved.
   */
  fxMissingCurrencies?: string[];
  /** Allocation breakdown across asset class, currency, region, sector + concentration. */
  allocation?: AllocationBreakdown;
  /**
   * Per-dimension drift vs. user targets.
   * Keys are dimension names ('asset_class', 'currency', 'region', 'sector');
   * only dimensions where the user has saved targets are included.
   * Absent when the user has no targets for this scope.
   */
  drift?: Record<string, DriftRow[]>;
  /** The single {@link GainSummary} for this scope (audit G2). */
  gain?: GainSummary;
  /** This depot's last update (ISO), see {@link NetWorthPortfolio.lastUpdatedAt}. */
  lastUpdatedAt?: string | null;
}

export interface PortfolioPerformance {
  /** Money-weighted annualised return (XIRR), or null when undefined. */
  xirr: number | null;
  netWorth: string;
  asOf: string;
}

/**
 * A holding row of one {@link NetWorthPortfolio}: no `instrument` or `sparkline` (join on
 * `instrumentId` with the merged `NetWorth.holdings`, which carry them) and no
 * `valuedAtCostPartial` / `costCurrencyMixed` (merged rows only).
 */
type MergedOnlyKey = "valuedAtCostPartial" | "costCurrencyMixed";

export type DepotHolding = Omit<HoldingValuation, "instrument" | "sparkline" | MergedOnlyKey>;

/**
 * One portfolio of {@link NetWorth.byPortfolio}: that depot's own valuation in the response's
 * display currency, unmerged (#1316). Rows carry `valuedAtCost` / `fxMissing` exactly as the
 * portfolio summary does (an `fxMissing` row has null display values and is out of this depot's
 * totals).
 */
export interface NetWorthPortfolio {
  portfolioId: string;
  name: string;
  accountHolderId: string | null;
  country: string | null;
  cashCounted: boolean;
  /**
   * The newest of the depot's latest confirmed, not future-dated transaction and its broker's
   * last sync (ISO); null with neither.
   */
  lastUpdatedAt: string | null;
  netWorth: string;
  totalMarketValue: string;
  totalUnrealizedPnL: string;
  totalDayChange: string;
  /** This depot's cash in the display currency; a currency with no FX rate is absent. */
  cashDisplay: Record<string, string>;
  /** Native idle cash outside this depot's boundary; `{}` unless `cashCounted` is false and tracked. */
  idleCash: Record<string, string>;
  /** This depot's idle cash in the display currency; a currency with no FX rate is absent. */
  idleCashDisplay: Record<string, string>;
  holdings: DepotHolding[];
}

/** Per-instrument list of portfolio ids that currently hold an open quantity. */
export interface HoldingsIndex {
  byInstrument: Record<string, string[]>;
}

/** One depot's quantity of an instrument on a date (`GET /holdings/as-of`). */
export interface HoldingsAsOf {
  positions: { portfolioId: string; quantity: string }[];
}

/** Net worth aggregated across all of a user's portfolios. */
export interface NetWorth {
  displayCurrency: string;
  /** Merged across depots: one row per instrument. Per-depot rows are in `byPortfolio`. */
  holdings: HoldingValuation[];
  /**
   * Every portfolio in scope (all, or the requested holder's), unmerged (#1316). `/networth`
   * always sends it; optional because the web also shapes one portfolio's summary as a
   * `NetWorth`, which has no per-depot split.
   */
  byPortfolio?: NetWorthPortfolio[];
  /** Only on one portfolio's summary shaped as `NetWorth`; `/networth` itself sends none. */
  lastUpdatedAt?: string | null;
  cash: Record<string, string>;
  /** Whether `cash` is meaningful (at least one portfolio tracks cash). When false,
   * `cash` is empty and excluded from net worth — UI shows "not tracked" vs a real 0. */
  cashTracked: boolean;
  /** `cash` converted into `displayCurrency`, keyed by the balance's own currency — what
   * net worth sums. A currency with no FX rate is absent (listed in `fxMissingCurrencies`). */
  cashDisplay: Record<string, string>;
  /** Native cash outside the boundary (shown as idle, never part of net worth); `{}` unless
   * `cashCounted` is false and a cash-account movement is recorded. */
  idleCash?: Record<string, string>;
  /** `idleCash` converted into `displayCurrency`; a currency with no FX rate is absent. */
  idleCashDisplay?: Record<string, string>;
  netWorth: string;
  totalCost: string;
  totalMarketValue: string;
  totalUnrealizedPnL: string;
  totalRealizedPnL: string;
  /** Outstanding loan liabilities in the display currency (already netted from netWorth). */
  totalLiabilities: string;
  totalIncome: string;
  totalDayChange: string;
  /** Wealth denominated in each currency (display-currency magnitudes). */
  exposureByCurrency: Record<string, string>;
  /**
   * Currencies with no known FX rate into the display currency (audit B2); amounts in
   * them are excluded from the totals above. Empty/absent when every rate resolved.
   */
  fxMissingCurrencies?: string[];
  /** Allocation breakdown across asset class, currency, region, sector + concentration. */
  allocation?: AllocationBreakdown;
  /**
   * Per-dimension drift vs. user targets. Same structure as `PortfolioSummary.drift`.
   * Keys are dimension names; only dimensions with saved targets are present.
   */
  drift?: Record<string, DriftRow[]>;
  /** The single {@link GainSummary} for this scope (audit G2). */
  gain?: GainSummary;
  xirr: number | null;
  /** Period-scoped XIRR (ytd / 1y / 5y). Null when period is "max" or no snapshot data. */
  periodXirr?: number | null;
  /** Period P&L in display currency (string decimal). Null for "max" or no snapshot data. */
  periodPnL?: string | null;
  /** Period P&L as a fraction (e.g. 0.12 = 12%). Null for "max" or no snapshot data. */
  periodPnLPct?: string | null;
  /** The active period: "ytd" | "1y" | "5y" | "max". */
  period?: string;
  portfolioCount: number;
  asOf: string;
}
