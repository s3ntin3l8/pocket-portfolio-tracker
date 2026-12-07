import * as React from "react";
import { vi } from "vitest";

/**
 * `usePathname` / `useSearchParams` that follow the real `window.history`, as Next's patched
 * history does, for components driven by a search param (the report details overlay). Use with
 *
 *   vi.mock("next/navigation", async (orig) => ({
 *     ...(await orig<typeof import("next/navigation")>()),
 *     ...(await import("./url-search-params-utils")).navigationHooks,
 *   }));
 *
 * and call `followHistory()` in `beforeEach` (it returns the cleanup for `afterEach`).
 */
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export const navigationHooks = {
  usePathname: () => window.location.pathname,
  useSearchParams: () => {
    const search = React.useSyncExternalStore(
      (cb: () => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      () => window.location.search,
    );
    return new URLSearchParams(search);
  },
};

/** Start at `url` and re-render the hooks above on every history write. */
export function followHistory(url: string): () => void {
  const realPush = window.history.pushState.bind(window.history);
  const realReplace = window.history.replaceState.bind(window.history);
  realReplace(null, "", url);
  const push = vi.spyOn(window.history, "pushState").mockImplementation((...args) => {
    realPush(...args);
    notify();
  });
  const replace = vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    realReplace(...args);
    notify();
  });
  window.addEventListener("popstate", notify);
  return () => {
    push.mockRestore();
    replace.mockRestore();
    window.removeEventListener("popstate", notify);
  };
}
