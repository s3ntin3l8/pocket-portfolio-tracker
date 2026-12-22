import type {
  PortfolioInput,
  TransactionInput,
  MergerInput,
  InstrumentInput,
  CorporateActionInput,
  ParsedTransaction,
  ParsedGoldContract,
  ImportIssue,
  TaxComponents,
  UserUpdate,
  ApiTokenCreate,
  ProviderSettingUpdate,
  ProviderCredentialInput,
  AiTask,
  AiTaskUpdate,
  AiProviderUpdate,
  ProposeTransactionsBody,
  ProposeTransactionsResult,
  ImportStrategy,
  ImportSettingsUpdate,
  StorageSettingsUpdate,
  StorageSecretInput,
  DocumentCategory,
  BondCouponRateSchedule,
} from "@portfolio/schema";

import {
  netWorthResponseSchema,
  holdingsIndexResponseSchema,
  taxYearSummaryResponseSchema,
  feesResponseSchema,
  yearLedgerResponseSchema,
  adminJobRunsResponseSchema,
  portfolioSummaryResponseSchema,
  paginatedTransactionsResponseSchema,
  paginatedNetworthTransactionsResponseSchema,
} from "@portfolio/schema";

export { LOW_CONFIDENCE_THRESHOLD, transferNeedsCostBasis } from "@portfolio/schema";
export type { BondCouponRateSchedule, BondRatePeriod } from "@portfolio/schema";
export type { ImportIssue, ParsedGoldContract, ProviderCredentialInput } from "@portfolio/schema";
export type { ImportStrategy, ImportSettingsUpdate } from "@portfolio/schema";
export type { StorageSettingsUpdate, StorageSecretInput } from "@portfolio/schema";
export type { DocumentCategory } from "@portfolio/schema";

export interface AdminImportSettingsResponse {
  strategy: ImportStrategy;
}

// --- Response shapes (mirror the API) ------------------------------------

export interface User {
  id: string;
  authSub: string;
  email: string;
  name: string | null;
  displayCurrency: string;
  /** Null until the onboarding flow finishes (or is explicitly skipped). */
  onboardingCompletedAt: string | null;
  /** Derived from the Authentik admin group each request; gates the admin UI. */
  isAdmin: boolean;
}

/** A provider's API consumption against its plan (GET /admin/providers). */
export interface AdminProviderUsage {
  /** `provider` = live from the provider's API; `local` = our own call counter. */
  source: "provider" | "local";
  /** The window the counts cover. */
  window: "minute" | "day" | "month";
  /** Calls/credits used in the window, or null when unknown. */
  used: number | null;
  /** The plan cap for the window, or null when the API doesn't report it. */
  limit: number | null;
  /** When the window resets, ISO timestamp, when known. */
  resetAt?: string;
}

/** A market-data provider's effective config (GET/PATCH /admin/providers). No secrets. */
export interface AdminProvider {
  id: string;
  label: string;
  /** Whether this provider can be used (env key present or DB credential set). */
  configured: boolean;
  enabled: boolean;
  /** Fallback order; lower is tried first. */
  priority: number;
  /** API usage/quota, when available for this provider. */
  usage?: AdminProviderUsage | null;
  /** ISO time until which the circuit breaker skips this provider (quota/rate limit), or null. */
  pausedUntil?: string | null;
  /** Whether an encrypted API key is stored in the DB (overrides the env key). */
  hasKey: boolean;
  /** Masked display of the DB key, e.g. "••••abc1", or null when no DB key is set. */
  keyHint: string | null;
  /** Whether a URL override is stored in the DB (for scraper-fed providers). */
  hasUrl: boolean;
  /**
   * Origin of the key/URL: "db" if an encrypted credential is stored in DB,
   * "env" if only an env var is set (no DB key), null if keyless (always-available providers).
   * Never exposes the key value — presence only.
   */
  keySource: "db" | "env" | null;
}

/** Wrapper returned by GET/PATCH /admin/providers and credential routes. */
export interface AdminProvidersResponse {
  providers: AdminProvider[];
  /** Whether server-side encryption is configured; gates the key-management UI. */
  encryptionEnabled: boolean;
}

/** One entry from GET /admin/audit. */
export interface AdminAuditEntry {
  id: string;
  actorSub: string;
  action: string;
  target: string;
  meta: unknown | null;
  at: string; // ISO timestamp
}

/** One AI provider's connection (GET /admin/ai). Never carries a secret. */
export interface AdminAiConnection {
  id: string; // a registry id, e.g. "claude", "ollama", "openai-compatible"
  label: string;
  /** Ollama and OpenAI-compatible servers are configured by URL, the others by API key. */
  credential: "key" | "url";
  /** Usable: a DB credential or an env key/URL is present. */
  configured: boolean;
  /** Whether an encrypted API key is stored in the DB. */
  hasKey: boolean;
  /** Masked display of the DB key, e.g. "••••abc1", or null. */
  keyHint: string | null;
  /** Whether a URL override is stored in the DB. */
  hasUrl: boolean;
  /** The URL in use (stored override, else env) for URL providers; null otherwise. Not a secret. */
  url: string | null;
  /** A URL provider that also accepts an optional API key (an authenticated OpenAI-compatible server). */
  optionalKey: boolean;
  /** "db" = stored credential, "env" = only an env var, null = nothing set. */
  keySource: "db" | "env" | null;
  /** URL providers: whether the URL points at the operator's own network (data stays local). */
  local: boolean | null;
  /** OpenRouter: allow endpoints that may retain prompts. null = default (deny). */
  allowDataCollection: boolean | null;
}

/** The provider + model one AI task uses. */
export interface AdminAiTask {
  task: "vision" | "chat";
  provider: string | null; // null = off
  model: string | null;
  /** Claude only. */
  effort: string | null;
  /** The task can run now: provider set, configured, model present. */
  usable: boolean;
}

/** GET/PATCH /admin/ai and the credential routes. */
export interface AdminAiResponse {
  connections: AdminAiConnection[];
  tasks: AdminAiTask[];
  /** Whether server-side encryption is configured; gates saving a key/URL. */
  encryptionEnabled: boolean;
}

/** One entry of GET /admin/ai/providers/:id/models. A null capability = the API doesn't say. */
export interface AdminAiModel {
  id: string;
  label: string;
  vision: boolean | null;
  tools: boolean | null;
}

export interface AdminAiModelsResponse {
  models: AdminAiModel[];
  /** The provider's error (bad key, unreachable); the models list is then empty. */
  error?: string;
}

/** Row in the DB statistics table breakdown. */
export interface AdminStatsTable {
  name: string;
  /** Estimated live row count (pg_stat_user_tables.n_live_tup). Exact after ANALYZE. */
  rows: number | null;
  /** Table + index + toast size in bytes (pg_total_relation_size). */
  sizeBytes: number | null;
}

/** One background job as returned by GET /admin/jobs. */
export interface AdminJob {
  name: string;
  label: string;
  description: string;
  /** cron expression, or null for on-demand queues. */
  cron: string | null;
  /** ISO timestamp of the most recent completed or failed run, null = never run. */
  lastRunAt: string | null;
  /** Status of the last run, null = never run. */
  lastStatus: "completed" | "failed" | null;
  /** Next scheduled run from the cron (UTC), null when it does not parse. Optional only for
   *  responses that predate it. */
  nextRunAt?: string | null;
  /** Whether this job supports a force flag that bypasses caches/stale checks. */
  supportsForce?: boolean;
  /**
   * In-flight work for this queue right now, so an operator can tell a long-running
   * trigger apart from one that silently failed. 0 when idle.
   *
   * The set of states counted varies by queue type (#748):
   *   - cron-only queues (`refresh-prices`, `intraday-snapshot`, …): only `active`
   *     and `retry` — `created` rows are just queue backlog waiting for the next
   *     worker tick and would over-report depth as active work
   *   - user-triggerable queues (`backfill-stale-history`) and fan-out children
   *     (`backfill-portfolio`): `active` + `retry` + `created` — a freshly
   *     triggered job that hasn't started yet IS a meaningful in-flight signal
   */
  inProgress?: number;
  /**
   * Fan-out progress for a job that dispatches per-portfolio work onto a separate queue
   * (currently only backfill-stale-history, onto backfill-portfolio) — active + queued
   * count on that queue. Absent for jobs with no fan-out.
   */
  fanOutRemaining?: number;
}

/** Response from GET /admin/jobs. */
export interface AdminJobsResponse {
  /** false when pg-boss is not running (PGlite / test env). */
  schedulerAvailable: boolean;
  jobs: AdminJob[];
}

/** One run of a job in GET /admin/jobs/runs (docs/admin-jobs.md). */
export interface AdminJobRun {
  id: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  /** `manual`: an Admin trigger; `scheduled`: matched to a cron slot; `other`: another path. */
  trigger: "scheduled" | "manual" | "other";
  /** Failed runs: the error message, secrets scrubbed, at most 300 characters. */
  error: string | null;
}

/** One job's timeline in GET /admin/jobs/runs. */
export interface AdminJobTimeline {
  name: string;
  label: string;
  cron: string;
  /** The schedule's timezone (pg-boss's, UTC unless configured). */
  timezone: string;
  nextRunAt: string | null;
  /** Slots before this are not judged missed (window start, pg-boss's retention, or the
   *  schedule's creation); null when the scheduler is unavailable. */
  missedJudgedFrom: string | null;
  /** Newest first, at most 50 (runs that did not complete first); the rest are in `hourly`. */
  runs: AdminJobRun[];
  runsTruncated: boolean;
  /** Runs beyond the cap, per UTC hour. */
  hourly: { hour: string; count: number; failed: number }[];
  /** Consecutive scheduled slots with no run within their tolerance (min(interval, 15 min)). */
  missed: { from: string; to: string; count: number }[];
  /** The most recent due slot has no run. */
  late: boolean;
  lateSince: string | null;
  /** Scheduled times after now, to the window's end (at most 50). */
  upcoming: string[];
}

/** Response from GET /admin/jobs/runs. */
export interface AdminJobRunsResponse {
  schedulerAvailable: boolean;
  /** The window actually used. */
  window: { from: string; to: string };
  now: string;
  jobs: AdminJobTimeline[];
}

/** Server stats surfaced by GET /admin/stats (see #140). */
export interface AdminStats {
  db: {
    /** Total Postgres database size in bytes. Null when unavailable (PGlite / test). */
    sizeBytes: number | null;
    /** Per-table breakdown (key user-data tables only). Empty under PGlite. */
    tables: AdminStatsTable[];
  };
  objectStorage:
    | { configured: false }
    | {
        configured: true;
        provider?: string;
        objectCount?: number;
        totalBytes?: number;
        /** Free bytes on the underlying filesystem (folder provider only). */
        freeBytes?: number;
        /** Total filesystem capacity (folder provider only). */
        diskTotalBytes?: number;
        /** Error message when the stats fetch failed. */
        error?: string;
      };
}

/** One user as returned by GET /admin/users. */
export interface AdminUser {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
  onboardingCompletedAt: string | null;
  portfolioCount: number;
  transactionCount: number;
  documentCount: number;
  storageBytes: number;
  tokenCount: number;
  /** The stored admin flag. Local-login users take their admin status from it; an OIDC user's
   *  comes from the IdP group, so it is false for them unless set here. */
  isAdmin: boolean;
  /** Signs in with a local password: Set password and the admin switch apply to them. */
  localLogin: boolean;
}

/** POST /admin/users: the new account and its temporary password, returned once. */
export interface AdminCreatedUser {
  id: string;
  email: string;
  isAdmin: boolean;
  tempPassword: string;
}

/** POST /admin/users/:id/set-password: a new temporary password, returned once. */
export interface AdminPasswordReset {
  id: string;
  email: string;
  tempPassword: string;
}

/** Storage provider admin config (GET /admin/storage-providers). */
export interface AdminStorageS3Config {
  endpoint: string;
  endpointSource: "db" | "env";
  region: string;
  regionSource: "db" | "env";
  bucket: string;
  bucketSource: "db" | "env";
  accessKeyId: string;
  accessKeyIdSource: "db" | "env";
  forcePathStyle: boolean;
  forcePathStyleSource: "db" | "env";
  signedUrlTtl: number;
  signedUrlTtlSource: "db" | "env";
  hasSecret: boolean;
  secretHint: string;
  secretSource: "db" | "env";
}

export interface AdminStorageResponse {
  activeProvider: "s3" | "folder";
  activeProviderSource: "db" | "env";
  s3: AdminStorageS3Config;
  folder: {
    path: string;
    pathSource: "db" | "env";
  };
  encryptionEnabled: boolean;
}

export interface AdminStorageTestResult {
  ok: boolean;
  error?: string;
}

/** "self" | "child" | "other". A portfolio whose holder is "child" is a Kinderdepot. */
export type AccountHolderType = "self" | "child" | "other";

/** A person an investment account belongs to. Linked from any number of portfolios so
 * birth year + child-ness are entered once and shared (see issue #207). */
export interface AccountHolder {
  id: string;
  userId: string;
  name: string;
  type: AccountHolderType;
  /** Birth year — powers the "to age 18" forecast for a child. Null if unknown. */
  birthYear: number | null;
  // German tax profile (all optional).
  /** Annual Sparerpauschbetrag (e.g. "1000" for €1,000). Null = not configured. */
  taxAllowanceAnnual: string | null;
  /** Kapitalertragsteuer rate (e.g. "0.25" for 25%). Null = not configured (defaults to 0.25). */
  capitalGainsTaxRate: string | null;
  /** Church-tax surcharge flag. */
  churchTax: boolean | null;
  /** ISO-3166-1 alpha-2 tax residence (e.g. "DE"). Null = not configured. */
  taxResidence: string | null;
  /** Display position among the user's holders (0-based). Display only. */
  sortOrder: number;
  createdAt: string;
}

export interface AccountHolderInput {
  name: string;
  type: AccountHolderType;
  birthYear?: number | null;
  taxAllowanceAnnual?: string | null;
  capitalGainsTaxRate?: string | null;
  churchTax?: boolean | null;
  taxResidence?: string | null;
}

// --- Loss carry-forward types --------------------------------------------

export interface LossCarryforwardEntry {
  pot: "stock" | "general";
  amount: string;
  /** The currency of `amount` (a German loss carry-forward is booked in EUR). */
  currency?: string;
}

export interface LossCarryforwardResponse {
  taxYear: number;
  entries: LossCarryforwardEntry[];
}

// --- Tax optimization types -----------------------------------------------

/** One Verlusttopf's (loss pot's) netting result — see `AllowanceUsage.stockPot`/`generalPot`. */
export interface PotUsage {
  /** Tf-adjusted net gain/loss for this pot this year (decimal string, CAN be negative). */
  netGainLoss: string;
  /** Prior-year loss carry-forward subtracted from netGainLoss (decimal string, never negative). */
  carryForwardApplied: string;
  /** max(0, netGainLoss − carryForwardApplied) — this pot's own contribution to usedYtd. */
  used: string;
}

/** YTD usage of the annual Sparerpauschbetrag (§20 EStG). */
export interface AllowanceUsage {
  year: number;
  /** Annual allowance configured for this holder (decimal string). */
  allowanceAnnual: string;
  /**
   * Tf-adjusted realized gains/losses this year, summed across both pots (decimal string).
   * Symmetric — CAN be negative (a net loss year).
   */
  realizedGainsAdjusted: string;
  /** Dividend/interest/coupon income this year (decimal string, never negative). */
  incomeYtd: string;
  /** Tf-adjusted Vorabpauschale accrued this year (§18(3) InvStG), decimal string, never negative. */
  vorabpauschaleAccrued: string;
  /** Tf-adjusted Vorabpauschale disposal credit realized this year, decimal string, never negative. */
  vorabpauschaleCredited: string;
  /** True when part of `vorabpauschaleAccrued` is an estimate from year-start/end prices
   *  (no broker-booked figure for that fund and year). Absent otherwise. */
  vorabpauschaleEstimated?: boolean;
  /** Aktienverlusttopf — realized stock (assetClass="equity") gains/losses only. */
  stockPot: PotUsage;
  /** Allgemeiner Verlusttopf — fund/bond/derivative gains/losses, dividend/interest/coupon
   *  income, and the Vorabpauschale net. Gold/crypto are excluded from both pots. */
  generalPot: PotUsage;
  /** Total used = stockPot.used + generalPot.used, clamped to [0, allowanceAnnual]. */
  usedYtd: string;
  /**
   * max(0, (stockPot.used + generalPot.used) − allowanceAnnual) — the portion of this
   * year's gains/income that's actually taxable. Use this instead of re-deriving from
   * realizedGainsAdjusted/incomeYtd/usedYtd (no longer simply additive post-two-pot).
   */
  taxableExcess: string;
  /** §32d Abs. 5 credit applied against the tax on `taxableExcess`. Absent on older payloads. */
  foreignTaxCredit?: string;
  /** Tax on `taxableExcess` after `foreignTaxCredit`. Absent: `taxableExcess × taxRate`. */
  estimatedTax?: string;
  /** Remaining allowance (never negative), decimal string. */
  remaining: string;
  /** Effective KapSt rate (decimal string, e.g. "0.25"). */
  taxRate: string;
  /** Estimated tax saved if you use the remaining allowance, decimal string. */
  taxSavingAvailable: string;
  /** Currency of all monetary amounts. */
  currency: string;
  /** Gross projected income for the rest of the year (dividends + coupons), decimal string. "0.00" when not available. */
  forecastIncomeRestOfYear: string;
  /** Projected full-year used = clamp(realized + incomeYtd + forecastIncomeRestOfYear, 0, allowance), decimal string. */
  projectedUsedFullYear: string;
  /** Projected remaining = allowanceAnnual − projectedUsedFullYear (never negative), decimal string. */
  projectedRemaining: string;
  /** Estimated tax saved against the projected remaining = projectedRemaining × taxRate, decimal string. */
  projectedTaxSavingAvailable: string;
}

/** A single harvest suggestion: an open position that could be (partially) realized tax-free. */
export interface HarvestSuggestion {
  instrumentId: string;
  /** Depot (portfolio) this open position is held in. */
  portfolioId: string;
  /** Gross unrealized gain of the full open position (decimal string). */
  unrealizedGross: string;
  /** Teilfreistellung rate applied (decimal string, 0–1). */
  tfRate: string;
  /** Tf-adjusted unrealized gain = gross × (1 − tfRate), decimal string. */
  unrealizedAdjusted: string;
  /** How much gross gain you can realize tax-free given the remaining allowance. */
  harvestableGross: string;
  /** Estimated tax saved if you harvest exactly `harvestableGross`. */
  taxSaving: string;
  /** Instrument metadata (symbol, name, etc.) enriched by the API. */
  instrument: {
    symbol: string;
    name: string;
    assetClass: string;
    market: string;
  } | null;
}

/** Distribution context returned by tax endpoints — shows how the per-person cap
 *  is being used across a holder's depots. */
export interface TaxDistribution {
  /** Currency of the three amounts below — always "EUR": the cap and the per-depot FSA
   *  slices are legal euro amounts, compared with each other as such. (What is netted
   *  against the trade log, `allowanceUsage.allowanceAnnual`, is converted into its
   *  `currency` instead.) Optional only for responses that predate the field. */
  currency?: string;
  /** The holder's per-person Sparerpauschbetrag cap (€1,000 single / €2,000 joint), decimal string. */
  holderAllowanceCap: string;
  /** Sum of all per-depot FSA allocations for this holder, decimal string. */
  totalAllocated: string;
  /** How much of the cap is still unallocated (holderAllowanceCap − totalAllocated, ≥0), decimal string. */
  remainingToDistribute: string;
  /** True when the depots' total allocation exceeds the cap; year-end Anlage KAP will reconcile. */
  overAllocated: boolean;
  /**
   * Every depot of the holder with how much of its own FSA its own bookings have used this
   * year (the bank's view, docs/tax.md "Per-depot FSA usage"). Match rows by `portfolioId`;
   * the order means nothing. On GET /networth/tax the `used` figures do NOT sum to
   * `allowanceUsage.usedYtd` in general: the holder figure nets losses across depots against
   * one cap. On GET /portfolios/:id/tax, `allowanceUsage` is the depot's own usage (in
   * `currency`) and its own row here is the same figure in EUR. Optional only for responses
   * that predate the field.
   */
  depots?: TaxDistributionDepot[];
}

/** One depot's Freistellungsauftrag usage. All amounts are EUR decimal strings, like the rest
 *  of {@link TaxDistribution}. */
export interface TaxDistributionDepot {
  portfolioId: string;
  /** The depot's allocation (`Portfolio.taxAllowanceAnnual`; "0.00" when unset). */
  allocated: string;
  /** How much of it the depot's own gains, income and Vorabpauschale have used: at most
   *  `allocated`. null when there is no EUR rate (EUR is then in `fxMissingCurrencies`). */
  used: string | null;
  /** What the depot's own bookings count beyond its allocation, on which its bank withholds
   *  tax. Above zero means the depot is over its allocation. null without an EUR rate. */
  taxableExcess: string | null;
}

/** Response from GET /portfolios/:id/tax */
export interface PortfolioTaxSummary {
  year: number;
  /** Currencies with no FX rate in this request (audit B2) — e.g. "EUR" when the euro
   *  FSA slice could not be converted into `currency`. */
  fxMissingCurrencies?: string[];
  /** "DE" | "ID" — mirrors userPreferences.taxRegime, default "DE". Set on every response
   *  so the web tier can branch on it without a second round-trip. */
  regime?: "DE" | "ID";
  currency: string;
  /** German `Sparerpauschbetrag` summary (DE-only). Omitted under the ID regime. */
  allowanceUsage?: AllowanceUsage;
  harvestSuggestions: HarvestSuggestion[];
  /**
   * Whether this response applied the holder's seeded loss carry-forward. False for a
   * multi-depot holder — a per-person carry-forward can't be correctly attributed to just
   * one of several depots; see GET /networth/tax for the authoritative combined figure.
   * Always omitted under the ID regime (no carry-forward concept there).
   */
  carryForwardApplied?: boolean;
  /** Distribution context for the holder's full FSA allocation (used by the edit-portfolio modal).
   *  Omitted under the ID regime. */
  holderDistribution?: TaxDistribution;
  /** Teilfreistellung rate per instrumentId, the same map `allowanceUsage`/
   *  `harvestSuggestions` were computed with — lets the frontend Tf-adjust a per-disposal
   *  figure without re-deriving the asset-class-default rate (which could silently
   *  disagree whenever a manual per-instrument override is set on the backend).
   *  Omitted under the ID regime (no Teilfreistellung concept there). */
  tfRatesByInstrument?: Record<string, string>;
  /** Indonesian final-tax payload (ID-only). Omitted under the DE regime. Source of truth:
   *  computed server-side — the web tier does NOT recompute this. */
  indonesianFinalTax?: IndonesianFinalTax;
}

/** Canonical Indonesian final-tax payload shape, shared by {@link PortfolioTaxSummary}
 *  and {@link TaxSummaryHolder}. Exported from `@portfolio/api-client` so consumers can
 *  type `indonesianFinalTax` fields against a known shape. */
export interface IndonesianFinalTax {
  disposals: {
    symbol: string;
    when: string;
    /** Gross sale value (quantity × price, fees excluded). Not the fee-net figure used for gain. */
    proceeds: string;
    tax: string;
    /** "recorded" when every sell in the row carried a withholding, "estimated" when
     *  none did, "mixed" when the day combined both. */
    taxBasis?: "recorded" | "estimated" | "mixed";
    instrumentId?: string | null;
    quantity?: string;
    avgBuyPrice?: string;
    sellPrice?: string;
    lots?: IdDisposalLot[];
  }[];
  totalProceeds: string;
  /** 0.1% of IDX share sales. Crypto is `totalCryptoTax`, not this. */
  totalSalesTax: string;
  /** Crypto sales in the selected year. Empty when the portfolio has no crypto venue. */
  cryptoDisposals: {
    symbol: string;
    instrumentId?: string | null;
    when: string;
    /** Gross sale value, quantity × price, fees excluded. */
    proceeds: string;
    venue: "domestic" | "foreign";
    /** Null only when a withholding was recorded on a date with no statutory rate. */
    rate: string | null;
    tax: string;
    taxBasis: "recorded" | "estimated" | "mixed" | null;
  }[];
  totalCryptoProceeds: string;
  /** Final crypto sales tax. Inside `estimatedTax` and `taxWithheldAtSource`. */
  totalCryptoTax: string;
  /** Gold-bar sales in the selected year. PPh 22, not a final tax. */
  goldDisposals: {
    symbol: string;
    instrumentId?: string | null;
    when: string;
    proceeds: string;
    /** `0.0025` when estimated, null when a recorded withholding was used. */
    rate: string | null;
    tax: string;
    taxBasis: "recorded" | "estimated";
  }[];
  /** Gross of `goldDisposals`. Not inside `estimatedTax`. */
  totalGoldProceeds: string;
  /** PPh 22 on those sales. Not inside `estimatedTax`, `taxWithheldAtSource` or `taxToSelfPay`. */
  totalGoldTax: string;
  /** The year's investment income, one row per (instrument, category). */
  income: IdIncomeRow[];
  /** The same income per category (only categories with income), in display order. */
  incomeByCategory: IdIncomeCategoryTotal[];
  /** Gross Indonesian investment income (foreign income excluded). */
  totalIncomeGross: string;
  /** Final tax on the Indonesian investment income. */
  totalIncomeTax: string;
  totalIncomeNet: string;
  /** Gross foreign-source income: taxed at the marginal rate, NOT in `estimatedTax`. */
  foreignIncomeGross: string;
  /** Foreign tax recorded as withheld on that income (creditable). */
  foreignTaxWithheld: string;
  /** Share sales tax + crypto sales tax + final tax on the Indonesian income. */
  estimatedTax: string;
  /** The part of `estimatedTax` the payer withholds (share sales, crypto sales, bond and bank interest). */
  taxWithheldAtSource: string;
  /** The part the investor pays (domestic dividends, unless reinvested ≥3 years). */
  taxToSelfPay: string;
  /** The self-paid tax, one row per payment with its due date, oldest first. */
  selfPay: IdSelfPayRow[];
  /** Dividends and coupons still expected this year, each with its final tax (current year
   *  only; from the Income forecast, so every row is an estimate). */
  expected?: IdExpectedPayment[];
  byYear: {
    year: number;
    realized: string;
    /** Gross Indonesian investment income. */
    income: string;
    /** Gross foreign-source income (not in `tax`). */
    foreignIncome: string;
    tax: string;
  }[];
}

/** One FIFO buy-lot consumed by an Indonesian-regime disposal (mirrors core's type). */
export interface IdDisposalLot {
  acqDate: string;
  quantity: string;
  buyPrice: string;
  sellPrice: string;
  proceeds: string;
  gain: string;
  holdingDays: number;
  longTerm: boolean;
}

/** How an income row is taxed under the Indonesian regime (see `classifyIdIncome`). */
export type IdIncomeCategory =
  | "domestic_dividend"
  | "bond_interest"
  | "bond_discount"
  | "deposit_interest"
  | "fund_distribution"
  | "foreign";

/** One row of {@link IndonesianFinalTax.income}. */
export interface IdIncomeRow {
  instrumentId?: string | null;
  /** The instrument's symbol; for cash income a readable English label ("Cash interest · EUR"). */
  symbol: string;
  /** Cash income only (no paying instrument): its type and the currency it was paid in. */
  cashSource?: {
    type: "dividend" | "coupon" | "interest";
    currency: string;
    /** The paying portfolio's id; cash rows are split per portfolio. Optional only for
     *  responses that predate the field. */
    portfolioId?: string | null;
  } | null;
  currency: string;
  category: IdIncomeCategory;
  /** The rate applied (decimal string, "0.10"): the category's final rate, "0" when
   *  `exemption` is set; null for foreign income. */
  rate: string | null;
  /** `"small_balance"`: Indonesian bank interest exempt because its portfolio's cash
   *  balance (all currencies, in IDR) was at most Rp7,500,000 just before the payment —
   *  one portfolio treated as one bank. `"negative_discount"`: a bond or sukuk sold
   *  below clean cost; shown, but it does not reduce coupons already booked.
   *  `"reinvested"`: a domestic dividend attested as reinvested in Indonesia for at
   *  least 3 tax years. Counts in the gross, adds no tax. null otherwise. */
  exemption: "small_balance" | "negative_discount" | "reinvested" | null;
  gross: string;
  /** Indonesian final tax; null for foreign income. */
  tax: string | null;
  net: string | null;
  /** True when the payer withholds the tax (bond interest, bond discount, bank interest). */
  withheldAtSource: boolean;
  /** Recorded withholding, the rate applied, or both across the grouped transactions. */
  taxBasis: "recorded" | "estimated" | "mixed" | null;
  /** Foreign income only: foreign tax recorded as withheld. */
  foreignTaxWithheld: string | null;
}

/** One row of {@link IndonesianFinalTax.selfPay}: the tax on one payment the investor pays
 *  themselves (a domestic dividend). */
export interface IdSelfPayRow {
  transactionId: string;
  instrumentId: string | null;
  symbol: string;
  currency: string;
  /** Payment date (YYYY-MM-DD). */
  paidOn: string;
  gross: string;
  tax: string;
  /** The 15th of the month after the payment (YYYY-MM-DD). */
  dueDate: string;
}

/** One row of {@link IndonesianFinalTax.expected}: a dividend or coupon still to come this
 *  year with the final tax it will carry. Always an estimate. */
export interface IdExpectedPayment {
  instrumentId: string;
  symbol: string;
  kind: "dividend" | "coupon";
  /** Expected payment date (YYYY-MM-DD); for a projected dividend the usual month. */
  date: string;
  currency: string;
  category: IdIncomeCategory;
  /** The category's final rate; "0" is "not taxed" (fund distribution); null for foreign income. */
  rate: string | null;
  gross: string;
  /** gross × rate; null for foreign income. */
  tax: string | null;
  /** True when the payer withholds it (bond coupons). */
  withheldAtSource: boolean;
  estimated: true;
}

/** One row of {@link IndonesianFinalTax.incomeByCategory}. */
export interface IdIncomeCategoryTotal {
  category: IdIncomeCategory;
  rate: string | null;
  gross: string;
  /** The part of `gross` that is exempt (rows with an `exemption`). */
  exemptGross: string;
  tax: string | null;
  withheldAtSource: boolean;
}

/** One holder's entry in the GET /networth/tax response. */
export interface TaxSummaryHolder {
  /** Currencies with no FX rate in this request (audit B2) — e.g. "EUR" when the euro
   *  allowance could not be converted into `currency` (it is then 0). Carried per entry
   *  because `/networth/tax` answers with an array. Absent on older responses. */
  fxMissingCurrencies?: string[];
  holder: {
    id: string;
    name: string;
    /** Per-person Sparerpauschbetrag cap (€1,000 / €2,000 jointly assessed). */
    taxAllowanceAnnual: string | null;
    capitalGainsTaxRate: string | null;
    churchTax: boolean | null;
    taxResidence: string | null;
  };
  year: number;
  currency: string;
  /**
   * German `Sparerpauschbetrag` summary (DE-only). Omitted under the ID regime.
   * Always present at the route level when called via GET /networth/tax because the
   * caller filters out holders with no FSA allocation — but optional at the type level
   * so the same shape can carry an ID payload.
   */
  allowanceUsage?: AllowanceUsage;
  harvestSuggestions: HarvestSuggestion[];
  /** Always true here — this route aggregates every depot for the holder. Omitted under ID. */
  carryForwardApplied?: boolean;
  /** Distribution summary across this holder's depots. Omitted under ID. */
  distribution?: TaxDistribution;
  /** See {@link PortfolioTaxSummary.tfRatesByInstrument}'s doc comment. Omitted under ID. */
  tfRatesByInstrument?: Record<string, string>;
  /** Indonesian final-tax breakdown (ID-only). Omitted under DE. */
  indonesianFinalTax?: IndonesianFinalTax;
}

/** Gains and losses of one pot's disposals: a sale (its FIFO legs summed) is either a gain
 *  or a loss. `losses` is a positive magnitude; `net = gains − losses`. Decimal strings. */
export interface TaxGainsLosses {
  gains: string;
  losses: string;
  net: string;
}

/** Foreign withholding totals (§32d Abs. 5 EStG), decimal strings. */
export interface ForeignTaxTotals {
  withheld: string;
  /** After the 25% cap per income row, before the year cap. */
  creditableBeforeCap: string;
  /** Applied against the German tax: `allowanceUsage.foreignTaxCredit`. */
  credited: string;
  /** `withheld − credited`. */
  notCreditable: string;
}

/**
 * The German figures for one holder's tax year (docs/tax.md "Year summary"). Every amount is a
 * decimal string in `currency` (the display currency, not necessarily EUR), rounded to the cent.
 */
export interface TaxYearSummary {
  year: number;
  currency: string;
  /** Honest limits: settings and Teilfreistellung rates as of today, FX at today's rate. */
  basis: {
    holderSettings: "current";
    partialExemptionRates: "current";
    fxRate: "today";
  };
  disposals: {
    /** Aktien (shares). */
    stock: { gross: TaxGainsLosses; afterPartialExemption: TaxGainsLosses };
    /** Funds, bonds and everything else in the general pot. */
    general: { gross: TaxGainsLosses; afterPartialExemption: TaxGainsLosses };
  };
  /** Teilfreistellung as amounts: what was exempted, signed (a loss's exempt part is negative). */
  partialExemption: {
    total: string;
    byInstrument: {
      instrumentId: string;
      rate: string;
      disposals: string;
      income: string;
      vorabpauschale: string;
      total: string;
    }[];
  };
  /** Gross income by kind (net received + withholding); a fund's dividend is a distribution. */
  income: {
    dividends: string;
    distributions: string;
    interest: string;
    coupons: string;
    totalGross: string;
    totalAfterPartialExemption: string;
  };
  vorabpauschale: {
    /** Booked by the broker. */
    booked: string;
    /** Estimated from year-start and year-end prices (no broker figure). */
    estimated: string;
    /** Disposal credit for units sold. */
    credited: string;
    net: string;
    netAfterPartialExemption: string;
  };
  /** The pots `allowanceUsage` nets: `net` equals its `netGainLoss`. */
  pots: {
    stock: { net: string; carryForwardApplied: string; used: string };
    general: { net: string; carryForwardApplied: string; used: string };
  };
  /** Tax withheld in the year: itemised where a source document has it, else not itemised. */
  withheld: {
    kapitalertragsteuer: string;
    solidaritaetszuschlag: string;
    kirchensteuer: string;
    quellensteuer: string;
    notItemised: string;
    total: string;
    /** How many transactions withheld tax with / without a breakdown. */
    transactions: { itemised: number; notItemised: number };
    /** The transactions behind each kind; open them with the transaction list's `ids`. */
    transactionIds: Record<
      | "kapitalertragsteuer"
      | "solidaritaetszuschlag"
      | "kirchensteuer"
      | "quellensteuer"
      | "notItemised",
      string[]
    >;
  };
  foreignTax: ForeignTaxTotals & {
    /** Per source country (ISO alpha-2); `country: null` is the unknown bucket, last. Each
     *  lists the income transactions behind it. */
    byCountry: (ForeignTaxTotals & { country: string | null; transactionIds: string[] })[];
    /** Foreign tax the bank already credited during the year: not derivable from the data. */
    bankCredited: { status: "unavailable"; reason: "not_in_source_documents" };
  };
  /** `allowanceUsage.estimatedTax` split into its parts; null parts with a reason when the
   *  holder entered their own rate. */
  estimatedTax: {
    total: string;
    abgeltungsteuer: string | null;
    solidaritaetszuschlag: string | null;
    kirchensteuer: string | null;
    split: "statutory" | "church_tax" | null;
    splitUnavailable: "custom_rate" | null;
  };
  withheldVsEstimated: {
    germanTaxWithheld: string;
    estimatedTax: string;
    /** `estimatedTax − germanTaxWithheld`. */
    difference: string;
    /** True when unsplit withheld tax (no breakdown) is counted as German tax. */
    includesNotItemised: boolean;
  };
  /** The figures a filer needs, named by meaning (Anlage KAP mapping in docs/tax.md). */
  filing: {
    capitalIncome: string;
    stockGains: string;
    lossesExcludingStocks: string;
    stockLosses: string;
    allowanceUsed: string;
    kapitalertragsteuer: string;
    solidaritaetszuschlag: string;
    kirchensteuer: string;
    foreignTaxCreditable: string;
  };
}

/** A holder on the year summary: id and tax settings only (no name). */
export interface TaxYearSummaryHolder {
  id: string;
  taxAllowanceAnnual: string | null;
  capitalGainsTaxRate: string | null;
  churchTax: boolean | null;
  taxResidence: string | null;
}

/** One holder's entry in GET /networth/tax/summary. */
export type TaxYearSummaryEntry =
  | {
      regime: "DE";
      holder: TaxYearSummaryHolder;
      year: number;
      currency: string;
      /** Identical to GET /networth/tax's. */
      allowanceUsage: Pick<
        AllowanceUsage,
        | "usedYtd"
        | "remaining"
        | "allowanceAnnual"
        | "taxableExcess"
        | "foreignTaxCredit"
        | "estimatedTax"
        | "taxRate"
        | "currency"
      > &
        Partial<AllowanceUsage>;
      carryForwardApplied: boolean;
      distribution: TaxDistribution;
      summary: TaxYearSummary;
      fxMissingCurrencies: string[];
    }
  | {
      regime: "ID";
      holder: TaxYearSummaryHolder;
      year: number;
      currency: string;
      summary: null;
      summaryUnavailable: "regime_not_de";
      fxMissingCurrencies: string[];
    };

/** Costs of one kind (docs/fees.md), decimal strings. Tax is not a cost here. */
export interface FeeTotals {
  /** Fees on buys and sells. */
  order: string;
  /** Fees on savings-plan executions (`savings_plan` rows, or buys linked to a plan). */
  savingsPlan: string;
  /** Standalone `fee` rows that are not loan legs (custody, account). */
  account: string;
  /** Loan financing: admin/discount fee legs and the margin in each repayment. */
  financing: string;
  /** Fees booked on any other row (a dividend, a deposit, a transfer). */
  other: string;
  total: string;
}

export interface TradedTotals {
  buys: string;
  sells: string;
  total: string;
}

/** What a cost is (docs/fees.md): the fees report's kinds, also each transaction row's
 *  `feeKind`. */
export type FeeKind = "order" | "savingsPlan" | "account" | "financing" | "other";

/** `hasFees` / `feeKind` on the transaction lists and their export: only rows that carry a cost
 *  (of one kind). */
export interface FeeFilter {
  hasFees?: boolean;
  feeKind?: FeeKind;
}

function setFeeFilter(params: URLSearchParams, fee: FeeFilter | undefined) {
  if (fee?.feeKind) params.set("feeKind", fee.feeKind);
  else if (fee?.hasFees) params.set("hasFees", "true");
}

/** Response from GET /networth/fees and GET /portfolios/:id/fees. */
export interface FeesReport {
  /** Currency of every amount except `byCurrency`'s. */
  currency: string;
  total: FeeTotals;
  /** Gross amount traded (quantity × price, fees excluded). */
  traded: TradedTotals;
  /** (order + savingsPlan) ÷ traded.total, a fraction; null when nothing was traded. */
  tradingCostShare: string | null;
  byYear: (FeeTotals & { year: number; traded: TradedTotals; tradingCostShare: string | null })[];
  /** The year `byPortfolio`, `byInstrument` and `byCurrency` cover (`year` argument); null =
   *  lifetime. `total`, `traded` and `byYear` are lifetime either way. */
  year: number | null;
  byPortfolio: (FeeTotals & { portfolioId: string })[];
  /** A loan's legs count on the instrument it financed; null = no instrument (account fees). */
  byInstrument: (FeeTotals & { instrumentId: string | null })[];
  /** The same costs in each transaction currency, unconverted; `fxMissing` = left out (partly)
   *  of the converted figures for lack of a rate. */
  byCurrency: (FeeTotals & { currency: string; fxMissing: boolean })[];
  /** Costs transactions cannot show, never estimated. */
  notIncluded: (
    "fund_ongoing_charges" | "bid_ask_spread" | "fx_conversion_markup" | "costs_inside_the_price"
  )[];
  fxMissingCurrencies: string[];
}

/** One calendar year of GET /networth/years (docs/years.md). Money is a decimal string in the
 *  ledger's `currency`; each figure is the one its own endpoint reports for that year. */
export interface YearLedgerRow {
  year: number;
  /** The current calendar year: every figure is year to date. */
  ytd: boolean;
  /** Σ of `/contributions`' monthly `series` in the year. */
  netContributed: string;
  /** `/income`'s `byYear`: net received, the tax withheld and debited, their sum, payments. */
  /** `/income`'s `byYear`: every income row, cash interest included. */
  income: {
    net: string;
    taxWithheld: string;
    gross: string;
    payments: number;
    /** Of `net`: account interest (no paying instrument), already inside `net`. */
    cashInterest: string;
  };
  /** `/trades`' `realizedByYear` (average cost, the resolved cost-basis mode). */
  realizedGains: string;
  /** `/fees`' `byYear` (all zero in a year without costs). */
  fees: FeeTotals;
  tax: {
    /** The regime's own estimate for the year (DE: Σ holders' `estimatedTax`; ID: Σ holders'
     *  `indonesianFinalTax.estimatedTax`); null with `unavailable`. */
    estimated: string | null;
    /** DE: the Sparerpauschbetrag used that year (today's settings); null otherwise. */
    allowanceUsed: string | null;
    unavailable: "no_tax_allowance" | "holder_level" | null;
    /** Some portfolios in scope are outside every holder the tax covers. */
    partial: boolean;
  };
  /** The last `/history?range=all` point of the year, with its date; null without snapshots. */
  netWorthYearEnd: { value: string; date: string } | null;
  /** `/insights`' `yearlyReturns` portfolio TWR and XIRR (fractions); null when not measured. */
  twr: string | null;
  xirr: string | null;
}

/** Response from GET /networth/years and GET /portfolios/:id/years. */
export interface YearLedger {
  currency: string;
  regime: "DE" | "ID";
  /** One row per calendar year from the first transaction to today, oldest first. */
  years: YearLedgerRow[];
  basis: { costBasisMode: string; realizedMethod: "average"; currentSettings: true };
  fxMissingCurrencies: string[];
}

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
 *  guardrails blocked it (different instrument, incompatible type, loan-linked leg, or the
 *  transaction wasn't found) — `blockedReason` is a `cannot_merge_<reason>`-style key for i18n. */
export interface MergePreview {
  ok: boolean;
  blockedReason?:
    "not_found" | "same_transaction" | "different_instrument" | "incompatible_type" | "loan_linked";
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
  netWorth: string;
  totalMarketValue: string;
  totalUnrealizedPnL: string;
  totalDayChange: string;
  /** This depot's cash in the display currency; a currency with no FX rate is absent. */
  cashDisplay: Record<string, string>;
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
  cash: Record<string, string>;
  /** Whether `cash` is meaningful (at least one portfolio tracks cash). When false,
   * `cash` is empty and excluded from net worth — UI shows "not tracked" vs a real 0. */
  cashTracked: boolean;
  /** `cash` converted into `displayCurrency`, keyed by the balance's own currency — what
   * net worth sums. A currency with no FX rate is absent (listed in `fxMissingCurrencies`). */
  cashDisplay: Record<string, string>;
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

/** User dashboard preferences (period selector, KPI layout). */
export interface BenchmarkSymbolEntry {
  symbol: string;
  displayName: string;
  displayOrder: number;
}

export interface UserPreferences {
  dashboardPeriod: "ytd" | "1y" | "5y" | "max";
  dashboardKpis: string[] | null;
  /** Global cost-basis method — replaces the old per-page `?costBasis=` toggle. */
  costBasisMode: "purchase_price" | "total_paid";
  /** Global tax regime — drives the Tax screen (DE/ID) and the sparplan harvest gate. */
  taxRegime: "DE" | "ID";
  /**
   * User's selected reference indices (1–3 entries). The first one (displayOrder
   * = 0) drives the existing BenchmarkCard on /insights; all of them drive the
   * new per-year comparison card. Empty array would only happen during a failed
   * migration; the API normalizes to a single ^GSPC default in that case.
   */
  benchmarkSymbols: BenchmarkSymbolEntry[];
  /** Risk-free rate for Sharpe/Sortino (decimal fraction). Null = auto-detect. */
  riskFreeRate: number | null;
  /** User's target retirement age. Null = no retirement forecast target. */
  retirementAge: number | null;
  /** Opt-in: keep assistant conversations server-side (off by default). */
  assistantSaveHistory: boolean;
  /** Opt-in: attach documents to an assistant chat (off by default). */
  assistantAttachments: boolean;
}

/** A personal access token's metadata (never the secret). */
export interface ApiToken {
  id: string;
  name: string;
  tokenPrefix: string;
  scope: "read" | "write";
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

/** The create response — the only place the plaintext `token` is ever returned. */
export interface ApiTokenWithSecret extends ApiToken {
  token: string;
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
  correlation: string;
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

export type TradeMethod = "average" | "fifo";

/** A matched disposal slice — FIFO: one consumed lot; average: the whole sell. */
export interface TradeLeg {
  acqDate: string; // YYYY-MM-DD
  sellDate: string; // YYYY-MM-DD
  quantity: string;
  cost: string; // display currency
  proceeds: string; // display currency
  gain: string; // display currency
  holdingDays: number;
  longTerm: boolean;
  taxYear: number;
}

/** A round-trip "trade" (position episode), money fields in display currency. */
export interface Trade {
  portfolioId: string;
  instrumentId: string;
  /** Instrument currency — the unit for avgEntryPrice / avgExitPrice. */
  currency: string;
  status: "open" | "closed";
  entryDate: string; // YYYY-MM-DD
  exitDate: string | null;
  holdingDays: number;
  /** Capital-weighted average holding period in days; equals holdingDays for a
   * lump-sum position, shorter for savings plans (gradual capital deployment). */
  avgHoldingDays: number;
  longTerm: boolean;
  quantity: string;
  avgEntryPrice: string; // instrument currency
  avgExitPrice: string | null; // instrument currency
  invested: string;
  realizedPnL: string;
  unrealizedPnL: string;
  /** True on an open trade when no usable market price was available, so its
   *  market value fell back to cost basis (`unrealizedPnL` is "0"). */
  valuedAtCost?: boolean;
  dividends: string;
  totalReturn: string;
  totalReturnPct: number | null;
  annualizedPct: number | null;
  legs: TradeLeg[];
  instrument: InstrumentMeta | null;
}

export interface YearAmount {
  year: number;
  amount: string;
}
export interface YearTax {
  year: number;
  amount: string;
  tax: string;
}

export interface PortfolioRealized {
  portfolioId: string;
  amount: string;
  closed: number;
  excluded: number;
}

/**
 * A trade left out of the log's totals because its currency has no FX rate. Every amount is
 * in the trade's own `currency`, never converted.
 */
export interface ExcludedTrade {
  portfolioId?: string;
  instrumentId: string;
  currency: string;
  status: "open" | "closed";
  entryDate: string; // YYYY-MM-DD
  exitDate: string | null;
  invested: string;
  realizedPnL: string;
  dividends: string;
  instrument: InstrumentMeta | null;
}

/** The trade log for a scope: round-trip trades + tax-by-year breakdowns. */
export interface TradeLog {
  /**
   * Currencies with no FX rate into the display currency (audit B2). Amounts in them are
   * excluded from this response's converted totals — never converted 1:1. Absent when
   * every rate resolved; the web shows `FxMissingBanner` when non-empty.
   */
  fxMissingCurrencies?: string[];
  displayCurrency: string;
  method: TradeMethod;
  trades: Trade[];
  totalRealized: string;
  totalDividends: string;
  totalReturn: string;
  /** Fraction of closed trades with a positive total return; null if none closed. */
  winRate: number | null;
  realizedByYear: YearAmount[];
  dividendsByYear: YearTax[];
  /** Broker-credited bonuses by year (bonus_cash, saveback, free transfer_in).
   * Purely informational — NOT included in totalReturn or totalDividends. */
  bonusesByYear: YearAmount[];
  realizedByPortfolio: PortfolioRealized[];
  /** Trades dropped for a missing FX rate, in their own currency, outside every total. */
  excludedForFx?: ExcludedTrade[];
}

/** A draft transaction matched a transaction already committed to the candidate portfolio
 * — likely a cross-format re-import (#196). The review screen pre-deselects these. */
export interface LikelyDuplicate {
  /**
   * "enrichment": different source and the import carries a document or taxComponents.
   *   → blue info badge; auto-applied at confirm time (no blocking 409).
   * "duplicate": same source or no new value.
   *   → amber warning badge; excluded from default "Confirm all", blocks with 409.
   */
  kind: "enrichment" | "duplicate";
  /** Source of the already-committed transaction (e.g. "csv", "screenshot"). */
  source: string | null;
  /** When the already-committed transaction executed (ISO date). */
  executedAt: string;
  /** Id of the matched committed transaction (for the Enrich existing action). */
  matchedTransactionId?: string;
}

/** A draft enriched with a cross-source duplicate hint (otherwise a plain ParsedTransaction). */
export type DraftTransaction = ParsedTransaction & { likelyDuplicate?: LikelyDuplicate };

/** Per-draft annotation returned by the preview duplicate-check endpoint (#259). */
export interface DuplicateAnnotation {
  /** Index into the import's stored draft list (parsedJson.drafts). */
  draftIndex: number;
  kind: "enrichment" | "duplicate";
  matchedTransactionId: string;
  matchedSource: string | null;
  matchedExecutedAt: string;
  name: string | null;
  action: string;
  quantity: string;
  executedAt: string;
}

/** Verdict that a file's account number conflicts with the chosen portfolio (#197). */
export interface AccountMismatch {
  /** `other_portfolio`: the file matches a *different* portfolio (named below).
   *  `no_match`: no portfolio matches, but the selected one has a differing account number. */
  kind: "other_portfolio" | "no_match";
  /** The likely-owner portfolio (only for `other_portfolio`). */
  matchedPortfolioId?: string;
  matchedName?: string;
  /** The account number detected on the file. */
  detected: string;
}

/** The earlier import a duplicate upload matched. */
export interface ImportDuplicateRef {
  id: string;
  status: "draft" | "confirmed" | "discarded";
  createdAt: string;
}

export interface CsvImportResult {
  importId: string;
  drafts: DraftTransaction[];
  contracts: ParsedGoldContract[];
  errors: ImportIssue[];
  /** Parser tag stored on the import (the `parser` `GET /imports` lists): `dkb`, `tr-csv`,
   *  `csv`, `dkb-pdf`, `tr-pdf`, or the vision provider's name. Absent on a report PDF. */
  parser?: string;
  /** Display name of a broker-specific parser (`"DKB"`, `"Trade Republic"`, …); null for
   *  generic CSV and vision. */
  detectedBroker?: string | null;
  /** On a duplicate (`alreadyExists` / `alreadyConfirmed`): the import it matched. */
  existingImport?: ImportDuplicateRef;
  /** True when the exact file was already uploaded and the existing draft was returned. */
  alreadyExists?: boolean;
  /** True when the exact file was already uploaded and fully confirmed. */
  alreadyConfirmed?: boolean;
  /** Portfolio whose accountNumber matched the file's detected account, if any. */
  matchedPortfolioId?: string | null;
  /** Portfolio to pre-select in the upload "confirm portfolio" step: the account match,
   *  else the user's sole portfolio. Null when neither applies (user must pick). */
  suggestedPortfolioId?: string | null;
  /** Set when the file's account looks like it belongs to a different portfolio. */
  accountMismatch?: AccountMismatch | null;
  /** A deterministic import whose account matched a portfolio was written straight
   *  into the transactions table as draft rows (no review step). `drafts` is then absent. */
  materialized?: boolean;
  /** The depot stored on the import: the parser's own match, else the requested one. For a
   *  materialized import, its target portfolio. */
  portfolioId?: string | null;
  /** Number of draft transactions materialized. */
  materializedCount?: number;
}

export interface ScreenshotImportResult {
  importId: string;
  drafts: DraftTransaction[];
  /** Financed gold-purchase contracts (Pegadaian/Galeri 24 cicilan). */
  contracts: ParsedGoldContract[];
  errors: ImportIssue[];
  /** Parser tag stored on the import (the `parser` `GET /imports` lists): `dkb`, `tr-csv`,
   *  `csv`, `dkb-pdf`, `tr-pdf`, or the vision provider's name. Absent on a report PDF. */
  parser?: string;
  /** Display name of a broker-specific parser (`"DKB"`, `"Trade Republic"`, …); null for
   *  generic CSV and vision. */
  detectedBroker?: string | null;
  /** On a duplicate (`alreadyExists` / `alreadyConfirmed`): the import it matched. */
  existingImport?: ImportDuplicateRef;
  /** True when the exact image was already uploaded and the existing draft was returned. */
  alreadyExists?: boolean;
  /** True when the exact image was already uploaded and fully confirmed. */
  alreadyConfirmed?: boolean;
  /** Portfolio whose accountNumber matched the document's detected account, if any. */
  matchedPortfolioId?: string | null;
  /** Portfolio to pre-select in the upload "confirm portfolio" step: the account match,
   *  else the user's sole portfolio. Null when neither applies (user must pick). */
  suggestedPortfolioId?: string | null;
  /** Set when the file's account looks like it belongs to a different portfolio. */
  accountMismatch?: AccountMismatch | null;
  /** A deterministic PDF whose account matched a portfolio was written straight
   *  into the transactions table as draft rows (no review step). `drafts` is then absent. */
  materialized?: boolean;
  /** The depot stored on the import: the parser's own match, else the requested one. For a
   *  materialized import, its target portfolio. */
  portfolioId?: string | null;
  /** Number of draft transactions materialized. */
  materializedCount?: number;
  /** Set when the uploaded PDF was recognized as an account-level report (e.g. the annual
   *  TR tax report) rather than a transaction statement — detected before the vision-LLM
   *  fallback ever runs, so no import row is created and no bytes are persisted. `drafts`/
   *  `contracts`/`errors`/`importId` are absent/meaningless on this branch; the caller
   *  should re-upload the same file to `uploadDocument()` (with a chosen portfolioId) to
   *  actually save it into the tax-reports inbox. */
  isReport?: boolean;
  reportCategory?: DocumentCategory;
  reportTaxYear?: number | null;
  reportTitle?: string;
}

/** Brief summary of a retained source document, embedded on ImportRecord (#231). */
export interface ImportDocumentSummary {
  id: string;
  originalFilename: string | null;
  mimeType: string;
  sizeBytes: number | null;
  storedAt: string;
}

/** A past import in the user's history (draft, confirmed, or discarded). */
export interface ImportRecord {
  id: string;
  portfolioId: string | null;
  parser: string;
  status: "draft" | "confirmed" | "discarded";
  confidence: string | null;
  count: number;
  /** Correlation id shared by all imports created in one upload step (null for legacy/
   *  single-file rows). Lets the import history group a same-step batch as one unit. */
  batchId: string | null;
  createdAt: string;
  /** Retained source document, if one exists and the portfolio has retention enabled. */
  document: ImportDocumentSummary | null;
  /**
   * The uploaded file's original name, for display — available even before confirm/retention
   * (a "staged" document still carries it), unlike {@link document} which is retained-only.
   * Never implies a downloadable file exists; use `document` for that.
   */
  originalFilename: string | null;
}

/** Signed-URL response for a retained source document. */
export interface DocumentUrlResponse {
  url: string;
  filename: string | null;
  mimeType: string;
}

/** An account-level document in the tax-reports inbox (TR postbox fetch or user upload). */
export interface InboxDocument {
  id: string;
  category: string;
  taxYear: number | null;
  /** "pytr" for a TR postbox fetch, "upload" for a user upload. */
  source: string | null;
  originalFilename: string | null;
  mimeType: string;
  sizeBytes: number | null;
  portfolioId: string | null;
  /** Display name of the linked portfolio/connection, when known — null for uploads with
   *  no portfolio selected. */
  portfolioLabel: string | null;
  storedAt: string;
}

/** One user's unmapped broker events, as seen by an admin (`GET /admin/imports/unmapped-types`). */
export interface AdminUnmappedEventTypes {
  userId: string;
  email: string;
  types: UnmappedEventType[];
}

/**
 * An event type that reached the importer but had no mapping (the safety net). A non-empty
 * list means a sync source (Trade Republic) emitted a type we don't yet classify — it is
 * excluded from balances until mapped.
 */
export interface UnmappedEventType {
  /** TR event type, or null for the schema-unparseable (e.g. null-eventType) case. */
  eventType: string | null;
  code: "unmapped_event_type" | "unparseable_event";
  message: string;
  count: number;
  lastSeen: string;
  /** Raw source-event fields for debugging / seeding a mapping. */
  sample: {
    isin?: string | null;
    name?: string | null;
    currency?: string | null;
    executedAt?: string | null;
    amount?: number | null;
    shares?: number | null;
  } | null;
}

/** `POST /imports/:importId/resolve-manual`: the draft is closed as added. */
export interface ResolveImportManuallyResult {
  importId: string;
  status: "confirmed";
  transactionId: string;
  /** The depot of the linked transaction (now also the import's). */
  portfolioId: string;
}

/** A single import with its parsed drafts — used to review a staged draft. */
export interface ImportDetail {
  id: string;
  portfolioId: string | null;
  parser: string;
  status: "draft" | "confirmed" | "discarded";
  /** A draft still waits: read from the ledger rows once written there (the record then says `confirmed`). */
  hasDraft: boolean;
  /** A row of it counts in the ledger; with no draft row either, a `confirmed` record was discarded. */
  hasBooked?: boolean;
  drafts: DraftTransaction[];
  contracts: ParsedGoldContract[];
  errors: ImportIssue[];
}

// --- Interactive Brokers ---

export type IbkrStatus = "disconnected" | "connected" | "expired" | "error";

/** Public state of the user's IBKR Flex connection — never includes the token. */
export interface IbkrConnection {
  status: IbkrStatus;
  portfolioId: string | null;
  flexAccountId: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  lastReconciliation: CashReconciliation | null;
  syncing: boolean;
}

export interface IbkrConnectInput {
  token: string;
  queryId: string;
  portfolioId: string;
}

export interface IbkrSyncResult {
  status: IbkrStatus;
  importId?: string;
  drafts?: number;
  errors?: number;
  reconciliation?: CashReconciliation;
}

// --- Trade Republic ---

export type TrStatus =
  | "disconnected"
  // Push sent — awaiting the user's approval in the Trade Republic mobile app.
  | "awaiting_2fa"
  | "connected"
  | "expired"
  | "error";

/** TR's reported cash + position snapshot vs our derived figures (decimal strings). */
export interface CashReconciliation {
  checkedAt: string;
  cash: { currency: string; reported: string; derived: string; diff: string }[];
  /** Per-ISIN position diff (absent on older syncs before position snapshot was added). */
  positions?: { isin: string; reported: string; derived: string; diff: string }[] | null;
}

/** Public state of the user's Trade Republic connection — never includes secrets. */
export interface TrConnection {
  status: TrStatus;
  portfolioId: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  /** Last cash reconciliation (TR-reported vs derived), or null until first synced. */
  lastReconciliation: CashReconciliation | null;
  /** True while a background sync job is running. Poll GET /tr/connection to observe. */
  syncing: boolean;
  /** How the in-flight pairing signs in (`authenticator` = needs a code); null when none. */
  pairingMethod?: "push" | "authenticator" | null;
}

export interface TrConnectInput {
  phone: string;
  pin: string;
  portfolioId: string;
  /** Break-glass: a manually pasted aws-waf-token instead of the solver. */
  wafToken?: string;
}

export interface TrSyncResult {
  status: TrStatus;
  importId?: string;
  drafts?: number;
  errors?: number;
  cancelled?: number;
  reconciliation?: CashReconciliation;
}

// --- Client --------------------------------------------------------------

export class ApiError extends Error {
  /** Seconds to wait before retrying (429 only): the `Retry-After` header, else the API's
   *  `retry in N seconds` message. Null when the API gave no hint. */
  public readonly retryAfter: number | null;

  constructor(
    public readonly status: number,
    public readonly body: string,
    retryAfterHeader?: string | null,
  ) {
    super(`API request failed (${status})`);
    this.name = "ApiError";
    this.retryAfter = status === 429 ? parseRetryAfter(retryAfterHeader, body) : null;
  }
}

function parseRetryAfter(header: string | null | undefined, body: string): number | null {
  const fromHeader = header ? Number(header) : NaN;
  if (Number.isFinite(fromHeader) && fromHeader > 0) return Math.ceil(fromHeader);
  const m = /retry in (\d+)\s*seconds?/i.exec(body);
  if (m) return Number(m[1]);
  return null;
}

/**
 * Extract the machine-readable `error` code from a thrown error. The API reports
 * failures as `{ error: "<code>" }` (e.g. `pytr_not_available`, `encryption_required`);
 * this returns that code so callers can show a specific message instead of a generic
 * one. Returns null for non-ApiErrors or bodies without a string `error` field.
 */
export function apiErrorCode(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  try {
    const parsed: unknown = JSON.parse(err.body);
    if (
      parsed &&
      typeof parsed === "object" &&
      "error" in parsed &&
      typeof (parsed as { error: unknown }).error === "string"
    ) {
      return (parsed as { error: string }).error;
    }
  } catch {
    // body wasn't JSON — fall through
  }
  return null;
}

/** One field-level validation issue from the API's `validation_error` response. */
export interface ApiErrorIssue {
  /** The field path the issue belongs to (e.g. `["price"]`). Empty for a form-level issue. */
  path: string[];
  /** The API's own message for that field. */
  message: string;
}

/**
 * Extract the field-level validation issues from a thrown error. The API answers an invalid
 * write with `400 { error: "validation_error", issues: [{ path, message }] }` — a pathed list
 * a form can attach to the offending control instead of showing one generic message.
 * Returns `[]` for anything that isn't such a body (a different error code, no issues, a
 * body that isn't JSON, or an error that isn't an `ApiError`).
 */
export function apiErrorIssues(err: unknown): ApiErrorIssue[] {
  if (!(err instanceof ApiError)) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(err.body);
  } catch {
    // body wasn't JSON — no issues to report
    return [];
  }
  if (!parsed || typeof parsed !== "object") return [];
  const { error, issues } = parsed as { error?: unknown; issues?: unknown };
  if (error !== "validation_error" || !Array.isArray(issues)) return [];
  const out: ApiErrorIssue[] = [];
  for (const raw of issues) {
    if (!raw || typeof raw !== "object") continue;
    const { path, message } = raw as { path?: unknown; message?: unknown };
    if (typeof message !== "string") continue;
    // A path segment may be a number (an array index) — normalise it to a string.
    out.push({
      path: Array.isArray(path) ? path.map((segment) => String(segment)) : [],
      message,
    });
  }
  return out;
}

/** The vision-provider failure detail carried by a 502 `screenshot_parse_failed` response. */
export interface VisionProviderError {
  /** Which provider failed (its registry id, e.g. "claude", "ollama"), or null if absent. */
  provider: string | null;
  /** The provider's own HTTP status (429 rate-limit, 401/403 auth, 5xx down), or null if unknown. */
  providerStatus: number | null;
}

/**
 * Extract the vision-provider failure from a thrown 502
 * (`{ error: "screenshot_parse_failed", reason, provider, providerStatus }`). The web layer maps
 * `providerStatus` to a specific reason (rate-limit / provider-auth / provider-down) instead of a
 * generic "couldn't be read". Returns null for any other error.
 */
export function visionProviderErrorFromError(err: unknown): VisionProviderError | null {
  if (!(err instanceof ApiError) || err.status !== 502) return null;
  try {
    const parsed: unknown = JSON.parse(err.body);
    if (
      parsed &&
      typeof parsed === "object" &&
      (parsed as { error?: unknown }).error === "screenshot_parse_failed"
    ) {
      const p = parsed as { provider?: unknown; providerStatus?: unknown };
      return {
        provider: typeof p.provider === "string" ? p.provider : null,
        providerStatus: typeof p.providerStatus === "number" ? p.providerStatus : null,
      };
    }
  } catch {
    // body wasn't JSON — fall through
  }
  return null;
}

/**
 * Extract the account-mismatch verdict from a thrown 409 (`{ error: "account_mismatch", … }`).
 * Returns null for any other error so callers can `if (accountMismatchFromError(err))` to
 * detect and re-prompt with `acknowledgeAccountMismatch`. (#197)
 */
export function accountMismatchFromError(err: unknown): AccountMismatch | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  try {
    const parsed: unknown = JSON.parse(err.body);
    if (
      parsed &&
      typeof parsed === "object" &&
      (parsed as { error?: unknown }).error === "account_mismatch"
    ) {
      const { error: _omit, ...rest } = parsed as Record<string, unknown>;
      return rest as unknown as AccountMismatch;
    }
  } catch {
    // body wasn't JSON — fall through
  }
  return null;
}

/** One selected draft that economically matches an already-committed transaction (#217, #230). */
/**
 * The user's per-row decision for a duplicate the server reported:
 * - `skip`   — don't write it and don't enrich anything with it
 * - `import` — write it as its own transaction even though it duplicates an existing one
 * - `enrich` — fold it into the matched transaction (link the document, merge tax/fees)
 */
export type DuplicateResolutionAction = "skip" | "import" | "enrich";

export interface DuplicateResolution {
  /** Index of the draft in the submitted confirm-subset. */
  draftIndex: number;
  action: DuplicateResolutionAction;
}

export interface DuplicateMatch {
  /** Instrument name/ISIN/ticker of the duplicated draft (best-effort, may be null). */
  name: string | null;
  action: string;
  quantity: string;
  /** The draft's own execution day (YYYY-MM-DD). */
  executedAt: string;
  /** Source of the already-committed transaction it matched (`csv` / `screenshot` / `pytr`). */
  matchedSource: string | null;
  /** Execution day of the committed match (YYYY-MM-DD). */
  matchedExecutedAt: string;
  /** Index of this draft in the submitted confirm-subset (for dropping it after enrich). */
  draftIndex: number;
  /**
   * The draft's stable identity (`externalId`). Preferred over `draftIndex` for resolving a
   * conflict: the index only lines up with the array the client submitted, the id is stable
   * across parse and confirm.
   */
  externalId?: string;
  /**
   * The match is an **unconfirmed** (pending) transaction row rather than a committed one.
   * A pending row is invisible to every derivation, so it needs an explicit decision — the
   * blanket "import anyway" does not clear it.
   */
  pending?: boolean;
  /** Id of the already-committed transaction — used to target the enrich route. */
  matchedTransactionId: string;
}

/** Verdict that a confirm contains cross-source economic duplicates (#217). */
export interface DuplicateConflict {
  count: number;
  duplicates: DuplicateMatch[];
}

/**
 * Extract the duplicate verdict from a thrown 409 (`{ error: "duplicate_transactions", … }`).
 * Returns null for any other error so callers can `if (duplicatesFromError(err))` to detect
 * and re-prompt with `acknowledgeDuplicates`. (#217)
 */
export function duplicatesFromError(err: unknown): DuplicateConflict | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  try {
    const parsed: unknown = JSON.parse(err.body);
    if (
      parsed &&
      typeof parsed === "object" &&
      (parsed as { error?: unknown }).error === "duplicate_transactions"
    ) {
      const { count, duplicates } = parsed as Record<string, unknown>;
      return {
        count: typeof count === "number" ? count : 0,
        duplicates: Array.isArray(duplicates) ? (duplicates as DuplicateMatch[]) : [],
      };
    }
  } catch {
    // body wasn't JSON — fall through
  }
  return null;
}

export { proposeTransactionsBodySchema, MAX_PROPOSED_TRANSACTIONS } from "@portfolio/schema";
export {
  ASSISTANT_ATTACHMENT_TYPES,
  ASSISTANT_MAX_ATTACHMENT_BYTES,
  ASSISTANT_MAX_ATTACHMENTS,
  ASSISTANT_MAX_ATTACHMENTS_TOTAL_BYTES,
  parseAssistantStream,
  type AssistantAttachment,
  type AssistantAttachmentCapability,
  type AssistantChatMessage,
  type AssistantChatRequest,
  type AssistantChatRequestMessage,
  type AssistantConversation,
  type AssistantConversationSummary,
  type AssistantDepotQuestion,
  type AssistantDraftItem,
  type AssistantDraftStatus,
  type AssistantDraftSummary,
  type AssistantEvent,
  type AssistantStatus,
  type AssistantStoredDraft,
  type AssistantStoredMessage,
} from "./assistant.js";
import {
  parseAssistantStream,
  type AssistantChatRequest,
  type AssistantConversation,
  type AssistantConversationSummary,
  type AssistantEvent,
  type AssistantStatus,
} from "./assistant.js";

/**
 * One result of the analysis-integrity check (`GET /me/integrity`, docs/integrity.md): a rule
 * whose cross-endpoint identity did not hold on this user's data. Evidence, not a verdict: it
 * says which rule broke, on which scope, with expected vs. actual. Amounts are decimal strings.
 */
export interface IntegrityFinding {
  rule: string;
  /** `"networth"` or `"portfolio:<id>"`. */
  scope: string;
  expected: string;
  actual: string;
  diff: string;
  tolerance: string;
  message: string;
}

/**
 * Where a rule skipped data instead of comparing it (`reason`: `no_fx_rate`, `currency_mismatch`,
 * `not_available`, `foreign_currency`, `history_not_collected`). Those scopes are not known to be
 * consistent: an abstention is not a pass.
 */
export interface IntegrityAbstention {
  rule: string;
  /** `"networth"` or `"portfolio:<id>"`. */
  scope: string;
  reason: string;
}

export interface IntegrityReport {
  checkedAt: string;
  portfolioCount: number;
  /** Every rule the check attempted. Read with `abstentions`: a rule can run and still skip data. */
  rulesRun: string[];
  findings: IntegrityFinding[];
  /** Absent from an older API; treat a missing list as "not reported", never as "none". */
  abstentions?: IntegrityAbstention[];
}

export interface ApiClientConfig {
  baseUrl: string;
  getToken?: () => string | undefined | Promise<string | undefined>;
  /** Override fetch (tests / non-browser runtimes). Defaults to global fetch. */
  fetch?: typeof fetch;
  /** Extra headers sent on every request (e.g. `x-forwarded-for` from server-side loaders,
   *  so the API can attribute the call to the end user rather than the web container). */
  headers?: Record<string, string>;
  /** Default per-request timeout in ms (default {@link DEFAULT_TIMEOUT_MS}). A request
   *  that exceeds it rejects with an {@link ApiError} (`status` 408, `body`
   *  `"request_timeout"`). Uploads and long-running sync/import POSTs use
   *  {@link LONG_TIMEOUT_MS} instead unless a per-call `timeoutMs` says otherwise. */
  timeoutMs?: number;
  /**
   * Validate the `/networth`, `/portfolios/:id/summary` and paginated-transaction responses
   * against the `@portfolio/schema` response schemas. A mismatch throws an {@link ApiError}
   * (`body` `"invalid_response"`, with the failing paths appended) instead of handing the
   * UI a silently mis-typed cast. Off by default — the web turns it on outside production.
   */
  validateResponses?: boolean;
}

/** Per-call options accepted by the read helpers that take them. */
export interface RequestOptions {
  /** Caller-owned cancellation (route change, stale-response guard, unmount). Merged with
   *  the timeout; an abort from this signal propagates as the platform `AbortError`, NOT
   *  as an {@link ApiError}. */
  signal?: AbortSignal;
  /** Override the timeout for this one call. */
  timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 15_000;
/** Uploads (multipart parse), imports and broker sync/verify POSTs legitimately run for
 *  minutes (LLM vision parse, a Trade Republic push-approval wait). */
export const LONG_TIMEOUT_MS = 300_000;
const LONG_RUNNING_PATH =
  /^\/(imports|documents|tr\/connection|ibkr\/connection|admin\/jobs)(\/|$|\?)/;

/** A list response plus the server's truncation marker. */
export interface CappedList<T> {
  rows: T[];
  /** The server-side row cap when the response was cut short (`x-result-truncated`
   *  header), else `null`. Callers that export or total the rows must not present a
   *  truncated list as complete. */
  truncatedAt: number | null;
  /**
   * Currencies the server could not convert (no FX rate) and therefore excluded from the
   * response's totals. Read from the `x-fx-missing-currencies` header — array-shaped
   * responses carry no top-level `fxMissingCurrencies` field, so without the header the
   * flag was silently lost on exactly the responses that need it.
   */
  fxMissingCurrencies?: string[];
}

/** Read the `x-fx-missing-currencies` header into a list of currency codes. */
export function fxMissingFromHeaders(headers: Headers | undefined): string[] {
  const raw = headers?.get("x-fx-missing-currencies");
  if (!raw) return [];
  return raw
    .split(",")
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
}

/** Merge the timeout with an optional caller signal. */
function requestSignal(timeoutMs: number, external?: AbortSignal) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = external
    ? typeof AbortSignal.any === "function"
      ? AbortSignal.any([timeout, external])
      : (() => {
          const ctrl = new AbortController();
          const abort = () => ctrl.abort();
          for (const sig of [timeout, external]) {
            if (sig.aborted) abort();
            else sig.addEventListener("abort", abort, { once: true });
          }
          return ctrl.signal;
        })()
    : timeout;
  return { signal, timedOut: () => timeout.aborted && !external?.aborted };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** Build the upload query string for the CSV/screenshot routes from the `force` re-import
 *  flag, the optional per-upload-step `batchId` correlation id and the optional target depot. */
function uploadQuery(force: boolean, batchId?: string, portfolioId?: string): string {
  const params = new URLSearchParams();
  if (force) params.set("force", "true");
  if (batchId) params.set("batchId", batchId);
  if (portfolioId) params.set("portfolioId", portfolioId);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function createApiClient(config: ApiClientConfig) {
  const doFetch = config.fetch ?? globalThis.fetch;
  const timingEnabled =
    typeof (globalThis as Record<string, unknown>).process !== "undefined" &&
    typeof ((globalThis as Record<string, unknown>).process as Record<string, unknown>).env ===
      "object" &&
    ((globalThis as Record<string, unknown>).process as Record<string, Record<string, string>>).env
      ?.TIMING_ENABLED === "true";

  async function requestWithHeaders<T>(
    method: string,
    path: string,
    body?: unknown,
    opts: RequestOptions = {},
  ): Promise<{ data: T; headers: Headers | undefined }> {
    const t0 = timingEnabled ? performance.now() : 0;
    const token = await config.getToken?.();
    // Only declare a JSON content-type when we actually send a body. A bodyless
    // request (e.g. DELETE) that still advertises application/json trips Fastify's
    // FST_ERR_CTP_EMPTY_JSON_BODY → 400 before the route handler runs.
    // For FormData (multipart/form-data) do NOT set the content-type header — the browser
    // must set it with the multipart boundary; setting it manually breaks the boundary.
    const hasBody = body !== undefined;
    const isForm = typeof FormData !== "undefined" && body instanceof FormData;
    const long = isForm || (method !== "GET" && LONG_RUNNING_PATH.test(path));
    const timeoutMs =
      opts.timeoutMs ?? (long ? LONG_TIMEOUT_MS : (config.timeoutMs ?? DEFAULT_TIMEOUT_MS));
    const { signal, timedOut } = requestSignal(timeoutMs, opts.signal);
    try {
      const res = await doFetch(`${config.baseUrl}${path}`, {
        method,
        headers: {
          ...config.headers,
          ...(hasBody && !isForm ? { "content-type": "application/json" } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: isForm ? (body as FormData) : hasBody ? JSON.stringify(body) : undefined,
        signal,
      });
      if (!res.ok) {
        throw new ApiError(res.status, await res.text(), res.headers?.get("retry-after"));
      }
      if (res.status === 204) return { data: undefined as T, headers: res.headers };
      const result = (await res.json()) as T;
      if (timingEnabled) {
        const durationMs = performance.now() - t0;
        console.log(
          JSON.stringify({
            level: "info",
            msg: `[timing] api-client request`,
            method,
            path,
            durationMs: Math.round(durationMs * 100) / 100,
          }),
        );
      }
      return { data: result, headers: res.headers };
    } catch (err) {
      // Our own timeout fired (and the caller didn't abort): surface it as an ApiError so
      // `classifyFailure` and every `err.status` consumer treat it like any other
      // unavailable-API failure instead of an opaque DOMException.
      if (!(err instanceof ApiError) && timedOut()) {
        throw new ApiError(408, "request_timeout");
      }
      throw err;
    }
  }

  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    opts?: RequestOptions,
  ): Promise<T> {
    return (await requestWithHeaders<T>(method, path, body, opts)).data;
  }

  /** Runs `data` through `schema` when `validateResponses` is on; returns it untouched
   *  (never the parsed copy) so validation can't change what callers see. */
  function validated<T>(
    schema: {
      safeParse(data: unknown): {
        success: boolean;
        error?: { issues: ReadonlyArray<{ path: PropertyKey[]; message: string }> };
      };
    },
    path: string,
    data: T,
  ): T {
    if (!config.validateResponses) return data;
    const result = schema.safeParse(data);
    if (result.success) return data;
    const issues = (result.error?.issues ?? [])
      .slice(0, 5)
      .map((i) => `${i.path.map(String).join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new ApiError(502, `invalid_response: ${path} — ${issues}`);
  }

  /** Like `request` but returns a Blob — for binary downloads (zip exports etc.). */
  async function requestBlob(
    method: string,
    path: string,
    opts: RequestOptions = {},
  ): Promise<Blob> {
    const token = await config.getToken?.();
    // Zip exports are built on demand and can be large: the long budget, not the 15 s read one.
    const { signal, timedOut } = requestSignal(opts.timeoutMs ?? LONG_TIMEOUT_MS, opts.signal);
    try {
      const res = await doFetch(`${config.baseUrl}${path}`, {
        method,
        headers: { ...config.headers, ...(token ? { authorization: `Bearer ${token}` } : {}) },
        signal,
      });
      if (!res.ok) {
        throw new ApiError(res.status, await res.text(), res.headers?.get("retry-after"));
      }
      return await res.blob();
    } catch (err) {
      if (!(err instanceof ApiError) && timedOut()) throw new ApiError(408, "request_timeout");
      throw err;
    }
  }

  return {
    me: () => request<User>("GET", "/me"),
    updateMe: (input: UserUpdate) => request<User>("PATCH", "/me", input),
    completeOnboarding: () => request<User>("POST", "/me/onboarding/complete"),

    // Personal access tokens (programmatic API access scoped to the user).
    listApiTokens: () => request<ApiToken[]>("GET", "/me/tokens"),
    createApiToken: (input: ApiTokenCreate) =>
      request<ApiTokenWithSecret>("POST", "/me/tokens", input),
    deleteApiToken: (id: string) => request<void>("DELETE", `/me/tokens/${encodeURIComponent(id)}`),

    // Web Push for the installed PWA: `enabled` is false when the server has no VAPID keys.
    getPushConfig: () =>
      request<{ enabled: boolean; publicKey: string | null }>("GET", "/me/push/config"),
    subscribePush: (input: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
      request<{ ok: true }>("POST", "/me/push/subscriptions", input),
    unsubscribePush: (endpoint: string) =>
      request<void>("DELETE", `/me/push/subscriptions?endpoint=${encodeURIComponent(endpoint)}`),
    testPush: () => request<{ sent: number }>("POST", "/me/push/test"),

    // Local password auth — 503s (auth_not_configured) when AUTH_LOCAL_SECRET isn't
    // set. Both require an interactive session; a PAT gets 403 interactive_session_required.
    // Revokes the user's personal access tokens unless `keepTokens: true`.
    changeLocalPassword: (input: {
      currentPassword: string;
      newPassword: string;
      keepTokens?: boolean;
    }) =>
      request<{ ok: true; revokedTokens?: number }>("POST", "/auth/local/change-password", input),
    // Only succeeds once, for an account with no existing password (e.g. an OIDC user
    // attaching a local one) — 400 password_already_set otherwise.
    setLocalPassword: (input: { newPassword: string }) =>
      request<{ ok: true }>("POST", "/auth/local/set-password", input),

    // Admin: market-data provider config (enable/disable + fallback priority + credentials).
    getAdminProviders: () => request<AdminProvidersResponse>("GET", "/admin/providers"),
    updateAdminProviders: (input: ProviderSettingUpdate[]) =>
      request<AdminProvidersResponse>("PATCH", "/admin/providers", input),
    setAdminProviderCredential: (id: string, body: ProviderCredentialInput) =>
      request<AdminProvidersResponse>(
        "PUT",
        `/admin/providers/${encodeURIComponent(id)}/credential`,
        body,
      ),
    clearAdminProviderCredential: (id: string) =>
      request<AdminProvidersResponse>(
        "DELETE",
        `/admin/providers/${encodeURIComponent(id)}/credential`,
      ),
    getAdminAuditLog: () => request<AdminAuditEntry[]>("GET", "/admin/audit"),

    // Admin: AI providers. Connections (key/URL per provider) are shared; vision and chat
    // each pick one provider + model.
    getAdminAi: () => request<AdminAiResponse>("GET", "/admin/ai"),
    updateAdminAiTask: (task: AiTask, input: AiTaskUpdate) =>
      request<AdminAiResponse>("PATCH", `/admin/ai/tasks/${task}`, input),
    updateAdminAiProvider: (id: string, input: AiProviderUpdate) =>
      request<AdminAiResponse>("PATCH", `/admin/ai/providers/${encodeURIComponent(id)}`, input),
    setAdminAiCredential: (id: string, body: ProviderCredentialInput) =>
      request<AdminAiResponse>(
        "PUT",
        `/admin/ai/providers/${encodeURIComponent(id)}/credential`,
        body,
      ),
    clearAdminAiCredential: (id: string) =>
      request<AdminAiResponse>(
        "DELETE",
        `/admin/ai/providers/${encodeURIComponent(id)}/credential`,
      ),
    listAdminAiModels: (id: string, task: AiTask) =>
      request<AdminAiModelsResponse>(
        "GET",
        `/admin/ai/providers/${encodeURIComponent(id)}/models?task=${task}`,
      ),

    // Admin: import strategy (deterministic parser vs vision-LLM) for screenshots/PDFs.
    getAdminImportSettings: () =>
      request<AdminImportSettingsResponse>("GET", "/admin/import-settings"),
    updateAdminImportSettings: (input: ImportSettingsUpdate) =>
      request<AdminImportSettingsResponse>("PATCH", "/admin/import-settings", input),

    // Admin: storage provider config (single-active S3 or folder, DB overrides env).
    getAdminStorageProviders: () =>
      request<AdminStorageResponse>("GET", "/admin/storage-providers"),
    updateAdminStorageProviders: (input: StorageSettingsUpdate) =>
      request<AdminStorageResponse>("PATCH", "/admin/storage-providers", input),
    setAdminStorageS3Secret: (body: StorageSecretInput) =>
      request<AdminStorageResponse>("PUT", "/admin/storage-providers/s3/secret", body),
    clearAdminStorageS3Secret: () =>
      request<AdminStorageResponse>("DELETE", "/admin/storage-providers/s3/secret"),
    testAdminStorageProvider: () =>
      request<AdminStorageTestResult>("POST", "/admin/storage-providers/test"),

    // Admin: server statistics (#140).
    getAdminStats: () => request<AdminStats>("GET", "/admin/stats"),

    // Admin: background jobs panel (#105 + Slice 5).
    getAdminJobs: () => request<AdminJobsResponse>("GET", "/admin/jobs"),
    /** Runs, missed slots and next runs per job over a window (default −48 h … +24 h, ≤ 30 days). */
    getAdminJobRuns: (window?: { from?: string; to?: string }) => {
      const params = new URLSearchParams();
      if (window?.from) params.set("from", window.from);
      if (window?.to) params.set("to", window.to);
      const qs = params.toString();
      return request<AdminJobRunsResponse>("GET", `/admin/jobs/runs${qs ? `?${qs}` : ""}`).then(
        (d) => validated(adminJobRunsResponseSchema, "/admin/jobs/runs", d),
      );
    },
    triggerAdminJob: (name: string, opts?: { force?: boolean }) =>
      request<{ queued: boolean; name: string }>(
        "POST",
        `/admin/jobs/${encodeURIComponent(name)}/trigger`,
        opts?.force ? { force: true } : undefined,
      ),

    // Re-run the price-history backfill for the caller's own portfolios (write-scoped).
    triggerMyBackfill: (opts?: { retryDeadFeeds?: boolean }) =>
      request<{ queued: boolean; retryDeadFeeds: boolean }>(
        "POST",
        "/me/jobs/backfill",
        opts?.retryDeadFeeds ? { retryDeadFeeds: true } : undefined,
      ),

    // Admin: user management (#486).
    getAdminUsers: () => request<AdminUser[]>("GET", "/admin/users"),
    adminRevokeUserTokens: (id: string) =>
      request<{ revoked: number }>("POST", `/admin/users/${encodeURIComponent(id)}/revoke-tokens`),
    adminDeleteUser: (id: string) =>
      request<{ deleted: boolean }>("POST", `/admin/users/${encodeURIComponent(id)}/delete`),
    /** 409 `email_already_exists`. The temporary password is shown once and never stored. */
    adminCreateUser: (input: { email: string; name?: string; isAdmin?: boolean }) =>
      request<AdminCreatedUser>("POST", "/admin/users", input),
    /** Revokes the user's personal access tokens unless `keepTokens`. */
    adminSetUserPassword: (id: string, input: { keepTokens?: boolean } = {}) =>
      request<AdminPasswordReset>(
        "POST",
        `/admin/users/${encodeURIComponent(id)}/set-password`,
        input,
      ),
    /** 400 `cannot_demote_last_admin`. */
    adminSetUserAdmin: (id: string, isAdmin: boolean) =>
      request<{ id: string; email: string; isAdmin: boolean }>(
        "PATCH",
        `/admin/users/${encodeURIComponent(id)}/admin`,
        { isAdmin },
      ),
    adminResetUserOnboarding: (id: string) =>
      request<{ reset: boolean }>(
        "POST",
        `/admin/users/${encodeURIComponent(id)}/reset-onboarding`,
      ),

    getHoldingsIndex: (opts?: RequestOptions) =>
      request<HoldingsIndex>("GET", "/holdings/index", undefined, opts).then((d) =>
        validated(holdingsIndexResponseSchema, "/holdings/index", d),
      ),

    /** Per-depot quantity of one instrument on `date` (YYYY-MM-DD), before that day's trades. */
    getHoldingsAsOf: (instrumentId: string, date: string) =>
      request<HoldingsAsOf>(
        "GET",
        `/holdings/as-of?${new URLSearchParams({ instrumentId, date }).toString()}`,
      ),

    getNetWorth: (
      costBasis?: "purchase_price" | "total_paid",
      holderId?: string,
      period?: string,
      opts?: RequestOptions,
    ) => {
      const params = new URLSearchParams();
      if (costBasis) params.set("costBasis", costBasis);
      if (holderId) params.set("holderId", holderId);
      if (period && period !== "max") params.set("period", period);
      const qs = params.toString();
      const path = qs ? `/networth?${qs}` : "/networth";
      return request<NetWorth>("GET", path, undefined, opts).then((d) =>
        validated(netWorthResponseSchema, "/networth", d),
      );
    },

    /**
     * Run the integrity invariants over the caller's own data. Values every portfolio, so it
     * gets the long timeout rather than the default.
     */
    getIntegrityReport: () =>
      request<IntegrityReport>("GET", "/me/integrity", undefined, { timeoutMs: LONG_TIMEOUT_MS }),
    getPreferences: () => request<UserPreferences>("GET", "/me/preferences"),
    putPreferences: (
      prefs: Partial<{
        dashboardPeriod: string;
        dashboardKpis: string[];
        costBasisMode: "purchase_price" | "total_paid";
        taxRegime: "DE" | "ID";
        benchmarkSymbols: { symbol: string; displayName?: string }[];
        riskFreeRate: number | null;
        retirementAge: number | null;
        assistantSaveHistory: boolean;
        assistantAttachments: boolean;
      }>,
    ) => request<UserPreferences>("PUT", "/me/preferences", prefs),
    getIncome: (holderId?: string) =>
      request<IncomeStats>(
        "GET",
        holderId ? `/networth/income?holderId=${encodeURIComponent(holderId)}` : "/networth/income",
      ),
    getGold: (holderId?: string) =>
      request<GoldReport>(
        "GET",
        holderId ? `/networth/gold?holderId=${encodeURIComponent(holderId)}` : "/networth/gold",
      ),
    getPortfolioGold: (portfolioId: string) =>
      request<GoldReport>("GET", `/portfolios/${portfolioId}/gold`),
    getPortfolioIncome: (portfolioId: string) =>
      request<IncomeStats>("GET", `/portfolios/${portfolioId}/income`),
    getIncomeEventsByYear: (year: number, holderId?: string) =>
      request<{ displayCurrency: string; events: IncomeEvent[] }>(
        "GET",
        holderId
          ? `/networth/income?eventsYear=${year}&holderId=${encodeURIComponent(holderId)}`
          : `/networth/income?eventsYear=${year}`,
      ),
    getContributions: (holderId?: string) =>
      request<ContributionStats>(
        "GET",
        holderId
          ? `/networth/contributions?holderId=${encodeURIComponent(holderId)}`
          : "/networth/contributions",
      ),
    getPortfolioContributions: (portfolioId: string) =>
      request<ContributionStats>("GET", `/portfolios/${portfolioId}/contributions`),
    getSparplan: (holderId?: string) =>
      request<SparplanStats>(
        "GET",
        holderId
          ? `/networth/sparplan?holderId=${encodeURIComponent(holderId)}`
          : "/networth/sparplan",
      ),
    getPortfolioSparplan: (portfolioId: string, includeSales?: boolean) =>
      request<SparplanStats>(
        "GET",
        `/portfolios/${portfolioId}/sparplan${includeSales ? "?includeSales=true" : ""}`,
      ),
    getNetWorthHistory: (
      range = "1y",
      opts?: { include?: string[]; exclude?: string[]; holderId?: string },
    ) => {
      const params = new URLSearchParams({ range });
      if (opts?.include?.length) params.set("include", opts.include.join(","));
      if (opts?.exclude?.length) params.set("exclude", opts.exclude.join(","));
      if (opts?.holderId) params.set("holderId", opts.holderId);
      return request<HistoryPoint[]>("GET", `/networth/history?${params.toString()}`);
    },
    /** Whether 1D/7D intraday history exists yet (≥2 captures in the last 7 days). */
    getIntradayStatus: () => request<{ hasIntraday: boolean }>("GET", "/networth/intraday-status"),
    getPortfolioHistory: (portfolioId: string, range = "1y") =>
      request<HistoryPoint[]>(
        "GET",
        `/portfolios/${portfolioId}/history?range=${encodeURIComponent(range)}`,
      ),
    getInsights: (range = "all", opts?: { holderId?: string; portfolioId?: string }) => {
      const params = new URLSearchParams({ range });
      if (opts?.holderId) params.set("holderId", opts.holderId);
      if (opts?.portfolioId) params.set("portfolioId", opts.portfolioId);
      return request<InsightsResponse>("GET", `/insights?${params.toString()}`);
    },

    listPortfolios: () => request<Portfolio[]>("GET", "/portfolios"),
    listPortfolioValues: () =>
      request<{ id: string; netWorth: string }[]>("GET", "/portfolios/values"),
    createPortfolio: (input: PortfolioInput) => request<Portfolio>("POST", "/portfolios", input),
    updatePortfolio: (portfolioId: string, input: Partial<PortfolioInput>) =>
      request<Portfolio>("PATCH", `/portfolios/${portfolioId}`, input),
    deletePortfolio: (portfolioId: string) => request<void>("DELETE", `/portfolios/${portfolioId}`),

    // Financed-gold (cicilan) loans: depart from the repayment schedule.
    listLoans: (portfolioId: string) =>
      request<LoanOption[]>("GET", `/portfolios/${portfolioId}/loans`),
    skipInstallment: (portfolioId: string, loanId: string, n: number) =>
      request<void>("POST", `/portfolios/${portfolioId}/loans/${loanId}/installments/${n}/skip`),
    unskipInstallment: (portfolioId: string, loanId: string, n: number) =>
      request<void>("DELETE", `/portfolios/${portfolioId}/loans/${loanId}/installments/${n}/skip`),
    payoffLoan: (portfolioId: string, loanId: string, input: { date: string; fees?: string }) =>
      request<{ principal: string }>(
        "POST",
        `/portfolios/${portfolioId}/loans/${loanId}/payoff`,
        input,
      ),
    reopenLoan: (portfolioId: string, loanId: string) =>
      request<void>("DELETE", `/portfolios/${portfolioId}/loans/${loanId}/payoff`),

    listAccountHolders: () => request<AccountHolder[]>("GET", "/account-holders"),
    createAccountHolder: (input: AccountHolderInput) =>
      request<AccountHolder>("POST", "/account-holders", input),
    updateAccountHolder: (holderId: string, input: Partial<AccountHolderInput>) =>
      request<AccountHolder>("PATCH", `/account-holders/${holderId}`, input),
    deleteAccountHolder: (holderId: string) =>
      request<void>("DELETE", `/account-holders/${holderId}`),
    /** Sets the display order of the caller's holders from the position in `ids` (all of them). */
    reorderAccountHolders: (ids: string[]) =>
      request<void>("PUT", "/account-holders/order", { ids }),
    /** Sets the display order of one holder's depots from the position in `ids` (all of them). */
    reorderHolderPortfolios: (holderId: string, ids: string[]) =>
      request<void>("PUT", `/account-holders/${holderId}/portfolios/order`, { ids }),

    getLossCarryforward: (holderId: string, taxYear: number) =>
      request<LossCarryforwardResponse>(
        "GET",
        `/account-holders/${holderId}/loss-carryforward?taxYear=${taxYear}`,
      ),
    setLossCarryforward: (
      holderId: string,
      data: { taxYear: number; entries: LossCarryforwardEntry[] },
    ) =>
      request<LossCarryforwardResponse>(
        "PUT",
        `/account-holders/${holderId}/loss-carryforward`,
        data,
      ),

    /** Every row of a portfolio, newest first, as one array — the explicit `?all=1`
     *  export read (audit D5), hard-capped server-side (an `x-result-truncated` header
     *  marks a capped response). Without `all=1` the endpoint returns the first page
     *  object instead; prefer {@link listTransactionsPaginated}, or
     *  {@link listTransactionsByIds} to look up specific rows.
     *  `convertTo` requests a per-row `displayRate`/`displayCurrency` (trade-date FX into
     *  that currency) alongside each row's native amount — see issue #465.
     *  Returns the rows plus `truncatedAt` (the server cap when the list was cut short, from
     *  the `x-result-truncated` header) so an export never presents a capped list as whole. */
    listTransactions: async (
      portfolioId: string,
      convertTo?: string,
      opts?: RequestOptions,
    ): Promise<CappedList<Transaction>> => {
      const params = new URLSearchParams({ all: "1" });
      if (convertTo) params.set("convertTo", convertTo);
      const { data, headers } = await requestWithHeaders<Transaction[]>(
        "GET",
        `/portfolios/${portfolioId}/transactions?${params}`,
        undefined,
        opts,
      );
      const cap = Number(headers?.get("x-result-truncated"));
      const fxMissingCurrencies = fxMissingFromHeaders(headers);
      return {
        rows: data,
        truncatedAt: Number.isFinite(cap) && cap > 0 ? cap : null,
        ...(fxMissingCurrencies.length > 0 ? { fxMissingCurrencies } : {}),
      };
    },
    /** Paginated variant: returns one page + total count. Enrichment only runs on the
     *  returned page, so this is ~10× faster than fetching all 945+ rows. Accepts optional
     *  filter params (`type`, `year`, `q`) that are passed to the server and returns
     *  summary aggregates and available years when requested. */
    listTransactionsPaginated: (
      portfolioId: string,
      page: number,
      pageSize = 25,
      convertTo?: string,
      type?: string,
      year?: string,
      q?: string,
      instrumentId?: string,
      opts?: RequestOptions,
      status?: "draft",
      fee?: FeeFilter,
    ) => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      setFeeFilter(params, fee);
      if (convertTo) params.set("convertTo", convertTo);
      if (status) params.set("status", status);
      if (type) params.set("type", type);
      if (year) params.set("year", year);
      if (q) params.set("q", q);
      if (instrumentId) params.set("instrumentId", instrumentId);
      return requestWithHeaders<{
        rows: Transaction[];
        total: number;
        summary?: {
          totalInvested: string;
          totalProceeds: string;
          totalIncome: string;
          /** Currencies excluded from these totals for lack of an FX rate (audit B2). */
          fxMissingCurrencies?: string[];
        };
        years?: string[];
        draftCount?: number;
        monthCounts?: Record<string, number>;
        /** Currencies the server could not convert (no FX rate) — read from the
         *  `x-fx-missing-currencies` header. */
        fxMissingCurrencies?: string[];
      }>("GET", `/portfolios/${portfolioId}/transactions?${params}`, undefined, opts).then(
        ({ data: d, headers }) => {
          const fxMissingCurrencies = fxMissingFromHeaders(headers);
          const page = validated(
            paginatedTransactionsResponseSchema,
            "/portfolios/:id/transactions",
            d,
          );
          return {
            ...page,
            ...(fxMissingCurrencies.length > 0 ? { fxMissingCurrencies } : {}),
          };
        },
      );
    },
    /** Aggregate paginated transactions across all portfolios (networth scope).
     *  Same enrichment + filter pattern as the per-portfolio paginated variant. */
    listNetworthTransactionsPaginated: (
      page: number,
      pageSize = 25,
      type?: string,
      year?: string,
      q?: string,
      instrumentId?: string,
      status?: "draft",
      fee?: FeeFilter,
    ) => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      setFeeFilter(params, fee);
      if (status) params.set("status", status);
      if (type) params.set("type", type);
      if (year) params.set("year", year);
      if (q) params.set("q", q);
      if (instrumentId) params.set("instrumentId", instrumentId);
      return requestWithHeaders<{
        rows: Transaction[];
        total: number;
        summary?: {
          totalInvested: string;
          totalProceeds: string;
          totalIncome: string;
          /** Currencies excluded from these totals for lack of an FX rate (audit B2). */
          fxMissingCurrencies?: string[];
        };
        years?: string[];
        draftCount?: number;
        monthCounts?: Record<string, number>;
        /** Currencies the server could not convert (no FX rate) — read from the
         *  `x-fx-missing-currencies` header. */
        fxMissingCurrencies?: string[];
      }>("GET", `/networth/transactions?${params}`).then(({ data: d, headers }) => {
        const fxMissingCurrencies = fxMissingFromHeaders(headers);
        const page = validated(
          paginatedNetworthTransactionsResponseSchema,
          "/networth/transactions",
          d,
        );
        return {
          ...page,
          ...(fxMissingCurrencies.length > 0 ? { fxMissingCurrencies } : {}),
        };
      });
    },
    /** Id/portfolio/status of every transaction matching the list filters (no pagination,
     *  no enrichment; capped server-side, `truncatedAt` set when it was). Backs "select all
     *  N matching" — the bulk endpoints take id lists. `portfolioId` omitted → all portfolios. */
    listMatchingTransactionKeys: async (filters: {
      portfolioId?: string;
      type?: string;
      year?: string;
      q?: string;
      instrumentId?: string;
      status?: "draft";
    }) => {
      const params = new URLSearchParams({ all: "1", fields: "ids" });
      for (const k of ["type", "year", "q", "instrumentId", "status"] as const) {
        const v = filters[k];
        if (v) params.set(k, v);
      }
      const path = filters.portfolioId
        ? `/portfolios/${filters.portfolioId}/transactions`
        : "/networth/transactions";
      const { data, headers } = await requestWithHeaders<
        { id: string; portfolioId: string; status: string }[]
      >("GET", `${path}?${params}`);
      const cap = Number(headers?.get("x-result-truncated"));
      const fxMissingCurrencies = fxMissingFromHeaders(headers);
      return {
        rows: data,
        truncatedAt: Number.isFinite(cap) && cap > 0 ? cap : null,
        ...(fxMissingCurrencies.length > 0 ? { fxMissingCurrencies } : {}),
      };
    },
    /** Fetch exactly the given transaction ids, enriched the same way as a normal page —
     *  regardless of pagination/type/year/search scope. Used by "Show flagged only" (#562)
     *  so flagged rows past the currently-loaded page still surface. */
    listTransactionsByIds: (portfolioId: string, ids: string[], convertTo?: string) => {
      const params = new URLSearchParams({ ids: ids.join(",") });
      if (convertTo) params.set("convertTo", convertTo);
      return request<Transaction[]>("GET", `/portfolios/${portfolioId}/transactions?${params}`);
    },
    /** Aggregate variant of {@link listTransactionsByIds} across all portfolios. */
    listNetworthTransactionsByIds: (ids: string[]) =>
      request<Transaction[]>(
        "GET",
        `/networth/transactions?${new URLSearchParams({ ids: ids.join(",") })}`,
      ),
    /** List income-only rows for a portfolio in the given tax year, each with its `instrument`
     *  (lightweight: no sources/document enrichment, see `IncomeYearRow`). */
    listIncomeByYear: (portfolioId: string, year: number) =>
      request<IncomeYearRow[]>("GET", `/portfolios/${portfolioId}/income-year?year=${year}`),
    /** Look up a single FX rate for a given currency pair and date. Returns null when no
     *  rate is available for that pair/date: the caller shows no converted figure, never a 1:1 guess. */
    getFxRate: (from: string, to: string, date: string) =>
      request<{ rate: string | null }>(
        "GET",
        `/fx-rate?from=${encodeURIComponent(from)}&to=${encodeURIComponent(
          to,
        )}&date=${encodeURIComponent(date)}`,
      ),
    createTransaction: (portfolioId: string, input: Omit<TransactionInput, "portfolioId">) =>
      request<Transaction>("POST", `/portfolios/${portfolioId}/transactions`, input),
    updateTransaction: (
      portfolioId: string,
      txId: string,
      input: Omit<TransactionInput, "portfolioId">,
    ) => request<Transaction>("PATCH", `/portfolios/${portfolioId}/transactions/${txId}`, input),
    deleteTransaction: (portfolioId: string, txId: string) =>
      request<void>("DELETE", `/portfolios/${portfolioId}/transactions/${txId}`),
    /** Set a transaction's visibility status (archive a phantom, mark a reward-funded
     * buy cash_neutral, or restore to normal) without re-sending the whole row. */
    setTransactionStatus: (portfolioId: string, txId: string, status: TransactionStatus) =>
      request<Transaction>("PATCH", `/portfolios/${portfolioId}/transactions/${txId}/status`, {
        status,
      }),
    bulkDeleteTransactions: (portfolioId: string, ids: string[]) =>
      request<{ deleted: number }>("POST", `/portfolios/${portfolioId}/transactions/bulk-delete`, {
        ids,
      }),
    /** Resolve draft transactions (from a sync/import) in bulk: "confirm" (→ normal, starts
     * counting) or "discard" (→ archived, kept but excluded from every derivation). One
     * request for N ids — used for both single-row and batch actions. */
    resolveDraftTransactions: (portfolioId: string, ids: string[], action: "confirm" | "discard") =>
      request<{ updated: number }>(
        "POST",
        `/portfolios/${portfolioId}/transactions/resolve-drafts`,
        { ids, action },
      ),
    /** Confirm a single draft transaction (→ normal). */
    confirmDraftTransaction: (portfolioId: string, txId: string) =>
      request<{ updated: number }>(
        "POST",
        `/portfolios/${portfolioId}/transactions/resolve-drafts`,
        { ids: [txId], action: "confirm" },
      ),
    /** Discard a single draft transaction (→ archived). */
    discardDraftTransaction: (portfolioId: string, txId: string) =>
      request<{ updated: number }>(
        "POST",
        `/portfolios/${portfolioId}/transactions/resolve-drafts`,
        { ids: [txId], action: "discard" },
      ),
    /** Reassign transactions to another portfolio (move a wrong-portfolio import in one
     * action). Rows already in the target, or whose economic identity already exists there,
     * are skipped (`skippedConflicts`); financed-gold legs are skipped (`skippedLoans`). */
    reassignTransactions: (portfolioId: string, ids: string[], targetPortfolioId: string) =>
      request<{ moved: number; skippedConflicts: number; skippedLoans: number }>(
        "POST",
        `/portfolios/${portfolioId}/transactions/reassign`,
        { ids, targetPortfolioId },
      ),
    /** Reassign every transaction an import wrote to another portfolio. */
    reassignImport: (importId: string, targetPortfolioId: string) =>
      request<{ moved: number; skippedConflicts: number; skippedLoans: number }>(
        "POST",
        `/imports/${importId}/reassign`,
        { targetPortfolioId },
      ),
    /** Record a fund merger (Fondsverschmelzung) as an atomic sell+buy pair.
     *  Also creates a corporate_actions reference row for cross-portfolio discoverability. */
    createMerger: (portfolioId: string, input: Omit<MergerInput, "portfolioId">) =>
      request<{ transactions: Transaction[]; corporateAction: CorporateAction }>(
        "POST",
        `/portfolios/${portfolioId}/mergers`,
        input,
      ),
    /** Read-only preview of merging two duplicate transactions — validates the guardrails
     * (same instrument, compatible type, no loan legs) and returns what the merged result
     * would look like, without writing anything. */
    previewMergeTransactions: (portfolioId: string, survivorId: string, absorbedId: string) =>
      request<MergePreview>(
        "GET",
        `/portfolios/${portfolioId}/transactions/merge-preview?survivorId=${survivorId}&absorbedId=${absorbedId}`,
      ),
    /** Merge two duplicate transactions (manual recovery when cross-source dedup misses a
     * pair). `survivorId` keeps its core economic fields; `absorbedId`'s sources/documents
     * fold in and it is deleted. */
    mergeTransactions: (portfolioId: string, survivorId: string, absorbedId: string) =>
      request<{ survivorId: string }>("POST", `/portfolios/${portfolioId}/transactions/merge`, {
        survivorId,
        absorbedId,
      }),

    getQuote: (ref: QuoteRef) =>
      request<Quote>(
        "GET",
        `/quotes?${new URLSearchParams({
          symbol: ref.symbol,
          market: ref.market,
          assetClass: ref.assetClass,
          currency: ref.currency,
        }).toString()}`,
      ),

    searchInstruments: (q?: string) =>
      request<Instrument[]>("GET", `/instruments${q ? `?q=${encodeURIComponent(q)}` : ""}`),

    /**
     * User-scoped global search across instruments (owned-first, with catalog fallback)
     * and transactions (matched by description / tags).  The `holderId` facet narrows
     * the transaction and owned-instrument results to a specific account holder's
     * portfolios.  Results are grouped: `instruments` and `transactions`.
     */
    globalSearch: (params: { q: string; holderId?: string; types?: string[]; limit?: number }) => {
      const p = new URLSearchParams({ q: params.q });
      if (params.holderId) p.set("holderId", params.holderId);
      if (params.limit != null) p.set("limit", String(params.limit));
      if (params.types && params.types.length > 0) {
        // Repeat the param for each type (array-in-querystring).
        for (const t of params.types) p.append("types", t);
      }
      return request<GlobalSearchResult>("GET", `/search?${p.toString()}`);
    },
    /** Discover instruments from market data (ticker/name search or ISIN). */
    lookupInstruments: (q: string) =>
      request<InstrumentSearchResult[]>("GET", `/instruments/lookup?q=${encodeURIComponent(q)}`),
    getInstrument: (id: string) => request<Instrument>("GET", `/instruments/${id}`),
    getInstrumentHistory: (id: string, range = "1y") =>
      request<Candle[]>("GET", `/instruments/${id}/history?range=${encodeURIComponent(range)}`),
    /** Fundamentals for the instrument detail view; null for unsupported asset classes
     *  (gold, bond, mutual_fund, crypto, cash) or when the provider has no data. */
    getInstrumentFundamentals: (id: string) =>
      request<InstrumentFundamentals | null>("GET", `/instruments/${id}/fundamentals`),
    createInstrument: (input: InstrumentInput) =>
      request<Instrument>("POST", "/instruments", input),
    /** Update an instrument's identifiers (ISIN, WKN, symbol, name, assetClass, market)
     *  and/or bond terms (admin-gated). */
    updateInstrument: (
      id: string,
      patch: {
        isin?: string | null;
        wkn?: string | null;
        symbol?: string;
        name?: string;
        assetClass?: string;
        market?: string;
        faceValue?: string | null;
        couponRate?: string | null;
        couponSchedule?: string | null;
        /** Floating-rate coupon schedule; null clears it. */
        couponRateSchedule?: BondCouponRateSchedule | null;
        maturityDate?: string | null;
        /** Fraction 0–1; null clears the override. */
        partialExemptionRate?: string | null;
      },
    ) => request<Instrument>("PATCH", `/instruments/${id}`, patch),
    /** Set (or, with `price: null`, clear) an instrument's manual price — not
     *  admin-gated, unlike updateInstrument's bond-terms patch. */
    setManualPrice: (id: string, price: string | null) =>
      request<Instrument>("PUT", `/instruments/${id}/manual-price`, { price }),
    /** On-demand Börse Frankfurt enrichment — returns results with ISIN + WKN. */
    enrichInstruments: (q: string) =>
      request<InstrumentSearchResult[]>("GET", `/instruments/enrich?q=${encodeURIComponent(q)}`),
    /** Configured gold buyback sources for the manual-entry gold flow. */
    getGoldSources: () => request<GoldSource[]>("GET", "/instruments/gold-sources"),

    createCorporateAction: (input: CorporateActionInput) =>
      request<CorporateAction>("POST", "/corporate-actions", input),
    updateCorporateAction: (id: string, input: Partial<CorporateActionInput>) =>
      request<CorporateAction>("PATCH", `/corporate-actions/${id}`, input),
    deleteCorporateAction: (id: string) => request<void>("DELETE", `/corporate-actions/${id}`),
    listCorporateActions: (instrumentId: string, type?: string) => {
      const qs = type ? `?type=${encodeURIComponent(type)}` : "";
      return request<CorporateAction[]>(
        "GET",
        `/instruments/${instrumentId}/corporate-actions${qs}`,
      );
    },

    getHoldings: (portfolioId: string) =>
      request<HoldingsResult>("GET", `/portfolios/${portfolioId}/holdings`),
    getAnomalies: (portfolioId: string) =>
      request<AnomaliesResult>("GET", `/portfolios/${portfolioId}/anomalies`),
    /** Aggregate variant of {@link getAnomalies} across all of the user's portfolios — backs
     *  the "Needs review" banner/chip in the all-portfolios Activity view (#562). */
    getNetworthAnomalies: () => request<AnomaliesResult>("GET", "/networth/anomalies"),
    /** Persistently dismiss a transaction-scoped anomaly (e.g. an accepted negative_cash). */
    dismissAnomaly: (portfolioId: string, transactionId: string, code: string) =>
      request<void>("POST", `/portfolios/${portfolioId}/anomalies/dismiss`, {
        transactionId,
        code,
      }),
    /** Undo a previously-dismissed anomaly (it reappears if still derived). */
    undismissAnomaly: (portfolioId: string, transactionId: string, code: string) =>
      request<void>("DELETE", `/portfolios/${portfolioId}/anomalies/dismiss`, {
        transactionId,
        code,
      }),
    /** Dismiss portfolio-level anomalies until their figure changes (409 if it already has). */
    dismissPortfolioAnomalies: (portfolioId: string, items: PortfolioAnomalyRef[]) =>
      request<void>("POST", `/portfolios/${portfolioId}/anomalies/dismiss`, { items }),
    /** Show dismissed portfolio-level anomalies again. */
    undismissPortfolioAnomalies: (portfolioId: string, items: PortfolioAnomalyRef[]) =>
      request<void>("DELETE", `/portfolios/${portfolioId}/anomalies/dismiss`, { items }),
    getSummary: (
      portfolioId: string,
      costBasis?: "purchase_price" | "total_paid",
      opts?: RequestOptions,
    ) =>
      request<PortfolioSummary>(
        "GET",
        costBasis
          ? `/portfolios/${portfolioId}/summary?costBasis=${costBasis}`
          : `/portfolios/${portfolioId}/summary`,
        undefined,
        opts,
      ).then((d) => validated(portfolioSummaryResponseSchema, "/portfolios/:id/summary", d)),
    getPerformance: (portfolioId: string) =>
      request<PortfolioPerformance>("GET", `/portfolios/${portfolioId}/performance`),

    // --- Allocation targets ---
    /** Fetch saved target weights for a portfolio-scoped dimension. */
    getPortfolioTargets: (portfolioId: string, dimension: string) =>
      request<TargetWeight[]>(
        "GET",
        `/portfolios/${portfolioId}/targets?dimension=${encodeURIComponent(dimension)}`,
      ),
    /**
     * Replace the entire target-weight set for a portfolio + dimension (atomic).
     * `targets` must sum to ~100. Passing an empty array clears all targets for
     * that (portfolioId, dimension) scope.
     */
    putPortfolioTargets: (portfolioId: string, dimension: string, targets: TargetWeight[]) =>
      request<TargetWeight[]>("PUT", `/portfolios/${portfolioId}/targets`, { dimension, targets }),
    /** Fetch saved aggregate (networth-level) target weights for a dimension. */
    getNetworthTargets: (dimension: string) =>
      request<TargetWeight[]>(
        "GET",
        `/networth/targets?dimension=${encodeURIComponent(dimension)}`,
      ),
    /**
     * Replace the aggregate (networth-level) target-weight set for a dimension (atomic).
     */
    putNetworthTargets: (dimension: string, targets: TargetWeight[]) =>
      request<TargetWeight[]>("PUT", "/networth/targets", { dimension, targets }),

    /**
     * What-if: split `newCash` (positive decimal string, display currency) over the buckets
     * currently under target. Computed server-side by core; omit `portfolioId` for all portfolios.
     */
    getRebalancingPlan: (dimension: string, newCash: string, portfolioId?: string) => {
      const params = new URLSearchParams({ dimension, newCash });
      return request<RebalancingPlan>(
        "GET",
        portfolioId
          ? `/portfolios/${portfolioId}/rebalancing?${params.toString()}`
          : `/networth/rebalancing?${params.toString()}`,
      );
    },

    getTrades: (
      portfolioId: string,
      method: TradeMethod = "average",
      costBasis?: "purchase_price" | "total_paid",
    ) => {
      const params = new URLSearchParams({ method });
      if (costBasis) params.set("costBasis", costBasis);
      return request<TradeLog>("GET", `/portfolios/${portfolioId}/trades?${params.toString()}`);
    },
    getNetWorthTrades: (
      method: TradeMethod = "average",
      costBasis?: "purchase_price" | "total_paid",
      holderId?: string,
    ) => {
      const params = new URLSearchParams({ method });
      if (costBasis) params.set("costBasis", costBasis);
      if (holderId) params.set("holderId", holderId);
      return request<TradeLog>("GET", `/networth/trades?${params.toString()}`);
    },

    /**
     * German Sparerpauschbetrag headroom + harvest suggestions for a single portfolio.
     * The portfolio's own `taxAllowanceAnnual` (per-depot Freistellungsauftrag allocation)
     * must be configured, otherwise the API returns 422 (tax_allowance_not_configured).
     * The response includes `holderDistribution` showing how much of the holder's cap
     * is allocated across their depots.
     */
    getPortfolioTax: (portfolioId: string, year?: number) => {
      const params = new URLSearchParams();
      if (year !== undefined) params.set("year", String(year));
      const qs = params.toString();
      return request<PortfolioTaxSummary>(
        "GET",
        `/portfolios/${portfolioId}/tax${qs ? `?${qs}` : ""}`,
      );
    },

    /** One row per calendar year across all portfolios (or one holder's), docs/years.md. */
    getNetworthYears: (holderId?: string, costBasis?: "purchase_price" | "total_paid") => {
      const params = new URLSearchParams();
      if (holderId) params.set("holderId", holderId);
      if (costBasis) params.set("costBasis", costBasis);
      const qs = params.toString();
      return request<YearLedger>("GET", `/networth/years${qs ? `?${qs}` : ""}`).then((d) =>
        validated(yearLedgerResponseSchema, "/networth/years", d),
      );
    },

    /** The same for one portfolio, in its base currency (tax is a holder figure). */
    getPortfolioYears: (portfolioId: string, costBasis?: "purchase_price" | "total_paid") =>
      request<YearLedger>(
        "GET",
        `/portfolios/${portfolioId}/years${costBasis ? `?costBasis=${costBasis}` : ""}`,
      ).then((d) => validated(yearLedgerResponseSchema, "/portfolios/:id/years", d)),

    /** Costs across all portfolios (or one holder's), in the display currency (docs/fees.md). */
    getNetworthFees: (holderId?: string, year?: number) => {
      const params = new URLSearchParams();
      if (holderId) params.set("holderId", holderId);
      if (year !== undefined) params.set("year", String(year));
      const qs = params.toString();
      return request<FeesReport>("GET", `/networth/fees${qs ? `?${qs}` : ""}`).then((d) =>
        validated(feesResponseSchema, "/networth/fees", d),
      );
    },

    /** Costs of one portfolio, in its base currency (docs/fees.md). */
    getPortfolioFees: (portfolioId: string, year?: number) =>
      request<FeesReport>(
        "GET",
        `/portfolios/${portfolioId}/fees${year !== undefined ? `?year=${year}` : ""}`,
      ).then((d) => validated(feesResponseSchema, "/portfolios/:id/fees", d)),

    /**
     * Aggregated German tax summary across all of the user's portfolios, grouped by
     * holder. Only holders where at least one portfolio has a `taxAllowanceAnnual` (FSA
     * allocation) are returned. Each entry includes a `distribution` field showing how
     * much of the holder's per-person cap is allocated across their depots.
     * Optionally filter to a single holder via `holderId`.
     */
    getNetworthTax: (year?: number, holderId?: string) => {
      const params = new URLSearchParams();
      if (year !== undefined) params.set("year", String(year));
      if (holderId !== undefined) params.set("holderId", holderId);
      const qs = params.toString();
      return request<TaxSummaryHolder[]>("GET", `/networth/tax${qs ? `?${qs}` : ""}`);
    },

    /**
     * The German figures for each holder's tax year (docs/tax.md "Year summary"): gains and
     * losses per pot, Teilfreistellung amounts, income by kind, tax withheld, foreign tax by
     * country and the estimated tax split, next to the same allowance usage and FSA
     * distribution as GET /networth/tax. Optionally one holder.
     */
    getNetworthTaxSummary: (year?: number, holderId?: string) => {
      const params = new URLSearchParams();
      if (year !== undefined) params.set("year", String(year));
      if (holderId !== undefined) params.set("holderId", holderId);
      const qs = params.toString();
      return request<TaxYearSummaryEntry[]>(
        "GET",
        `/networth/tax/summary${qs ? `?${qs}` : ""}`,
      ).then((d) => validated(taxYearSummaryResponseSchema, "/networth/tax/summary", d));
    },

    // `force` re-imports a file the server would otherwise dedup against an earlier import
    // (e.g. the user deleted some of those transactions and wants them back). Survivors are
    // re-flagged at confirm time, so this never silently creates true duplicates (#229).
    importCsv: (
      content: string,
      filename?: string,
      format: "auto" | "generic" | "dkb" | "ibkr" | "ibkr-xml" | "coinbase" | "tr-csv" = "auto",
      force = false,
      batchId?: string,
      portfolioId?: string,
    ) =>
      request<CsvImportResult>("POST", `/imports/csv${uploadQuery(force, batchId, portfolioId)}`, {
        content,
        filename,
        format,
      }),
    importScreenshot: (
      file: File | Blob,
      force = false,
      batchId?: string,
      portfolioId?: string,
    ) => {
      const form = new FormData();
      // name hint for filename preservation; mime comes from the file part itself.
      form.append("file", file, (file as File).name ?? "upload");
      return request<ScreenshotImportResult>(
        "POST",
        `/imports/screenshot${uploadQuery(force, batchId, portfolioId)}`,
        form,
      );
    },
    confirmImport: (
      importId: string,
      transactions: ParsedTransaction[],
      contracts: ParsedGoldContract[] = [],
      portfolioId?: string,
      acknowledgeAccountMismatch = false,
      acknowledgeDuplicates = false,
      resolutions: DuplicateResolution[] = [],
    ) =>
      request<{
        confirmed: number;
        transactions: Transaction[];
        likelyDuplicates: number;
        /** Duplicates of *pending* (unconfirmed) rows — these always need an explicit decision. */
        pendingDuplicates?: number;
        enriched: number;
        skipped: number;
      }>("POST", `/imports/${importId}/confirm`, {
        portfolioId,
        transactions,
        contracts,
        acknowledgeAccountMismatch,
        acknowledgeDuplicates,
        resolutions,
      }),
    /**
     * Materialize a staged import's parsed drafts into the chosen portfolio as `status='draft'`
     * transactions (the upload "confirm portfolio" step). Reads the server-stored drafts — it
     * never re-parses, so an account-mismatch acknowledge does not re-run a vision LLM. The
     * server returns a 409 `account_mismatch` verdict unless `acknowledgeAccountMismatch` is set.
     */
    materializeImport: (
      importId: string,
      portfolioId: string,
      acknowledgeAccountMismatch = false,
      acknowledgeDuplicates = false,
      resolutions: DuplicateResolution[] = [],
    ) =>
      request<{
        importId: string;
        materialized: boolean;
        portfolioId: string;
        materializedCount: number;
        enrichedCount: number;
      }>("POST", `/imports/${importId}/materialize`, {
        portfolioId,
        acknowledgeAccountMismatch,
        acknowledgeDuplicates,
        resolutions,
      }),
    /**
     * Read-only pre-flight for the upload modal's Confirm: for each (importId, portfolioId)
     * the user is about to commit, ask whether the file's detected account conflicts with the
     * *selected* portfolio — the same verdict the materialize/confirm guards apply. Returns only
     * the conflicting units so the modal can show the warning in place instead of as a
     * post-close toast. Writes nothing. (#197)
     */
    checkAccounts: (units: { importId: string; portfolioId: string }[]) =>
      request<{ mismatches: ({ importId: string } & AccountMismatch)[] }>(
        "POST",
        `/imports/account-check`,
        { units },
      ),
    /**
     * Preview which drafts in an import economically duplicate (or enrich) transactions in
     * the chosen portfolio — without persisting anything. Call this when the user selects or
     * changes the target portfolio in the review screen so badges appear before Confirm (#259).
     */
    checkImportDuplicates: (importId: string, portfolioId: string) =>
      request<{ annotations: DuplicateAnnotation[] }>("POST", `/imports/${importId}/duplicates`, {
        portfolioId,
      }),
    /** `batchId` narrows the list to one upload batch. */
    listImports: (batchId?: string) =>
      request<ImportRecord[]>(
        "GET",
        batchId ? `/imports?batchId=${encodeURIComponent(batchId)}` : "/imports",
      ),
    /** Change a draft import's target depot (409 `import_not_draft` once it is not a draft). */
    updateImportPortfolio: (importId: string, portfolioId: string) =>
      request<ImportRecord>("PATCH", `/imports/${importId}`, { portfolioId }),
    /** Safety net: event types that reached the importer but have no mapping yet. */
    getUnmappedEventTypes: () => request<UnmappedEventType[]>("GET", "/imports/unmapped-types"),
    /** Admin: unmapped broker events of every user that has any. */
    getAdminUnmappedEventTypes: () =>
      request<AdminUnmappedEventTypes[]>("GET", "/admin/imports/unmapped-types"),
    /** Fetch a single import with its parsed drafts (to review a staged draft). */
    getImport: (importId: string) => request<ImportDetail>("GET", `/imports/${importId}`),
    /** Discard a draft import (draft → discarded). */
    discardImport: (importId: string) => request<void>("POST", `/imports/${importId}/discard`),
    /** Close an assistant draft whose one transaction was added by hand: the draft becomes
     *  `confirmed` and linked to that transaction (nothing is written from the draft). */
    resolveImportManually: (importId: string, transactionId: string) =>
      request<ResolveImportManuallyResult>("POST", `/imports/${importId}/resolve-manual`, {
        transactionId,
      }),
    /** Undo an import: remove any transactions it wrote, then mark it discarded. */
    deleteImport: (importId: string) =>
      request<{ removed: number }>("DELETE", `/imports/${importId}`),
    /** Hard-delete a discarded import row (no-op on its already-removed children). */
    clearImport: (importId: string) => request<void>("DELETE", `/imports/${importId}/clear`),
    /** Batch hard-delete of discarded imports (one request — used by "clear all"). */
    bulkClearImports: (ids: string[]) =>
      request<{ cleared: number }>("POST", `/imports/bulk-clear`, { ids }),
    /** Batch delete a mixed selection of imports in one request (avoids the N-per-row
     *  delete + refresh fan-out that trips the rate limiter). Dispatches per status server
     *  side: draft → discard, confirmed → undo, discarded → clear. Two-step semantics:
     *  undo/discard leave the row `discarded`; a follow-up call on those ids clears them. */
    bulkDeleteImports: (ids: string[]) =>
      request<{
        discarded: number;
        undone: number;
        cleared: number;
        removedTransactions: number;
      }>("POST", `/imports/bulk-delete`, { ids }),
    /** Return a signed URL for the retained source document of an import (#231). */
    getImportDocumentUrl: (importId: string) =>
      request<DocumentUrlResponse>("GET", `/imports/${importId}/document-url`),
    /** Return a signed URL for the retained source document of a transaction (#231). */
    getTransactionDocumentUrl: (portfolioId: string, txId: string) =>
      request<DocumentUrlResponse>(
        "GET",
        `/portfolios/${portfolioId}/transactions/${txId}/document-url`,
      ),
    /** Return a signed URL for the PDF linked to a specific transaction_sources row (#230).
     * Allows per-leg downloads for split orders (each leg has its own documentId). */
    getSourceDocumentUrl: (portfolioId: string, txId: string, sourceId: string) =>
      request<DocumentUrlResponse>(
        "GET",
        `/portfolios/${portfolioId}/transactions/${txId}/sources/${sourceId}/document-url`,
      ),
    /**
     * Download all retained documents for a portfolio as a single zip archive.
     * Each entry carries a structured, date-first filename so its contents are
     * immediately identifiable (e.g. `2024-03-15_DKB-Depot_buy_VTI.pdf`).
     * Returns a Blob (application/zip) ready for client-side save.
     */
    exportPortfolioDocuments: (portfolioId: string) =>
      requestBlob("GET", `/portfolios/${portfolioId}/documents/export`),

    /**
     * Every transaction the list shows for these filters, as a CSV file (docs/transactions-export.md):
     * one portfolio, or all portfolios when `portfolioId` is omitted. UTF-8 with a BOM,
     * RFC 4180 quoting, formula-guarded cells. Returns a Blob (text/csv) ready to save.
     */
    exportTransactionsCsv: (
      filters: {
        portfolioId?: string;
        type?: string;
        year?: string;
        q?: string;
        instrumentId?: string;
        ids?: string[];
        status?: "draft";
      } & FeeFilter = {},
    ) => {
      const params = new URLSearchParams();
      setFeeFilter(params, filters);
      if (filters.type) params.set("type", filters.type);
      if (filters.year) params.set("year", filters.year);
      if (filters.q) params.set("q", filters.q);
      if (filters.instrumentId) params.set("instrumentId", filters.instrumentId);
      if (filters.ids?.length) params.set("ids", filters.ids.join(","));
      if (filters.status) params.set("status", filters.status);
      const qs = params.toString();
      const base = filters.portfolioId
        ? `/portfolios/${filters.portfolioId}/transactions/export`
        : "/networth/transactions/export";
      return requestBlob("GET", `${base}${qs ? `?${qs}` : ""}`);
    },

    // --- Tax-reports inbox: account-level documents (TR postbox fetch + user uploads) that
    // don't belong to any single transaction — see storage/inbox.ts on the API side. -------
    /** List the current user's inbox documents, newest first (defaults to tax reports).
     *  `portfolioId` scopes to one account (e.g. the app-wide portfolio switcher). */
    listDocuments: (category?: DocumentCategory, portfolioId?: string) => {
      const params = new URLSearchParams();
      if (category) params.set("category", category);
      if (portfolioId) params.set("portfolioId", portfolioId);
      const qs = params.toString();
      return request<InboxDocument[]>("GET", `/documents${qs ? `?${qs}` : ""}`);
    },
    /** Signed URL for downloading an inbox document. */
    getDocumentUrl: (documentId: string) =>
      request<DocumentUrlResponse>("GET", `/documents/${documentId}/url`),
    /** Upload a tax PDF straight into the inbox. `portfolioId` is required — every inbox
     *  document must be associated with the account it covers. */
    uploadDocument: (
      file: File | Blob,
      opts: { category?: DocumentCategory; taxYear?: number; portfolioId: string },
    ) => {
      const form = new FormData();
      form.append("file", file, (file as File).name ?? "document.pdf");
      if (opts.category) form.append("category", opts.category);
      if (opts.taxYear != null) form.append("taxYear", String(opts.taxYear));
      form.append("portfolioId", opts.portfolioId);
      return request<{
        id: string;
        duplicate: boolean;
        category: DocumentCategory;
        taxYear: number | null;
        /** Where the stored copy is filed: for a duplicate, the existing row's depot. */
        portfolioId: string | null;
      }>("POST", "/documents", form);
    },
    /** File a stored inbox document under another depot and/or tax year (`taxYear: null`
     *  clears it). `portfolioId` must be one of the caller's portfolios. */
    updateDocument: (
      documentId: string,
      patch: { taxYear?: number | null; portfolioId?: string },
    ) => request<InboxDocument>("PATCH", `/documents/${documentId}`, patch),
    /** Delete an inbox document (removes the stored file too). */
    deleteDocument: (documentId: string) => request<void>("DELETE", `/documents/${documentId}`),
    /**
     * Enrich an already-confirmed transaction with a richer draft (e.g. PDF after CSV) (#230).
     *
     * Sends the full draft payload rather than a draftIndex — avoids the ambiguity between the
     * 409's draftIndex (into the confirm-subset) and the enrich route's stored-draft array.
     */
    enrichImport: (
      importId: string,
      enrichments: Array<{ draft: ParsedTransaction; targetTransactionId: string }>,
      portfolioId?: string,
    ) =>
      request<{ enriched: number; skipped: number[] }>("POST", `/imports/${importId}/enrich`, {
        portfolioId,
        enrichments,
      }),

    /**
     * AI-assisted entry: store transactions as a *draft import* (nothing is committed; the user
     * confirms them in the import review screen). Needs a write-scoped credential.
     */
    proposeTransactions: (body: ProposeTransactionsBody) =>
      request<ProposeTransactionsResult>("POST", "/imports/propose", body),

    // --- In-app assistant (docs/assistant.md) ---
    getAssistantStatus: () => request<AssistantStatus>("GET", "/assistant/status"),
    /** Stored conversations (empty unless the user opted in to keeping history). */
    listAssistantConversations: () =>
      request<{ conversations: AssistantConversationSummary[] }>("GET", "/assistant/conversations"),
    getAssistantConversation: (id: string) =>
      request<AssistantConversation>("GET", `/assistant/conversations/${encodeURIComponent(id)}`),
    deleteAssistantConversation: (id: string) =>
      request<void>("DELETE", `/assistant/conversations/${encodeURIComponent(id)}`),
    deleteAllAssistantConversations: () =>
      request<{ deleted: number }>("DELETE", "/assistant/conversations"),
    /**
     * Stream one chat turn as typed events. No client-side timeout (a turn can run several
     * model calls); the caller stops it with `signal`, which aborts the request and — through
     * the same-origin proxy — the server-side model call. Non-2xx answers throw an
     * {@link ApiError} before any event (400 invalid_request, 429 assistant_rate_limited,
     * 503 chat_not_configured, …).
     */
    async *streamAssistantChat(
      body: AssistantChatRequest,
      opts: { signal?: AbortSignal } = {},
    ): AsyncGenerator<AssistantEvent> {
      const token = await config.getToken?.();
      const res = await doFetch(`${config.baseUrl}/assistant/chat`, {
        method: "POST",
        headers: {
          ...config.headers,
          "content-type": "application/json",
          accept: "text/event-stream",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
        signal: opts.signal,
      });
      if (!res.ok) {
        throw new ApiError(res.status, await res.text(), res.headers?.get("retry-after"));
      }
      if (!res.body) throw new ApiError(502, "empty_stream");
      yield* parseAssistantStream(res.body);
    },

    // --- Interactive Brokers ---
    getIbkrConnection: () => request<IbkrConnection>("GET", "/ibkr/connection"),
    connectIbkr: (input: IbkrConnectInput) =>
      request<{ status: IbkrStatus }>("POST", "/ibkr/connection", input),
    syncIbkr: () => request<{ queued: boolean } | IbkrSyncResult>("POST", "/ibkr/connection/sync"),
    reimportIbkr: () => request<{ removed: number }>("POST", "/ibkr/connection/reimport"),
    disconnectIbkr: () => request<void>("DELETE", "/ibkr/connection"),

    // --- Trade Republic ---
    getTrConnection: () => request<TrConnection>("GET", "/tr/connection"),
    connectTr: (input: TrConnectInput) =>
      request<{ status: TrStatus; method: "push" | "authenticator" }>(
        "POST",
        "/tr/connection",
        input,
      ),
    // One-tap renew of an expired/errored connection: reuses the stored phone + PIN, so only
    // the in-app approval is needed. Completes through verifyTr() like a first pairing.
    renewTr: () =>
      request<{ status: TrStatus; method: "push" | "authenticator" }>(
        "POST",
        "/tr/connection/renew",
      ),
    // Abort an in-flight pairing but keep the saved credentials (unlike disconnectTr).
    cancelTrPairing: () => request<void>("POST", "/tr/connection/cancel"),
    // Push accounts send no code: this long-polls until the user approves the login in the TR
    // mobile app (or it is declined / the window expires). Authenticator-app accounts pass
    // the 6-digit `code`; a refused code fails with `code_invalid` and can be retried.
    verifyTr: (input?: { code: string }) =>
      request<{ status: TrStatus }>("POST", "/tr/connection/verify", input),
    syncTr: () => request<{ queued: boolean } | TrSyncResult>("POST", "/tr/connection/sync"),
    reimportTr: () => request<{ removed: number }>("POST", "/tr/connection/reimport"),
    reprocessTrDocuments: () =>
      request<{ processed: number }>("POST", "/tr/connection/reprocess-documents"),
    disconnectTr: () => request<void>("DELETE", "/tr/connection"),
  };
}
