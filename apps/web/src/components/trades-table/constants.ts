import type { Trade } from "@portfolio/api-client";
import type { ColDef } from "@/lib/table-sort";
import { flatToneClass } from "@/lib/tone";

export type StatusFilter = "all" | "open" | "closed";
export type PnlFilter = "all" | "gain" | "loss";

export function isAtCostOpenTrade(t: Trade): boolean {
  return t.status === "open" && Boolean(t.valuedAtCost);
}

export function effectiveTotalReturn(t: Trade): number {
  return isAtCostOpenTrade(t) ? 0 : Number(t.totalReturn);
}

export const COLS: ColDef<Trade>[] = [
  { key: "instrument", get: (t) => t.instrument?.symbol ?? "", type: "text" },
  { key: "entryDate", get: (t) => t.entryDate, type: "date" },
  { key: "exitDate", get: (t) => t.exitDate, type: "date" },
  { key: "held", get: (t) => t.holdingDays, type: "numeric" },
  { key: "invested", get: (t) => Number(t.invested), type: "numeric" },
  { key: "realized", get: (t) => Number(t.realizedPnL), type: "numeric" },
  { key: "dividends", get: (t) => Number(t.dividends), type: "numeric" },
  { key: "totalReturn", get: effectiveTotalReturn, type: "numeric" },
  {
    key: "annualized",
    get: (t) => (isAtCostOpenTrade(t) ? 0 : (t.annualizedPct ?? 0)),
    type: "numeric",
  },
];

export const tradeKey = (t: Trade) => `${t.instrumentId}:${t.entryDate}`;

export function pnlToneClass(n: number): string {
  return flatToneClass(n);
}

/**
 * The id of each trade in the details overlay's URL (`?trade=`), unique within one trade log.
 * The household log joins every depot's trades and `Trade` carries no depot, so two depots
 * holding the same instrument from the same day give the same `tradeKey`; the second and later
 * get `~2`, `~3`, … in log order, so a link always opens the row it sits on.
 */
export function tradeDetailKeys(trades: Trade[]): Map<Trade, string> {
  const seen = new Map<string, number>();
  const keys = new Map<Trade, string>();
  for (const tr of trades) {
    const base = tradeKey(tr);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    keys.set(tr, n === 1 ? base : `${base}~${n}`);
  }
  return keys;
}
