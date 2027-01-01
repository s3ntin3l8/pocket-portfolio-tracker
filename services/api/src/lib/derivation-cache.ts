/**
 * Derivation cache for read-serving endpoints whose computation is expensive and whose
 * data only changes through write operations (POST/PUT/PATCH/DELETE). Caches the
 * *promise* (not just the resolved value) so concurrent requests within the TTL window
 * collapse onto one computation instead of each re-querying independently — the same
 * shape of win as `React.cache()` on the web side, but time-bounded rather than
 * request-scoped since this process serves many requests.
 *
 * All caches share a single TTL and are cleared together via {@link clearDerivationCache}.
 * Writes clear them from the global `onResponse` hook after any non-GET request, and the
 * background workers that write snapshot rows (recompute, daily/intraday snapshots,
 * backfill-portfolio) clear them when the job completes.
 *
 * ⚠ Per-instance: in a multi-replica deployment a write on one replica only clears
 * that replica's caches. Other replicas serve stale data until TTL expiry or their own
 * next write. Fine for single-instance; revisit before horizontal scaling.
 */

import { captureFxMissing, recordFxMissing } from "./fx-missing.js";
import { cachedOnlyKeySuffix } from "./fx-cached-only.js";

const DERIVATION_CACHE_TTL_MS = 60_000;

export interface CacheEntry<T> {
  expiresAt: number;
  promise: Promise<T>;
  /** Currencies the computation found no FX rate for (audit B2) — replayed into every
   *  request served from this entry so its response still reports them. */
  fxMissing?: string[];
}

const stores = new Set<Map<string, CacheEntry<unknown>>>();

export function createStore<T>(): Map<string, CacheEntry<T>> {
  const store = new Map<string, CacheEntry<T>>();
  stores.add(store as unknown as Map<string, CacheEntry<unknown>>);
  return store;
}

/**
 * Retrieve a cached computation, or compute + cache it if missing / expired.
 *
 * @param cache  The store to use (created by {@link createStore}).
 * @param key    Unique key within the store (e.g. `"${portfolioId}"` or `"${userId}"`). A
 *               read-scoped PAT's request (cached FX rates only, lib/fx-cached-only.ts) gets
 *               its own entry, so its possibly-degraded result is never served to a session.
 * @param compute  Factory for the async computation (only called on cache miss).
 * @param now   Injectable clock for deterministic TTL tests (defaults to `Date.now()`).
 */
export async function withDerivationCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  compute: () => Promise<T>,
  now: number = Date.now(),
): Promise<T> {
  // Deliberately for every store, FX-dependent or not: one central rule rather than a
  // per-cache judgement call. The cost is a duplicate entry under read-PAT traffic for
  // FX-independent derivations (instruments, documents, imports, …), bounded by the TTL.
  key += cachedOnlyKeySuffix();
  // Amortized eviction: drop up to 5 expired entries per call to bound growth without
  // a background timer. Expired keys that are never accessed again will linger until a
  // write clears the whole store, but the cleanup keeps the total within 5 × requests/s
  // × 60s of the current request rate — well within reason.
  let evicted = 0;
  for (const [k, v] of cache) {
    if (evicted >= 5) break;
    if (v.expiresAt <= now) {
      cache.delete(k);
      evicted++;
    }
  }

  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.promise.then((v) => {
      recordFxMissing(hit.fxMissing ?? []);
      return v;
    });
  }

  const entry = { expiresAt: now + DERIVATION_CACHE_TTL_MS } as CacheEntry<T>;
  const promise = captureFxMissing(compute)
    .then(({ value, missing }) => {
      entry.fxMissing = missing;
      recordFxMissing(missing);
      return value;
    })
    .catch((err) => {
      // A failed computation must not poison the cache — drop it so the next call retries.
      if (cache.get(key)?.promise === (promise as unknown as Promise<T>)) {
        cache.delete(key);
      }
      throw err;
    });
  entry.promise = promise;
  cache.set(key, entry);
  return promise;
}

/**
 * Drop every cached derivation. Called from the global `onResponse` hook after writes, and
 * by the snapshot-writing background workers.
 */
export function clearDerivationCache(): void {
  for (const store of stores) store.clear();
}

/**
 * Build a cache key that is namespaced by a stable scope string AND the owning userId.
 * Without this, a single cache entry keyed only by an `importId` / `portfolioId` is shared
 * across every user — the second request from a different user reuses the first user's
 * compute result, which is a latent IDOR (the compute itself still checks ownership, but
 * only on a cache miss; once primed by user A, user B's GET never re-runs the check and
 * returns A's data). Always include the request.userId in keys that touch user-owned rows.
 *
 * Format: `<scope>:<userId>:<key>`. The leading scope keeps unrelated stores from
 * accidentally colliding on the same key prefix.
 */
export function userScopedKey(scope: string, userId: string, key: string): string {
  return `${scope}:${userId}:${key}`;
}

/**
 * Per-user monotonically increasing stamp used as part of the imports-list cache key.
 * Incremented by `bumpImportListVersion(userId)` whenever the user confirms, discards,
 * or undoes an import — that mutates which rows the next /imports read should see, and
 * the cheapest correct invalidation is to make the previous key unreachable (TTL = 60s
 * means it expires soon enough anyway). Keeping the stamp per-user avoids the
 * global-flush blast radius of `clearDerivationCache()`.
 *
 * ⚠ Eviction surface: this Map never evicts entries — one slot per unique user for
 * the lifetime of the process. Acceptable for this product (a personal tracker with
 * O(1000) users max) since the steady-state entry count is bounded by the user
 * count. A multi-tenant deployment (e.g. one shared process per region) would need
 * either TTL-based eviction or a startup reload — revisit before horizontal scaling.
 */
const importListVersionByUser = new Map<string, number>();

export function currentImportListVersion(userId: string): number {
  return importListVersionByUser.get(userId) ?? 0;
}

export function bumpImportListVersion(userId: string): void {
  importListVersionByUser.set(userId, currentImportListVersion(userId) + 1);
}

/**
 * Convenience: build the imports-list cache key for a user with its current version stamp.
 * The version segment changes after every confirm/discard/undo, so the resulting key never
 * matches the post-mutation store contents and the next read recomputes.
 */
export function importListKey(userId: string): string {
  return userScopedKey("importsList", userId, `v${currentImportListVersion(userId)}`);
}
