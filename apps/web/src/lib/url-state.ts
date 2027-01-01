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

type Refreshable = { refresh: () => void };

/** One armed heal: the router to refresh and how to tell whether the current entry needs it. */
interface HealArm {
  router: Refreshable;
  needsHeal: () => boolean;
}

let healArmed = false;
let healArms: HealArm[] = [];
let healListener: (() => void) | null = null;
/** Restores the history methods the armed heal wrapped; null while disarmed. */
let restoreHistory: (() => void) | null = null;

/** Drop the armed heal and detach its listener and history watchers. */
function clearHeal(): void {
  healArmed = false;
  healArms = [];
  if (typeof window !== "undefined" && healListener) {
    window.removeEventListener("popstate", healListener);
  }
  healListener = null;
  restoreHistory?.();
  restoreHistory = null;
}

/**
 * Detach the arm once its entry stops being current: a push puts a new entry above it, and a
 * replace that changes the pathname navigates it away. A shallow same-pathname replace
 * (`syncUrlParams` / `replaceUrlParam`) keeps the entry, so the armed heal survives it.
 */
function watchHistoryEntry(): void {
  if (restoreHistory || typeof window === "undefined") return;
  const history = window.history;
  const pushState = history.pushState;
  const replaceState = history.replaceState;
  history.pushState = (data: unknown, unused: string, url?: string | URL | null) => {
    clearHeal();
    return pushState.call(history, data, unused, url);
  };
  history.replaceState = (data: unknown, unused: string, url?: string | URL | null) => {
    const nextPathname =
      url === undefined || url === null
        ? window.location.pathname
        : new URL(String(url), window.location.href).pathname;
    if (nextPathname !== window.location.pathname) clearHeal();
    return replaceState.call(history, data, unused, url);
  };
  restoreHistory = () => {
    history.pushState = pushState;
    history.replaceState = replaceState;
  };
}

/**
 * Arm one post-Back heal: when the current entry is left by Back, refresh once, then re-arm
 * if the entry Back landed on also needs healing (`needsHeal` is evaluated now and again after
 * each popstate). One shared listener serves every mechanism — a shallow URL write
 * (`refreshWithShallowUrlParams`) and a report-detail save (`refreshFromDetail`) — so a page
 * that arms both on the same entry refreshes once, not twice. Navigating to another entry by a
 * client link clears the arm instead of leaving its listener behind for a later Back.
 */
export function healOnLeave(router: Refreshable, needsHeal: () => boolean): void {
  if (typeof window === "undefined" || !needsHeal()) return;
  if (healArmed) {
    if (!healArms.some((a) => a.router === router && a.needsHeal === needsHeal)) {
      healArms.push({ router, needsHeal });
    }
    return;
  }
  healArmed = true;
  healArms = [{ router, needsHeal }];
  healListener = () => {
    const arms = healArms;
    clearHeal();
    // One page has one router; the two mechanisms get their wrapper from separate hook calls, so
    // refresh once total rather than once per distinct wrapper object.
    if (arms.length > 0) arms[0]!.router.refresh();
    // The entry Back landed on can itself need healing; arm again for each mechanism.
    for (const arm of arms) healOnLeave(arm.router, arm.needsHeal);
  };
  window.addEventListener("popstate", healListener, { once: true });
  watchHistoryEntry();
}

/** Test-only: reset the shared heal state and detach any listener left armed by a test. */
export function resetShallowUrlHealForTests(): void {
  clearHeal();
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
  healOnLeave(router, shallowUrlStatePending);
}
