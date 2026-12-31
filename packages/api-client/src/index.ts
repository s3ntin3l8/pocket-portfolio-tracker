import type {
  PortfolioInput,
  TransactionInput,
  MergerInput,
  InstrumentInput,
  CorporateActionInput,
  ParsedTransaction,
  ParsedGoldContract,
  UserUpdate,
  ApiTokenCreate,
  ProviderSettingUpdate,
  ProviderCredentialInput,
  AiTask,
  AiTaskUpdate,
  AiProviderUpdate,
  ProposeTransactionsBody,
  ProposeTransactionsResult,
  ImportSettingsUpdate,
  StorageSettingsUpdate,
  StorageSecretInput,
  DocumentCategory,
  DocumentKind,
  BondCouponRateSchedule,
} from "@portfolio/schema";

import {
  netWorthResponseSchema,
  holdingsIndexResponseSchema,
  taxYearSummaryResponseSchema,
  taxYearDetailResponseSchema,
  networthTaxDetailResponseSchema,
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
export type { DocumentCategory, DocumentKind } from "@portfolio/schema";
export * from "./types-admin.js";
export * from "./types-user.js";
export * from "./types-tax.js";
export * from "./types-fees.js";
export * from "./types-portfolio.js";
export * from "./types-holdings.js";
export * from "./types-performance.js";
export * from "./types-income.js";
export * from "./types-trades.js";
export * from "./types-imports.js";
export * from "./types-brokers.js";
export * from "./errors.js";
export * from "./types-integrity.js";
export * from "./headers.js";
export { DEFAULT_TIMEOUT_MS, LONG_TIMEOUT_MS } from "./request.js";
export type { ApiClientConfig, RequestOptions } from "./request.js";
import { ApiError } from "./errors.js";
import { fxMissingFromHeaders } from "./headers.js";
import {
  createRequester,
  type RequestOptions,
  LONG_TIMEOUT_MS,
  type ApiClientConfig,
} from "./request.js";
import type {
  AdminProvidersResponse,
  AdminAuditEntry,
  AdminAiResponse,
  AdminAiModelsResponse,
  AdminImportSettingsResponse,
  AdminStorageResponse,
  AdminStorageTestResult,
  AdminStats,
  AdminJobsResponse,
  AdminJobRunsResponse,
  AdminUser,
  AdminCreatedUser,
  AdminPasswordReset,
} from "./types-admin.js";
import type {
  IbkrConnection,
  IbkrConnectInput,
  IbkrStatus,
  IbkrSyncResult,
  TrConnection,
  TrConnectInput,
  TrStatus,
  TrSyncResult,
} from "./types-brokers.js";
import type { FeeFilter, YearLedger, FeesReport } from "./types-fees.js";
import type {
  HoldingsIndex,
  HoldingsAsOf,
  NetWorth,
  Transaction,
  IncomeYearRow,
  TransactionStatus,
  MergePreview,
  HoldingsResult,
  AnomaliesResult,
  PortfolioAnomalyRef,
  PortfolioSummary,
  PortfolioPerformance,
} from "./types-holdings.js";
import type {
  CsvImportResult,
  ScreenshotImportResult,
  DuplicateResolution,
  AccountMismatch,
  DuplicateAnnotation,
  ImportRecord,
  UnmappedEventType,
  AdminUnmappedEventTypes,
  ImportDetail,
  ResolveImportManuallyResult,
  DocumentUrlResponse,
  InboxDocument,
} from "./types-imports.js";
import type {
  IncomeStats,
  GoldReport,
  IncomeEvent,
  ContributionStats,
  SparplanStats,
  LoanOption,
} from "./types-income.js";
import type { IntegrityReport } from "./types-integrity.js";
import type { HistoryPoint, InsightsResponse } from "./types-performance.js";
import type {
  Portfolio,
  CorporateAction,
  QuoteRef,
  Quote,
  Instrument,
  GlobalSearchResult,
  InstrumentSearchResult,
  Candle,
  InstrumentFundamentals,
  GoldSource,
  TargetWeight,
  RebalancingPlan,
} from "./types-portfolio.js";
import type {
  LossCarryforwardResponse,
  LossCarryforwardEntry,
  HolderTaxSettingsYear,
  PortfolioTaxAllocationYear,
  PortfolioTaxSummary,
  TaxSummaryHolder,
  TaxYearSummaryEntry,
  PortfolioTaxYearDetail,
  NetworthTaxYearDetail,
} from "./types-tax.js";
import type { TradeMethod, TradeLog } from "./types-trades.js";
import type {
  User,
  ApiToken,
  ApiTokenWithSecret,
  UserPreferences,
  AccountHolder,
  AccountHolderInput,
} from "./types-user.js";

function setFeeFilter(params: URLSearchParams, fee: FeeFilter | undefined) {
  if (fee?.feeKind) params.set("feeKind", fee.feeKind);
  else if (fee?.hasFees) params.set("hasFees", "true");
}

// --- Client --------------------------------------------------------------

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
  const { doFetch, request, requestWithHeaders, validated, requestBlob } = createRequester(config);

  return {
    me: () => request<User>("GET", "/me"),
    updateMe: (input: UserUpdate) => request<User>("PATCH", "/me", input),
    completeOnboarding: () => request<User>("POST", "/me/onboarding/complete"),
    // Deletes the whole account. A local account confirms with its password, a single
    // sign-on account with its e-mail address. 400 confirmation_mismatch, 409 last_admin.
    deleteMe: (input: { password: string } | { email: string }) =>
      request<{ deleted: true }>("DELETE", "/me", input),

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
    /** The last stored report, or null if the checks never ran. Runs nothing. */
    getLastIntegrityReport: async () =>
      (await request<IntegrityReport | undefined>("GET", "/me/integrity/last")) ?? null,
    getPreferences: () => request<UserPreferences>("GET", "/me/preferences"),
    putPreferences: (
      prefs: Partial<{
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

    /** One depot's per-year FSA allocation (docs/tax.md); null when the year has no row. */
    getPortfolioTaxAllocation: (portfolioId: string, taxYear: number) =>
      request<PortfolioTaxAllocationYear>(
        "GET",
        `/portfolios/${portfolioId}/tax-allocation?taxYear=${taxYear}`,
      ),
    /** Replaces the year's allocation; a null deletes the year's row. */
    setPortfolioTaxAllocation: (
      portfolioId: string,
      data: { taxYear: number; taxAllowanceAnnual?: string | null },
    ) =>
      request<PortfolioTaxAllocationYear>("PUT", `/portfolios/${portfolioId}/tax-allocation`, data),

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

    getHolderTaxSettings: (holderId: string, taxYear: number) =>
      request<HolderTaxSettingsYear>(
        "GET",
        `/account-holders/${holderId}/tax-settings?taxYear=${taxYear}`,
      ),
    /** Replaces the year's settings; all three unset deletes them. */
    setHolderTaxSettings: (
      holderId: string,
      data: { taxYear: number } & Partial<Omit<HolderTaxSettingsYear, "taxYear">>,
    ) => request<HolderTaxSettingsYear>("PUT", `/account-holders/${holderId}/tax-settings`, data),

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
     * are skipped (`skippedConflicts`); financed-gold legs are skipped (`skippedLoans`), as are
     * merger legs (`skippedMergers`). */
    reassignTransactions: (portfolioId: string, ids: string[], targetPortfolioId: string) =>
      request<{
        moved: number;
        skippedConflicts: number;
        skippedLoans: number;
        skippedMergers: number;
      }>("POST", `/portfolios/${portfolioId}/transactions/reassign`, { ids, targetPortfolioId }),
    /** Reassign every transaction an import wrote to another portfolio. */
    reassignImport: (importId: string, targetPortfolioId: string) =>
      request<{
        moved: number;
        skippedConflicts: number;
        skippedLoans: number;
        skippedMergers: number;
      }>("POST", `/imports/${importId}/reassign`, { targetPortfolioId }),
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

    /**
     * One tax year's sales (grouped per instrument and day, with their lots) and investment
     * income of one portfolio (docs/tax.md "Year detail").
     */
    getPortfolioTaxDetail: (portfolioId: string, year?: number) =>
      request<PortfolioTaxYearDetail>(
        "GET",
        `/portfolios/${portfolioId}/tax/detail${year !== undefined ? `?year=${year}` : ""}`,
      ).then((d) => validated(taxYearDetailResponseSchema, "/portfolios/:id/tax/detail", d)),

    /** The same per holder entry across the user's portfolios, or for one holder. */
    getNetworthTaxDetail: (year?: number, holderId?: string) => {
      const params = new URLSearchParams();
      if (year !== undefined) params.set("year", String(year));
      if (holderId !== undefined) params.set("holderId", holderId);
      const qs = params.toString();
      return request<NetworthTaxYearDetail[]>(
        "GET",
        `/networth/tax/detail${qs ? `?${qs}` : ""}`,
      ).then((d) => validated(networthTaxDetailResponseSchema, "/networth/tax/detail", d));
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
     * one portfolio, or all portfolios when `portfolioId` is omitted (`holderId` then narrows
     * those to one account holder's). UTF-8 with a BOM, RFC 4180 quoting, formula-guarded
     * cells. Returns a Blob (text/csv) ready to save.
     */
    exportTransactionsCsv: (
      filters: {
        portfolioId?: string;
        holderId?: string;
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
      if (filters.holderId) params.set("holderId", filters.holderId);
      const qs = params.toString();
      const base = filters.portfolioId
        ? `/portfolios/${filters.portfolioId}/transactions/export`
        : "/networth/transactions/export";
      return requestBlob("GET", `${base}${qs ? `?${qs}` : ""}`);
    },

    /**
     * Net contributed and month-end value per month with one column per depot, as a CSV file
     * (docs/contributions-export.md): one depot (in its base currency) when `portfolioId` is
     * given, else every portfolio, or one account holder's with `holderId` (display currency).
     * Returns a Blob (text/csv) ready to save.
     */
    exportContributionsCsv: (opts: { portfolioId?: string; holderId?: string } = {}) => {
      if (opts.portfolioId) {
        return requestBlob("GET", `/portfolios/${opts.portfolioId}/contributions/export`);
      }
      const qs = opts.holderId ? `?${new URLSearchParams({ holderId: opts.holderId })}` : "";
      return requestBlob("GET", `/networth/contributions/export${qs}`);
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
      opts: {
        category?: DocumentCategory;
        taxYear?: number;
        portfolioId: string;
        kind?: DocumentKind;
      },
    ) => {
      const form = new FormData();
      form.append("file", file, (file as File).name ?? "document.pdf");
      if (opts.category) form.append("category", opts.category);
      if (opts.taxYear != null) form.append("taxYear", String(opts.taxYear));
      form.append("portfolioId", opts.portfolioId);
      if (opts.kind) form.append("kind", opts.kind);
      return request<{
        id: string;
        duplicate: boolean;
        category: DocumentCategory;
        kind: DocumentKind | null;
        taxYear: number | null;
        /** Where the stored copy is filed: for a duplicate, the existing row's depot. */
        portfolioId: string | null;
      }>("POST", "/documents", form);
    },
    /** File a stored inbox document under another depot, tax year and/or kind (`taxYear: null`
     *  clears it). `portfolioId` must be one of the caller's portfolios. */
    updateDocument: (
      documentId: string,
      patch: { taxYear?: number | null; portfolioId?: string; kind?: DocumentKind },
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
    updateIbkrConnection: (input: { autoBookSynced: boolean }) =>
      request<IbkrConnection>("PATCH", "/ibkr/connection", input),
    connectIbkr: (input: IbkrConnectInput) =>
      request<{ status: IbkrStatus }>("POST", "/ibkr/connection", input),
    syncIbkr: () => request<{ queued: boolean } | IbkrSyncResult>("POST", "/ibkr/connection/sync"),
    reimportIbkr: () => request<{ removed: number }>("POST", "/ibkr/connection/reimport"),
    disconnectIbkr: () => request<void>("DELETE", "/ibkr/connection"),

    // --- Trade Republic ---
    getTrConnection: () => request<TrConnection>("GET", "/tr/connection"),
    updateTrConnection: (input: { autoBookSynced: boolean }) =>
      request<TrConnection>("PATCH", "/tr/connection", input),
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
