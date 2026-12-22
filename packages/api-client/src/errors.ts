import type { AccountMismatch, DuplicateConflict, DuplicateMatch } from "./types-imports.js";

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
