import { ApiError } from "./errors.js";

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

/** The request helpers behind {@link createApiClient}, bound to one client's config. */
export function createRequester(config: ApiClientConfig) {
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

  return { doFetch, request, requestWithHeaders, validated, requestBlob };
}
