"use client";

import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import { useTranslations, useLocale } from "next-intl";
import type { LotView } from "@portfolio/api-client";
import { useTableSort, type ColDef } from "@/lib/table-sort";
import type { LotsTotal } from "@/lib/instrument-position";
import { cn, formatMoney } from "@/lib/utils";

const LOT_COLS: ColDef<LotView>[] = [
  { key: "acqDate", get: (l) => l.acqDate, type: "date" },
  { key: "qty", get: (l) => Number(l.qty), type: "numeric" },
  { key: "price", get: (l) => Number(l.unitCost), type: "numeric" },
  { key: "cost", get: (l) => Number(l.cost), type: "numeric" },
];

/**
 * Columns from a 24rem box (the lots box beside income on a desktop or tablet); narrower, each
 * lot is two lines: date and cost, then quantity and unit price with their labels. One DOM for
 * both, as the positions list does: the column headers are visually hidden below the breakpoint
 * but stay in the ARIA table, so every figure keeps its column name for a screen reader.
 */
const LOT_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 @min-[24rem]:grid-cols-[minmax(0,1.3fr)_minmax(0,0.6fr)_minmax(0,1fr)_minmax(0,1fr)]";

/** The second line's cells on a narrow box; ordinary columns from 24rem. */
const NARROW_SUB =
  "row-start-2 text-body-sm text-muted-foreground @min-[24rem]:row-start-auto @min-[24rem]:text-body @min-[24rem]:text-right @min-[24rem]:text-foreground";

function SortHeader({
  colKey,
  label,
  sortKey,
  sortDir,
  onToggle,
  align = "right",
}: {
  colKey: string;
  label: string;
  sortKey: string | null;
  sortDir: "asc" | "desc";
  onToggle: (key: string) => void;
  align?: "left" | "right";
}) {
  const active = sortKey === colKey;
  const Icon = !active ? ChevronsUpDown : sortDir === "asc" ? ChevronUp : ChevronDown;
  return (
    <span
      role="columnheader"
      aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
      className={cn("flex min-w-0", align === "right" && "justify-end")}
    >
      {/* Below 24rem the header row is visually hidden (the two-line rows label their own
          figures): the name stays for a screen reader, but the sort button leaves the page, so
          no invisible control takes keyboard focus. */}
      <span className="@min-[24rem]:hidden">{label}</span>
      <button
        type="button"
        onClick={() => onToggle(colKey)}
        className={cn(
          "inline-flex min-h-hit items-center gap-1 whitespace-nowrap uppercase tracking-label hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring @max-[24rem]:hidden",
          active && "text-foreground",
        )}
      >
        {label}
        <Icon className="size-3 shrink-0" aria-hidden />
      </button>
    </span>
  );
}

/**
 * Standing open FIFO lots for one instrument (oldest acquisition first), sortable by column, with
 * a total row when the lots add up to the position beside them (see `lotsTotal`).
 */
export function InstrumentLotsTable({
  lots,
  currency,
  total = null,
}: {
  lots: LotView[];
  /** Null when the depots bought in different currencies: amounts print as bare numbers. */
  currency: string | null;
  total?: LotsTotal | null;
}) {
  const t = useTranslations("Instrument");
  const locale = useLocale();
  const qtyFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 8 });
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const { sortKey, sortDir, toggle, sort } = useTableSort<LotView>(LOT_COLS);

  if (lots.length === 0) return null;

  const sorted = sort(lots);
  const plainFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });
  const money = (v: string | number) =>
    currency == null ? plainFmt.format(Number(v)) : formatMoney(Number(v), currency, locale);
  const row = "min-h-hit items-center border-t border-line px-1 py-2 @min-[24rem]:py-1";

  return (
    <div role="table" aria-label={t("openLots")} className="@container tabular grid">
      <div role="rowgroup">
        <div
          role="row"
          className={cn(
            LOT_GRID,
            "items-center px-1 text-body-sm font-semibold text-muted-foreground @max-[24rem]:sr-only",
          )}
        >
          <SortHeader
            colKey="acqDate"
            label={t("lotAcquired")}
            align="left"
            sortKey={sortKey}
            sortDir={sortDir}
            onToggle={toggle}
          />
          <SortHeader
            colKey="qty"
            label={t("lotQty")}
            sortKey={sortKey}
            sortDir={sortDir}
            onToggle={toggle}
          />
          <SortHeader
            colKey="price"
            label={t("lotPrice")}
            sortKey={sortKey}
            sortDir={sortDir}
            onToggle={toggle}
          />
          <SortHeader
            colKey="cost"
            label={t("lotCost")}
            sortKey={sortKey}
            sortDir={sortDir}
            onToggle={toggle}
          />
        </div>
      </div>
      <div role="rowgroup">
        {sorted.map((lot, i) => (
          <div key={`${lot.acqDate}-${i}`} role="row" className={cn(LOT_GRID, row)}>
            <span role="rowheader" className="col-start-1 row-start-1 truncate">
              {dateFmt.format(new Date(lot.acqDate))}
            </span>
            <span role="cell" className={cn(NARROW_SUB, "col-start-1 @min-[24rem]:col-start-2")}>
              <span className="@min-[24rem]:hidden">{t("lotQty")} </span>
              {qtyFmt.format(Number(lot.qty))}
              <span className="whitespace-nowrap @min-[24rem]:hidden">
                {" · "}
                {t("lotPrice")} {money(lot.unitCost)}
              </span>
            </span>
            <span
              role="cell"
              className="hidden whitespace-nowrap text-right @min-[24rem]:col-start-3 @min-[24rem]:block"
            >
              {money(lot.unitCost)}
            </span>
            <span
              role="cell"
              className="col-start-2 row-start-1 whitespace-nowrap text-right @min-[24rem]:col-start-4"
            >
              {money(lot.cost)}
            </span>
          </div>
        ))}
        {total && (
          <div
            role="row"
            className={cn(LOT_GRID, row, "border-line-strong font-medium")}
            data-testid="lots-total"
          >
            <span role="rowheader" className="col-start-1 row-start-1 font-semibold">
              {t("lotsTotal")}
            </span>
            <span
              role="cell"
              className={cn(NARROW_SUB, "col-start-1 font-normal @min-[24rem]:col-start-2")}
            >
              <span className="@min-[24rem]:hidden">{t("lotQty")} </span>
              {qtyFmt.format(Number(total.qty))}
              <span className="whitespace-nowrap @min-[24rem]:hidden">
                {" · "}
                {t("lotAvg")} {money(total.avgUnitCost)}
              </span>
            </span>
            <span
              role="cell"
              className="hidden whitespace-nowrap text-right @min-[24rem]:col-start-3 @min-[24rem]:block"
            >
              {money(total.avgUnitCost)}
            </span>
            <span
              role="cell"
              className="col-start-2 row-start-1 whitespace-nowrap text-right @min-[24rem]:col-start-4"
            >
              {money(total.cost)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
