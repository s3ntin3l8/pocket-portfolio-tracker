import type { CoreTransaction } from "./types.js";

export function toDateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function toMonthKey(d: Date): string {
  return d.toISOString().slice(0, 7);
}

export const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY));
}

/**
 * Whole days between two YYYY-MM-DD date keys (b − a), signed, as UTC midnights. Unlike
 * {@link daysBetween} it takes date keys and does not clamp at 0.
 */
export function daysBetweenKeys(a: string, b: string): number {
  return Math.round(
    (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / MS_PER_DAY,
  );
}

function ledgerRank(type: CoreTransaction["type"]): number {
  switch (type) {
    case "buy":
    case "savings_plan":
    case "bonus":
    case "transfer_in":
      return 0;
    case "sell":
    case "transfer_out":
      return 2;
    default:
      return 1;
  }
}

/**
 * Order by instant, then acquisitions, other transactions, and disposals.
 * Within each rank, identified rows sort by ID. ID-less rows follow in input
 * order. Keeping them together makes mixed ledgers transitive.
 */
export function compareLedgerOrder(
  a: Pick<CoreTransaction, "executedAt" | "type" | "id">,
  b: Pick<CoreTransaction, "executedAt" | "type" | "id">,
): number {
  const order =
    a.executedAt.getTime() - b.executedAt.getTime() || ledgerRank(a.type) - ledgerRank(b.type);
  if (order !== 0 || a.id === b.id) return order;
  if (a.id === undefined) return 1;
  if (b.id === undefined) return -1;
  return a.id < b.id ? -1 : 1;
}

type LedgerEvent = { kind: "tx"; at: Date; tx: CoreTransaction } | { kind: "ca"; at: Date };

/** Preserve the transaction-before-action convention at the exact ex-date. */
export function compareLedgerEvents(a: LedgerEvent, b: LedgerEvent): number {
  if (a.kind === "tx" && b.kind === "tx") return compareLedgerOrder(a.tx, b.tx);
  return a.at.getTime() - b.at.getTime() || Number(a.kind === "ca") - Number(b.kind === "ca");
}
