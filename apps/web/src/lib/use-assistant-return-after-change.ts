"use client";

import { useCallback } from "react";
import { useAssistant } from "@/components/assistant/assistant-provider";
import { useApiClient } from "@/lib/api";
import { announceImportChanged } from "@/lib/import-events";
import { clearAssistantReturn, peekAssistantReturnImportId } from "@/lib/assistant-return";

/**
 * What Activity does once a request that confirmed, discarded or deleted draft rows has
 * succeeded: tell every open assistant card which imports changed (so it re-reads its status),
 * and, when one of them is the import the user opened for review from the chat and it has no
 * draft row left, drop the return marker and open the assistant again (the user stays on
 * Activity behind it). A partial change keeps the marker and does not open the assistant.
 *
 * `unknownImport`: some changed rows carry no `importId` (the "select all matching" snapshot
 * holds ids only), so the marked import is re-read as well.
 *
 * `beforeReturn` is invoked right before `open()` on the confirmed return (never on a partial
 * change), so callers can dismiss their own overlay first.
 */
export function useAfterDraftsChanged() {
  const api = useApiClient();
  const { open } = useAssistant();
  return useCallback(
    async (
      importIds: Iterable<string | null | undefined>,
      unknownImport = false,
      beforeReturn?: () => void,
    ) => {
      const ids = new Set<string>();
      for (const id of importIds) if (id) ids.add(id);
      const marked = peekAssistantReturnImportId();
      if (marked && unknownImport) ids.add(marked);
      for (const id of ids) announceImportChanged(id);
      if (!marked || !ids.has(marked)) return;
      try {
        const { hasDraft } = await api.getImport(marked);
        if (hasDraft) return;
      } catch {
        return; // can't tell: keep the marker, the assistant stays closed
      }
      if (peekAssistantReturnImportId() !== marked) return; // another review took over meanwhile
      clearAssistantReturn();
      beforeReturn?.();
      open();
    },
    [api, open],
  );
}

/** Distinct import ids of `entries`, and whether any of them has none recorded. */
export function importIdsOf(entries: Iterable<{ importId?: string | null }>): {
  ids: Set<string>;
  unknown: boolean;
} {
  const ids = new Set<string>();
  let unknown = false;
  for (const e of entries) {
    if (e.importId) ids.add(e.importId);
    else if (e.importId === undefined) unknown = true;
  }
  return { ids, unknown };
}
