import type { BondCouponRateSchedule, TaxComponents } from "@portfolio/schema";

export interface Portfolio {
  id: string;
  userId: string;
  name: string;
  baseCurrency: string;
  /** The person this portfolio belongs to, or null when unassigned. */
  accountHolderId: string | null;
  /** Display position among the holder's depots (0-based). Display only. */
  sortOrder: number;
  /** "standard" | "child". Derived: "child" iff the linked holder is type "child". */
  portfolioType: "standard" | "child";
  /** Beneficiary birth year, derived from the linked holder, or null. */
  birthYear: number | null;
  /** Brokerage/custodian the portfolio is held at (free text), or null. */
  brokerage: string | null;
  /** Name of the person the portfolio belongs to, derived from the linked holder, or null. */
  accountHolder: string | null;
  /** Brokerage/bank account number used for screenshot auto-detect, or null. */
  accountNumber: string | null;
  /** IBAN, matched alongside accountNumber for import auto-detect, or null. */
  iban: string | null;
  /** Whether cash is inside this portfolio's investment boundary. `true` = savings/
   * deposit account (contribution = net external cash, net worth includes cash);
   * `false` = mixed/invest-only (contribution = net invested capital, cash excluded). */
  cashCounted: boolean;
  /** When true, the negative-cash data-integrity guard is suppressed for this portfolio —
   *  for accounts where a buy routinely posts before its funding deposit clears. */
  allowNegativeCash: boolean;
  /** Opt-in per-portfolio source-document retention (issue #231). When false (default),
   * uploaded PDFs/screenshots are parsed in memory and never persisted (privacy-by-default).
   * When true, the source file is kept after import confirmation. */
  documentRetention: boolean;
  /** Per-depot Freistellungsauftrag (FSA) allocation in EUR (decimal string), or null when
   *  no FSA has been submitted for this depot. The holder's taxAllowanceAnnual cap must not
   *  be exceeded in aggregate across all the holder's portfolios. */
  taxAllowanceAnnual: string | null;
  /** User-stated annual interest rate on the depot's cash, in percent. A label only. */
  cashInterestRatePct: string | null;
  /** Where the account is held (ISO 3166-1 alpha-2, e.g. "ID"), or null when unset. Under the
   *  Indonesian tax regime it decides whether cash interest is domestic (20% final) or foreign
   *  income; unset falls back to the currency (IDR = domestic). */
  country: string | null;
  /** Crypto platform for the Indonesian sales tax: "domestic", "foreign", or null.
   *  Null uses the domestic rate only when `country` is ID; otherwise crypto sales are
   *  not estimated. No per-sale override. */
  cryptoTaxVenue: "domestic" | "foreign" | null;
  /** Number of transactions in the portfolio. Populated only by the list endpoint
   *  (GET /portfolios) — used by the delete-confirm UI; omitted on create/edit responses. */
  transactionCount?: number;
  /** Per-source transaction counts in the portfolio. Populated only by the list endpoint
   *  (GET /portfolios); omitted on create/edit responses. */
  sourceCounts?: Record<TxSource, number>;
  /** UTC date (YYYY-MM-DD) of the earliest confirmed transaction, or null for a depot without
   *  one. Derived on read. Populated only by GET /portfolios. */
  firstTransactionDate?: string | null;
  /** False for a depot with no confirmed transaction, or whose confirmed instrument rows are
   *  all gold; true otherwise. Derived on read. Populated only by GET /portfolios. */
  annualTaxReportExpected?: boolean;
}

/** Transaction provenance stored on each `transactions.source` row (`txSourceEnum`). */
export type TxSource = "screenshot" | "csv" | "manual" | "pytr" | "pdf" | "ibkr";

/** Presentation metadata for an instrument; `null` on cash (instrument-less) rows. */
export interface InstrumentMeta {
  symbol: string;
  name: string;
  /** Clean human-readable name (e.g. "Apple Inc.") from provider enrichment; null until
   *  resolved. Presentation should prefer `displayName ?? name`. */
  displayName: string | null;
  assetClass: string;
  unit: string;
  /** Exchange/venue (IDX, XETRA, XAU, …). Used for region breakdown in allocation analytics. */
  market: string;
  /** GICS-style sector populated by the sector-enrichment job; null until enriched. */
  sector: string | null;
  /** Per-sector weights for ETFs (GICS-style sector name → fraction 0–1). Null for non-ETFs. */
  sectorWeights: Record<string, number> | null;
  /** Per-country weights for ETFs (country name → fraction 0–1). Null for non-ETFs. */
  countryWeights: Record<string, number> | null;
  /** Country of incorporation for single-name equities; null until enriched. */
  country: string | null;
  /** GICS industry (sub-sector) for single-name equities; null until enriched. */
  industry: string | null;
}

/** A single slice in an allocation breakdown (one category in one dimension). */
export interface AllocationSlice {
  /** Canonical category key (asset-class name, currency code, region name, sector name, …). */
  key: string;
  /** Value in the display currency (decimal string). */
  value: string;
  /** Percentage of total, 0–100, rounded to 4 dp. */
  pct: number;
}

/** An individual holding ranked by portfolio weight. */
export interface AllocationTopHolding {
  instrumentId: string;
  name?: string;
  assetClass?: string;
  /** Market value in the display currency (decimal string). */
  value: string;
  /** Percentage of total, 0–100. */
  pct: number;
}

/** HHI-based concentration summary. */
export interface ConcentrationInfo {
  /** Herfindahl-Hirschman Index, 0–10 000. */
  hhi: number;
  top1Pct: number;
  top5Pct: number;
  label: "diversified" | "moderate" | "concentrated";
}

/**
 * Full allocation breakdown across four dimensions + concentration analytics.
 * All monetary values are in the portfolio's display currency (decimal strings).
 */
export interface AllocationBreakdown {
  byAssetClass: AllocationSlice[];
  byCurrency: AllocationSlice[];
  byRegion: AllocationSlice[];
  byCountry: AllocationSlice[];
  bySector: AllocationSlice[];
  byIndustry: AllocationSlice[];
  topHoldings: AllocationTopHolding[];
  concentration: ConcentrationInfo;
}

// --- Rebalancing / drift types -------------------------------------------

/** A user-defined target weight for one allocation dimension slice. */
export interface TargetWeight {
  key: string;
  targetPct: number;
}

/** Actual vs. target drift for one allocation slice. */
export interface DriftRow {
  key: string;
  label?: string;
  targetPct: number;
  actualPct: number;
  /** Signed drift in pp: `actualPct − targetPct`. Positive = over target. */
  driftPct: number;
  actualValue: string;
  status: "over" | "under" | "on_target";
}

/** A recommended trade action to move toward target allocation. */
export interface TradeAction {
  key: string;
  label?: string;
  /** Absolute value in the display currency (always positive). */
  deltaValue: string;
  side: "buy" | "sell";
}

/** Response of `GET /networth/rebalancing` and `GET /portfolios/:id/rebalancing`. */
export interface RebalancingPlan {
  dimension: "asset_class" | "currency" | "region" | "sector";
  /** Currency of every amount below (decimal strings). */
  displayCurrency: string;
  /** The what-if amount echoed back (decimal string, display currency). */
  newCash: string;
  targets: TargetWeight[];
  drift: DriftRow[];
  /** Buy-only split of `newCash` across under-target buckets, proportional to their targets. */
  trades: TradeAction[];
  /** Currencies excluded from the figures for lack of an FX rate (added by the API). */
  fxMissingCurrencies?: string[];
}

export interface Instrument {
  id: string;
  isin: string | null;
  wkn: string | null;
  symbol: string;
  market: string;
  assetClass: string;
  unit: string;
  currency: string;
  name: string;
  /** Provider-enriched presentation name (e.g. "Apple Inc."); null until resolved by the
   *  sector-enrichment job. When present, prefer `displayName ?? name` for any user-facing
   *  label — `name` is the raw broker/import string and may not be human-readable. */
  displayName?: string | null;
  /** Bond-specific fields (null for non-bonds) — already present on the API row,
   *  surfaced here for the instrument detail page's "upcoming income" line.
   *  `faceValue` is the PER-UNIT nominal; `couponRate` is a fraction (0.0635), not
   *  a percent. */
  faceValue?: string | null;
  couponRate?: string | null;
  couponSchedule?: string | null;
  /** Floating-rate coupon schedule (SBR/ST-style bonds). When present it OVERRIDES
   *  `couponRate` for the dates its periods cover; `couponRate` stays the fallback.
   *  `couponSchedule` is the PAYMENT frequency — a separate axis from the rate
   *  schedule's reset periods. */
  couponRateSchedule?: BondCouponRateSchedule | null;
  maturityDate?: string | null;
  /** User-maintained current price (absolute, per-unit, instrument currency) — the
   *  substitute for a live market-data provider on asset classes none serve. Overrides
   *  the bond par fallback when set; `manualPriceAt` is its as-of timestamp. */
  manualPrice?: string | null;
  manualPriceAt?: string | null;
  /** Teilfreistellung override as a fraction (0.30 = 30%); null/absent = asset-class default. */
  partialExemptionRate?: string | null;
}

/** An instrument result from the global search — extends the catalog record with
 *  an `owned` flag indicating whether the authenticated user holds or has transacted
 *  this instrument (owned results sort first in the response). */
export interface SearchInstrumentResult extends Instrument {
  sector: string | null;
  owned: boolean;
}

/** A transaction result from the global search — a minimal display record
 *  matched by description or tags, enriched with instrument name/symbol. */
export interface SearchTransactionResult {
  id: string;
  portfolioId: string;
  portfolioName: string | null;
  type: string;
  currency: string;
  executedAt: string;
  description: string | null;
  tags: string[] | null;
  instrument: { symbol: string; name: string } | null;
}

/** Aggregated payload returned by `GET /search`. */
export interface GlobalSearchResult {
  instruments: SearchInstrumentResult[];
  transactions: SearchTransactionResult[];
}

/** A market-data discovery match used to prefill the manual-entry form. */
export interface InstrumentSearchResult {
  symbol: string;
  name: string;
  market: string;
  assetClass: string;
  currency: string;
  isin?: string;
  wkn?: string;
  source: string;
}

/** A selectable gold buyback source (Antam, Galeri24, …) mapped to its routing market. */
export interface GoldSource {
  market: string;
  label: string;
}

export interface CorporateAction {
  id: string;
  instrumentId: string;
  type: string;
  ratio: string;
  exDate: string;
  terms: string | null;
}

export interface Candle {
  date: string; // YYYY-MM-DD
  close: string;
  /** Native quote currency; absent for gold/crypto whose currency is encoded in the symbol pair. */
  currency?: string;
}

/**
 * Fundamental/valuation data for the instrument detail view (market cap, PE, EPS,
 * dividend yield, 52-week range, analyst recommendations, revenue-vs-earnings, next
 * earnings date, …). Mirrors `InstrumentFundamentals` in `@portfolio/market-data`.
 * Monetary fields are decimal strings carrying `currency`'s denomination; equities get
 * the full set, ETFs a reduced set (no PE/EPS/analyst fields).
 */
export interface InstrumentFundamentals {
  currency: string;
  asOf: string;
  marketCap?: string | null;
  trailingPE?: number | null;
  forwardPE?: number | null;
  trailingEps?: string | null;
  dividendYield?: number | null; // fraction 0–1
  dividendRate?: string | null;
  beta?: number | null;
  fiftyTwoWeekLow?: string | null;
  fiftyTwoWeekHigh?: string | null;
  previousClose?: string | null;
  dayLow?: string | null;
  dayHigh?: string | null;
  volume?: number | null;
  averageVolume?: number | null;
  expenseRatio?: number | null; // fraction 0–1, ETFs
  targetMeanPrice?: string | null;
  recommendationKey?: string | null;
  numberOfAnalystOpinions?: number | null;
  analystTrend?: {
    strongBuy: number;
    buy: number;
    hold: number;
    sell: number;
    strongSell: number;
  } | null;
  earningsDate?: string | null; // YYYY-MM-DD
  exDividendDate?: string | null; // YYYY-MM-DD
  financials?: Array<{ year: number; revenue: string; earnings: string }> | null;
  /** Currency of `financials[]` figures — can differ from `currency` (e.g. a GBp-quoted
   *  line whose income statement is reported in USD or EUR). Falls back to `currency`. */
  financialCurrency?: string | null;
  /** Trailing quarterly EPS: analyst estimate vs. reported actual (#603). Sourced from
   *  Yahoo `earnings.earningsChart.quarterly[]` (~4 quarters typical). Plain numbers
   *  (EPS is per-share, not money). Null when the provider exposes no earningsChart. */
  epsHistory?: {
    quarters: Array<{
      period: string;
      actual: number | null;
      estimate: number | null;
    }>;
    currentQuarterEstimate: number | null;
  } | null;
  /** Link to the instrument's page on the provider's site (e.g. Yahoo Finance). */
  externalUrl?: string | null;
}

export interface QuoteRef {
  symbol: string;
  market: string;
  assetClass: string;
  currency: string;
}

export interface Quote extends QuoteRef {
  price: string;
  asOf: string;
}

/** A single source-provenance record for a transaction (#230).
 * One row per import/upload that contributed data; multiple rows appear for split orders. */
export interface SourceSummary {
  id: string;
  sourceType: string;
  externalId: string | null;
  orderRef: string | null;
  /** documentId links to the stored PDF that produced this source row (null when no PDF was retained). */
  documentId: string | null;
  /** Per-component tax breakdown from the settlement PDF (null for CSV/timeline sources). */
  taxComponents: TaxComponents | null;
  createdAt: string;
  /** Human-readable display name for the document this row resolves to (null when none is
   * retained) — synthesized to match the actual download filename, not the literal stored name. */
  filename: string | null;
  /** True when a document can be downloaded for this row (own documentId or import-linked doc). */
  hasDocument: boolean;
}
