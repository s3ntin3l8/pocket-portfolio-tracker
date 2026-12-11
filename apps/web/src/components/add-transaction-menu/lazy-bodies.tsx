"use client";

import dynamic from "next/dynamic";
import { Spinner } from "@/components/ui/spinner";

/**
 * Code-split bodies of the add overlay (audit D11). `AppShell` mounts
 * `AddTransactionMenu` on every page, so statically importing the import flow and the
 * manual-entry forms put them (and their validation, date-picker, parsing and upload code)
 * into the first-load JS of every route. Each body only renders once its flow is open, so it
 * is fetched then (and pre-warmed on hover/focus of "+" via {@link preloadAddMenuBodies}).
 *
 * `ssr: false`: these only ever mount inside an open dialog (never in the server HTML).
 */
const loading = () => (
  <div className="flex justify-center py-10" role="status" aria-live="polite">
    <Spinner size="md" className="text-muted-foreground" />
  </div>
);

const loadImportFlow = () =>
  import("@/components/import-flow-client").then((m) => m.ImportFlowClient);
const loadNewEntryTabs = () => import("@/components/new-entry-tabs").then((m) => m.NewEntryTabs);
const loadEventFlow = () =>
  import("@/components/record-corporate-action/event-flow").then((m) => m.EventFlow);

export const LazyImportFlowClient = dynamic(loadImportFlow, { ssr: false, loading });
export const LazyNewEntryTabs = dynamic(loadNewEntryTabs, { ssr: false, loading });
export const LazyEventFlow = dynamic(loadEventFlow, { ssr: false, loading });

/** Warm the two heavy bodies the common paths open into (manual entry, import) so the
 *  first open doesn't wait on the network. Safe to call repeatedly (module cache). */
export function preloadAddMenuBodies(): void {
  void loadNewEntryTabs();
  void loadImportFlow();
}
