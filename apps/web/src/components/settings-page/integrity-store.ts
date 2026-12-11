"use client";

import { useSyncExternalStore } from "react";
import type { IntegrityReport } from "@portfolio/api-client";

/**
 * The last data-check report of this browser session, shared by the Maintenance panel (which
 * runs it), the side column's status row and the phone menu's Maintenance tile. The API keeps no
 * last result (GET /me/integrity runs the checks), so before a run every reader shows "not
 * checked yet" rather than a stale or invented status.
 */
let report: IntegrityReport | null = null;
const listeners = new Set<() => void>();

export function setIntegrityReport(next: IntegrityReport | null) {
  report = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useIntegrityReport(): IntegrityReport | null {
  return useSyncExternalStore(
    subscribe,
    () => report,
    () => null,
  );
}
