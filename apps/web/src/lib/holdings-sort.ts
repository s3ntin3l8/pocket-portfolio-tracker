import Decimal from "decimal.js";
import { costGainPct } from "@/lib/holdings-map/shade";
import { parseDecimal } from "@/lib/holdings-map/decimal";
import { isUnmeasured, type PositionRowData } from "@/lib/holdings-bento";

/**
 * The order of the positions inside each depot of the Positions box. Depot groups keep their
 * order by value; only the rows of a group move. Sorting reorders rows that are already loaded:
 * no figure changes.
 */
export const HOLDINGS_SORTS = ["value", "gain", "name", "share"] as const;
export type HoldingsSort = (typeof HOLDINGS_SORTS)[number];
export const DEFAULT_HOLDINGS_SORT: HoldingsSort = "value";

/** An unknown or missing `?sort=` falls back to the default (value). */
export function parseHoldingsSort(v: string | null | undefined): HoldingsSort {
  return (HOLDINGS_SORTS as readonly string[]).includes(v ?? "")
    ? (v as HoldingsSort)
    : DEFAULT_HOLDINGS_SORT;
}

type HoldingRow = Extract<PositionRowData, { kind: "holding" }>;

/** Descending by `a`/`b`; a missing number sorts after every number; equal → 0. */
function descNullsLast(a: Decimal | number | null, b: Decimal | number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const x = new Decimal(a);
  const y = new Decimal(b);
  return x.eq(y) ? 0 : y.gt(x) ? 1 : -1;
}

const valueOf = (r: HoldingRow) => parseDecimal(r.holding.marketValueDisplay) ?? null;

/** Gain vs cost in percent; null for a row with no measured gain (at cost, no FX rate, partial). */
export const gainOf = (r: HoldingRow): Decimal | null =>
  isUnmeasured(r) ? null : costGainPct(r.holding);

const nameOf = (r: HoldingRow) =>
  r.holding.instrument?.displayName ?? r.holding.instrument?.name ?? r.holding.instrumentId;

/**
 * `rows` of one depot in `sort` order, as a new array. `rows` must be in the default order
 * (value, cash last), which is the `value` sort and is returned as is. Cash rows stay last under
 * every sort, in their given order. Ties fall back to value, then to the row key, so the order is
 * stable and never depends on the input order. Rows with no measured gain sort after measured
 * rows under `gain`, never as 0.
 */
export function sortRows(
  rows: readonly PositionRowData[],
  sort: HoldingsSort,
  locale: string,
): PositionRowData[] {
  if (sort === "value") return [...rows];
  const held = rows.filter((r): r is HoldingRow => r.kind === "holding");
  const cash = rows.filter((r) => r.kind === "cash");
  const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  const byKey = (a: HoldingRow, b: HoldingRow) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const byValue = (a: HoldingRow, b: HoldingRow) =>
    descNullsLast(valueOf(a), valueOf(b)) || byKey(a, b);
  const compare: (a: HoldingRow, b: HoldingRow) => number =
    sort === "gain"
      ? (a, b) => descNullsLast(gainOf(a), gainOf(b)) || byValue(a, b)
      : sort === "share"
        ? (a, b) => descNullsLast(a.share, b.share) || byValue(a, b)
        : (a, b) =>
            collator.compare(nameOf(a), nameOf(b)) ||
            collator.compare(
              a.holding.instrument?.symbol ?? "",
              b.holding.instrument?.symbol ?? "",
            ) ||
            byValue(a, b);
  return [...held.sort(compare), ...cash];
}
