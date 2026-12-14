"use client";

import { useEffect, useRef, useState } from "react";
import type { AccountHolder, ApiClient, Portfolio } from "@portfolio/api-client";
import { depotCodesById } from "@/components/transactions-table/row-parts";
import type { DepotCode } from "@/lib/holdings-map/depot-code";

/** A depot as the assistant names it: its code strip, its name, and (when multiple holders exist) its owner. */
export interface DepotLabel {
  name: string;
  code?: DepotCode;
  owner?: string;
}

/** Formats a depot's display name as "depot · owner" when an owner is present. */
export function formatDepotLabel(depot: { name: string; owner?: string | null }): string {
  return [depot.name, depot.owner].filter(Boolean).join(" · ");
}

function withOwners(
  list: Portfolio[],
  codes: Map<string, DepotCode>,
  holders: AccountHolder[] | null,
): Map<string, DepotLabel> {
  const holderNames = holders ? new Map(holders.map((h) => [h.id, h.name])) : null;
  const multipleHolders = holderNames
    ? holderNames.size > 1
    : new Set(list.map((p) => p.accountHolderId).filter((id): id is string => id !== null)).size >
      1;
  return new Map(
    list.map((p) => {
      const owner =
        multipleHolders && p.accountHolderId
          ? holderNames?.get(p.accountHolderId) || p.accountHolder || undefined
          : undefined;
      return [p.id, { name: p.name, code: codes.get(p.id), owner }];
    }),
  );
}

/**
 * The caller's depots by id, loaded when the intro or a draft first names a depot.
 * An id missing from that directory can trigger one refresh, even if it stays missing.
 */
export function useDepotDirectory(
  client: Pick<ApiClient, "listPortfolios"> & Partial<Pick<ApiClient, "listAccountHolders">>,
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
        const holdersPromise =
          client.listAccountHolders?.().catch(() => null) ?? Promise.resolve(null);
        const list = await client.listPortfolios();
        const codes = depotCodesById(list);
        // Publish names and codes immediately so a slow holders read does not block the depot line.
        depots = new Map(list.map((p) => [p.id, { name: p.name, code: codes.get(p.id) }]));
        setDirectory({ depots });

        const holders = await holdersPromise;
        depots = withOwners(list, codes, holders);
      } catch {
        // Keep the labels already loaded.
      }
      loading.current = false;
      setDirectory({ depots });
    })();
  }, [client, depotIds, directory]);
  return directory?.depots ?? null;
}
