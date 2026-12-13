"use client";

import { useEffect, useRef, useState } from "react";
import type { ApiClient } from "@portfolio/api-client";
import { depotCodesById } from "@/components/transactions-table/row-parts";
import type { DepotCode } from "@/lib/holdings-map/depot-code";

/** A depot as the assistant names it: its code strip and its name. */
export interface DepotLabel {
  name: string;
  code?: DepotCode;
}

/**
 * The caller's depots by id, loaded when the intro or a draft first names a depot.
 * An id missing from that directory can trigger one refresh, even if it stays missing.
 */
export function useDepotDirectory(
  client: Pick<ApiClient, "listPortfolios">,
  depotIds: readonly string[],
): Map<string, DepotLabel> | null {
  // Keep the completion of the initial read distinct from its result, even on failure.
  const [directory, setDirectory] = useState<{ depots: Map<string, DepotLabel> | null }>();
  const requestedIds = useRef(new Set<string>());
  const loading = useRef(false);
  useEffect(() => {
    if (loading.current || depotIds.length === 0) return;
    const missing = depotIds.filter(
      (id) => !directory?.depots?.has(id) && !requestedIds.current.has(id),
    );
    if (directory) {
      if (missing.length === 0) return;
      for (const id of missing) requestedIds.current.add(id);
    }
    loading.current = true;
    void (async () => {
      let depots = directory?.depots ?? null;
      try {
        const list = await client.listPortfolios();
        const codes = depotCodesById(list);
        depots = new Map(list.map((p) => [p.id, { name: p.name, code: codes.get(p.id) }]));
      } catch {
        // Keep the labels already loaded.
      }
      loading.current = false;
      setDirectory({ depots });
    })();
  }, [client, depotIds, directory]);
  return directory?.depots ?? null;
}
