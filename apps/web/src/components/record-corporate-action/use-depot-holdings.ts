"use client";

import { useEffect, useState } from "react";
import type { ApiClient } from "@portfolio/api-client";

/** One depot's position in one instrument (a decimal string, as the API serialises it). */
export interface DepotPosition {
  portfolioId: string;
  quantity: string;
}

type HoldingsClient = Partial<Pick<ApiClient, "getHoldings">>;

/**
 * Every listed depot's holdings, read once per form (lazily: only after `enabled` turns true,
 * i.e. once an instrument is picked) for the event form's "What changes". `null` while loading
 * or when the client cannot read holdings; `false` when any depot's read failed, so a missing
 * depot is never shown as "not held". Quantities come straight from `GET /portfolios/:id/holdings` (derived in
 * `packages/core`), never recomputed here.
 */
export function useDepotHoldings(
  client: HoldingsClient,
  portfolioIds: readonly string[],
  enabled: boolean,
): Map<string, Map<string, string>> | null | false {
  const [byDepot, setByDepot] = useState<Map<string, Map<string, string>> | null | false>(null);
  const key = portfolioIds.join(",");
  useEffect(() => {
    if (!enabled || !client.getHoldings || byDepot !== null) return;
    let alive = true;
    const get = client.getHoldings;
    void Promise.all(
      key
        .split(",")
        .filter(Boolean)
        .map(async (id) => {
          try {
            const res = await get(id);
            return [id, new Map(res.holdings.map((h) => [h.instrumentId, h.quantity]))] as const;
          } catch {
            return null;
          }
        }),
    ).then((rows) => {
      if (!alive) return;
      setByDepot(
        rows.some((r) => r === null)
          ? false
          : new Map(rows.filter((r): r is NonNullable<typeof r> => r !== null)),
      );
    });
    return () => {
      alive = false;
    };
  }, [client, key, enabled, byDepot]);
  return byDepot;
}

/** The depots that hold `instrumentId` now (non-zero quantity), in the given depot order. */
export function positionsOf(
  byDepot: Map<string, Map<string, string>> | null | false,
  portfolioIds: readonly string[],
  instrumentId: string | undefined,
): DepotPosition[] | null {
  if (!byDepot || !instrumentId) return null;
  const out: DepotPosition[] = [];
  for (const id of portfolioIds) {
    const qty = byDepot.get(id)?.get(instrumentId);
    if (qty !== undefined && Number(qty) !== 0) out.push({ portfolioId: id, quantity: qty });
  }
  return out;
}

type AsOfClient = Partial<Pick<ApiClient, "getHoldingsAsOf">>;

/** True for a complete `YYYY-MM-DD` strictly before today (UTC), i.e. an ex-date already past. */
export function isPastDate(date: string, today: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date < today;
}

/**
 * Each depot's quantity of `instrumentId` on `date`, from `GET /holdings/as-of` (the holdings fold
 * over the transactions before that day, derived server-side). Only read while `enabled` (a
 * picked instrument and a past ex-date). `null` while loading, `false` when the read failed or the
 * client cannot make it — the panel then keeps today's quantities rather than showing none.
 */
export function useAsOfPositions(
  client: AsOfClient,
  instrumentId: string | undefined,
  date: string,
  enabled: boolean,
): DepotPosition[] | null | false {
  const [result, setResult] = useState<{
    key: string;
    positions: DepotPosition[] | false;
  } | null>(null);
  const key = `${instrumentId ?? ""}|${date}`;
  const get = client.getHoldingsAsOf;
  useEffect(() => {
    if (!enabled || !instrumentId || !get) return;
    let alive = true;
    get(instrumentId, date).then(
      (res) => {
        if (alive) setResult({ key, positions: res.positions });
      },
      () => {
        if (alive) setResult({ key, positions: false });
      },
    );
    return () => {
      alive = false;
    };
  }, [enabled, instrumentId, date, get, key]);
  if (!enabled || !instrumentId) return null;
  if (!get) return false;
  return result?.key === key ? result.positions : null;
}
