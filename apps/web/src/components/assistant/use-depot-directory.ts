"use client";

import { useEffect, useState } from "react";
import type { ApiClient } from "@portfolio/api-client";
import { depotCodesById } from "@/components/transactions-table/row-parts";
import type { DepotCode } from "@/lib/holdings-map/depot-code";

/** A depot as the assistant names it: its code strip and its name. */
export interface DepotLabel {
  name: string;
  code?: DepotCode;
}

/**
 * The caller's depots by id, read once (`GET /portfolios`) the first time `needed` turns true:
 * the add intro's "About" line and a draft card's depot. `null` until loaded or when the read
 * fails, in which case those lines simply leave the depot out.
 */
export function useDepotDirectory(
  client: Pick<ApiClient, "listPortfolios">,
  needed: boolean,
): Map<string, DepotLabel> | null {
  const [depots, setDepots] = useState<Map<string, DepotLabel> | null>(null);
  const [asked, setAsked] = useState(false);
  if (needed && !asked) setAsked(true);
  useEffect(() => {
    if (!asked) return;
    let alive = true;
    client
      .listPortfolios()
      .then((list) => {
        if (!alive) return;
        const codes = depotCodesById(list);
        setDepots(new Map(list.map((p) => [p.id, { name: p.name, code: codes.get(p.id) }])));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client, asked]);
  return depots;
}
