"use client";

import { createContext, createElement, useContext, useSyncExternalStore } from "react";
import type { IntegrityReport } from "@portfolio/api-client";
import { formatDateTime } from "@/lib/utils";

/**
 * The data-check report shared by the Maintenance panel (which runs it), the side column's status
 * row and the phone menu's Maintenance tile. It is the newer of two: the API's stored last result,
 * seeded by the server page through {@link IntegritySeed}, and a run of this browser session.
 * With neither, every reader shows "not run yet" rather than an invented status.
 *
 * The seed travels by context, not through the module variable: on the server that variable is
 * shared by all requests, so writing one user's report there would leak it to another.
 */
let report: IntegrityReport | null = null;
const listeners = new Set<() => void>();
const SeedContext = createContext<IntegrityReport | null>(null);

export function setIntegrityReport(next: IntegrityReport | null) {
  report = next;
  for (const listener of listeners) listener();
}

export function IntegritySeed({
  report: seed,
  children,
}: {
  report: IntegrityReport | null;
  children?: React.ReactNode;
}) {
  return createElement(SeedContext.Provider, { value: seed }, children);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useIntegrityReport(): IntegrityReport | null {
  const seed = useContext(SeedContext);
  const run = useSyncExternalStore(
    subscribe,
    () => report,
    () => null,
  );
  if (!run || !seed) return run ?? seed;
  // A later run wins; a newer stored result (run on another device) replaces an old session one.
  return Date.parse(run.checkedAt) >= Date.parse(seed.checkedAt) ? run : seed;
}

const noSubscription = () => () => {};

/**
 * The report's "checked" date in the reader's timezone. The server render (and the hydration
 * pass, which must match it) does not know that timezone and uses UTC.
 */
export function useCheckedDate(locale: string): (instant: string) => string {
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  return (instant) => formatDateTime(instant, locale, hydrated ? undefined : "UTC");
}
