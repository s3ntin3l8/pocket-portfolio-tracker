"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AccountHolder, ApiClient, Portfolio } from "@portfolio/api-client";
import type { PickablePortfolio } from "@/components/portfolio-picker";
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

interface DirectorySnapshot {
  depots: Map<string, DepotLabel> | null;
  portfolios: PickablePortfolio[];
  codes: Map<string, DepotCode>;
}

export interface DepotDirectoryData extends DirectorySnapshot {
  failed: boolean;
  retry: () => void;
}

const EMPTY_CODES = new Map<string, DepotCode>();
const EMPTY_PORTFOLIOS: PickablePortfolio[] = [];

/**
 * The caller's depots (labels, codes, and picker list), loaded when the add intent or a draft
 * first needs them. An id missing from that directory can trigger one refresh, even if it stays
 * missing.
 */
export function useDepotDirectoryData(
  client: Pick<ApiClient, "listPortfolios"> & Partial<Pick<ApiClient, "listAccountHolders">>,
  depotIds: readonly string[],
  eager = false,
): DepotDirectoryData {
  const [directory, setDirectory] = useState<DirectorySnapshot>();
  const [failed, setFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const requestedIds = useRef(new Set<string>());
  const eagerFailed = useRef(false);
  const prevEager = useRef(eager);
  const loading = useRef(false);

  const retry = useCallback(() => {
    requestedIds.current.clear();
    eagerFailed.current = false;
    setFailed(false);
    setRetryNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (eager && !prevEager.current) {
      eagerFailed.current = false;
      if (!directory) requestedIds.current.clear();
    }
    prevEager.current = eager;

    if (loading.current || (!eager && depotIds.length === 0)) return;
    const missing = depotIds.filter(
      (id) => !directory?.depots?.has(id) && !requestedIds.current.has(id),
    );
    if (directory) {
      if (missing.length === 0) return;
    } else if (missing.length === 0 && (!eager || eagerFailed.current)) {
      return;
    }
    for (const id of missing) requestedIds.current.add(id);
    loading.current = true;
    void (async () => {
      try {
        const holdersPromise =
          client.listAccountHolders?.().catch(() => null) ?? Promise.resolve(null);
        const list = await client.listPortfolios();
        const codes = depotCodesById(list);
        const portfolios: PickablePortfolio[] = list.map((p) => ({
          id: p.id,
          name: p.name,
          brokerage: p.brokerage,
          accountHolder: p.accountHolder,
          country: p.country,
        }));
        eagerFailed.current = false;
        loading.current = false;
        setFailed(false);
        // Publish names and codes immediately so a slow holders read does not block the depot line.
        setDirectory({
          depots: new Map(list.map((p) => [p.id, { name: p.name, code: codes.get(p.id) }])),
          portfolios,
          codes,
        });

        const holders = await holdersPromise;
        setDirectory({
          depots: withOwners(list, codes, holders),
          portfolios,
          codes,
        });
      } catch {
        // Keep a failed initial read out of `directory` so reopening the add intent can retry.
        if (eager) eagerFailed.current = true;
        loading.current = false;
        setFailed(true);
      }
    })();
  }, [client, depotIds, directory, eager, retryNonce]);
  return {
    depots: directory?.depots ?? null,
    portfolios: directory?.portfolios ?? EMPTY_PORTFOLIOS,
    codes: directory?.codes ?? EMPTY_CODES,
    failed,
    retry,
  };
}
