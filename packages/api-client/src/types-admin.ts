import type { ImportStrategy } from "@portfolio/schema";

export interface AdminImportSettingsResponse {
  strategy: ImportStrategy;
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
  /** The actor's e-mail; null when that user no longer exists. */
  actorEmail: string | null;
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

/** The stored fallback and its current availability. */
export interface AdminAiFallback {
  provider: string;
  model: string;
  usable: boolean;
  local: boolean;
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
  fallback: AdminAiFallback | null;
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
  /** A stored secret exists that the current encryption key cannot read. */
  secretDecryptFailed: boolean;
}

export interface AdminStorageTestResult {
  ok: boolean;
  error?: string;
}
