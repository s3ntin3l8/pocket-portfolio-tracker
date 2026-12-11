/**
 * Shallow URL-state write for purely client-side view state (e.g. the hero chart range):
 * `history.replaceState` updates the address bar and Next's `useSearchParams` without a
 * navigation, a server round-trip, or a new history entry — so the back button is
 * unaffected (a scope change, by contrast, is a `router.push`). `value === null` removes
 * the param (the default view keeps a clean URL). Existing history state is passed through
 * so the Next router's own bookkeeping survives.
 */
export function replaceUrlParam(key: string, value: string | null): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(key);
  else url.searchParams.set(key, value);
  const next = `${url.pathname}${url.search}${url.hash}`;
  if (next === `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    return;
  }
  window.history.replaceState(window.history.state, "", next);
}

/** Next's own keys in `history.state`; see `syncUrlParams`. */
const NEXT_HISTORY_KEYS = ["__NA", "_N", "__PRIVATE_NEXTJS_INTERNALS_TREE"];

/**
 * Shallow param writes that Next's router learns about, while keeping any custom history state
 * on the current entry (a dialog's back-to-close marker, `useBackToClose`).
 *
 * `replaceUrlParam` passes the whole `history.state` through, Next's `__NA` included, which
 * Next's patched `replaceState` takes as its own write and skips: the address bar changes, but
 * `useSearchParams` keeps the old value and the next router write restores the old URL. Passing
 * `null` (the Accounts sheets, the Income grouping) integrates, but drops every custom key.
 * Here the state goes through without Next's keys: Next copies them back, applies the URL as a
 * restore (which keeps custom state on its own follow-up write), and `useSearchParams` reads
 * the new value. `null` removes a param; no history entry is added.
 */
export function syncUrlParams(updates: Record<string, string | null>): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(updates)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  const next = `${url.pathname}${url.search}${url.hash}`;
  if (next === `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    return;
  }
  const state: Record<string, unknown> = { ...(window.history.state ?? {}) };
  for (const key of NEXT_HISTORY_KEYS) delete state[key];
  window.history.replaceState(state, "", next);
}
