/** Next's own keys in `history.state`; see `syncUrlParams`. */
const NEXT_HISTORY_KEYS = ["__NA", "_N", "__PRIVATE_NEXTJS_INTERNALS_TREE"];

/**
 * Shallow URL-state write for purely client-side view state (e.g. the hero chart range):
 * delegates to `syncUrlParams` so `useSearchParams` follows the write while custom history
 * state (such as `useBackToClose`'s marker) survives, without a navigation, a server
 * round-trip, or a new history entry (a scope change, by contrast, is a `router.push`).
 * `value === null` removes the param (the default view keeps a clean URL).
 */
export function replaceUrlParam(key: string, value: string | null): void {
  syncUrlParams({ [key]: value });
}

/**
 * Shallow param writes that Next's router learns about, while keeping any custom history state
 * on the current entry (a dialog's back-to-close marker, `useBackToClose`).
 *
 * Passing the whole `history.state` through includes Next's `__NA`, which Next's patched
 * `replaceState` takes as its own write and skips: the address bar changes, but
 * `useSearchParams` keeps the old value and the next router write restores the old URL. Passing
 * `null` integrates, but drops every custom key. Here the state goes through without Next's
 * keys: Next copies them back, applies the URL as a restore (which keeps custom state on its
 * own follow-up write), and `useSearchParams` reads the new value. `null` removes a param; no
 * history entry is added.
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

/**
 * Whether Next's history entry for this page was rendered with different search params than
 * the address bar shows now: what a shallow write (`syncUrlParams` / `replaceUrlParam`) leaves,
 * because Next's restore puts its old `renderedSearch` into the history state.
 */
function shallowUrlStatePending(): boolean {
  if (typeof window === "undefined") return false;
  const tree = window.history.state?.__PRIVATE_NEXTJS_INTERNALS_TREE as
    { renderedSearch?: unknown } | undefined;
  return typeof tree?.renderedSearch === "string" && tree.renderedSearch !== window.location.search;
}

let healArmed = false;

/** Refresh once more after Back leaves an entry whose URL state was ahead of Next's tree. */
function healOnLeave(router: { refresh: () => void }): void {
  if (healArmed || !shallowUrlStatePending()) return;
  healArmed = true;
  window.addEventListener(
    "popstate",
    () => {
      healArmed = false;
      router.refresh();
      // The entry Back landed on can itself be shallow-written; heal again when it is left.
      healOnLeave(router);
    },
    { once: true },
  );
}

/**
 * `router.refresh()` for a change saved while the current history entry carries a shallow URL
 * param (#1867); use it instead of calling the router directly. Next's tree on that entry was
 * rendered for the earlier URL, so the refresh mismatches and Next (16.5) aborts the page
 * segment's data in the entry's back/forward cache: going Back restores it, the page suspends
 * for good and no later URL change renders. Refreshing again when that entry is left replaces
 * the data on the entry below.
 */
export function refreshWithShallowUrlParams(router: { refresh: () => void }): void {
  router.refresh();
  healOnLeave(router);
}
