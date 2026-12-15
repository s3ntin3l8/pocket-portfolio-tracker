"use client";

import { Fragment } from "react";
import { useTranslations, useLocale } from "next-intl";
import { ChevronRight } from "lucide-react";
import {
  Table,
  TableBody,
  TABLE_VALUE_STRONG,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import { Button } from "@/components/ui/button";
import { ScopeLink } from "@/components/scope-link";
import { cn, formatMoney } from "@/lib/utils";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { TxRow, KIND_ICON } from "./types";
import {
  SourceChips,
  TypeIconChip,
  isLongSymbol,
  txNetAmount,
  rowQuantityDisplay,
  rowPerShareDisplay,
} from "./utils";
import { DepotName, TxFlags } from "./row-parts";
import type { Anomaly } from "@portfolio/api-client";
import { Checkbox } from "@/components/ui/checkbox";

/** A 20px checkbox whose hit area reaches 44px (an inset-free pseudo element around it). */
export const ROW_CHECKBOX = "relative size-5 before:absolute before:-inset-3 before:content-['']";

/** Outlined source pill (DESIGN.md: no tinted chips). */
export const SOURCE_CHIP =
  "inline-flex items-center whitespace-nowrap rounded-pill px-2 text-micro font-medium text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]";

/**
 * The desktop ledger, from 1104px of the list box's own width (the phone list below that, so a narrow
 * column such as the instrument page's gets the list, not a scrolling table). Grouped by
 * month while sorted by date; columns: date, type and instrument, portfolio (with its depot
 * code, in multi-portfolio scopes), quantity, price, tax, source, amount. Every column still
 * sorts. The row's detail button and the selection checkbox share one column: selection mode
 * (entered from the toolbar's "select rows" button) swaps the one for the other, so the table
 * keeps its width and still fits a 1200px window in Indonesian.
 */
export function DesktopTable({
  rows,
  selectionMode,
  selected,
  anomalyByTxId,
  sortKey,
  sortDir,
  onToggleSort,
  showPortfolio,
  depotCodes,
  groupByMonth,
  monthCounts,
  colSpan,
  monthFmt,
  longPressHandlers,
  onRowActivate,
  onToggle,
  onToggleAll,
  selectState,
  hasActiveFilter,
  showEmpty,
  onHeaderPinChange,
}: {
  rows: TxRow[];
  selectionMode: boolean;
  selected: Set<string>;
  anomalyByTxId: Map<string, Anomaly>;
  sortKey: string | null;
  sortDir: "asc" | "desc";
  onToggleSort: (key: string) => void;
  showPortfolio: boolean;
  /** Depot code per portfolio id; empty when the portfolio list carries no code fields. */
  depotCodes?: Map<string, DepotCodeValue>;
  groupByMonth: boolean;
  monthCounts?: Record<string, number>;
  colSpan: number;
  monthFmt: Intl.DateTimeFormat;
  longPressHandlers: (id: string) => {
    onPointerDown: (e: React.PointerEvent) => void;
    onPointerUp: () => void;
    onPointerLeave: () => void;
    onPointerMove: (e: React.PointerEvent) => void;
  };
  onRowActivate: (tx: TxRow) => void;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  /** Header checkbox state: `"indeterminate"` when only some visible rows are selected. */
  selectState: boolean | "indeterminate";
  hasActiveFilter: boolean;
  showEmpty: boolean;
  /** Reports whether the sticky table header is currently pinned (the table fits its column). */
  onHeaderPinChange?: (pinned: boolean) => void;
}) {
  const t = useTranslations("Transactions");
  const tb = useTranslations("Transactions.batch");
  const tt = useTranslations("TxType");
  const tm = useTranslations("Manage");
  const locale = useLocale();
  const m = (n: number, currency: string) => formatMoney(n, currency, locale);
  const rowDate = (iso: string) => {
    const d = new Date(iso);
    return `${d.getUTCDate()} ${new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(d)}`;
  };

  return (
    <div className="hidden @min-[69rem]:block">
      <Table
        stickyHeader
        caption={t("title")}
        onStickyChange={onHeaderPinChange}
        className="[&_td]:px-2 [&_th]:px-2 [&_th_button:not([role=checkbox])]:min-h-hit [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-label"
      >
        <TableHeader>
          <TableRow>
            {selectionMode && (
              <TableHead className="w-12 pr-0">
                <Checkbox
                  className={ROW_CHECKBOX}
                  aria-label={tb("selectAll")}
                  checked={selectState}
                  onCheckedChange={() => onToggleAll()}
                />
              </TableHead>
            )}
            <SortableTableHead
              colKey="date"
              sortKey={sortKey}
              sortDir={sortDir}
              onToggle={onToggleSort}
            >
              {t("date")}
            </SortableTableHead>
            <SortableTableHead
              colKey="instrument"
              sortKey={sortKey}
              sortDir={sortDir}
              onToggle={onToggleSort}
            >
              {t("transactionCol")}
            </SortableTableHead>
            {showPortfolio && (
              <SortableTableHead
                colKey="portfolio"
                sortKey={sortKey}
                sortDir={sortDir}
                onToggle={onToggleSort}
              >
                {t("portfolio")}
              </SortableTableHead>
            )}
            <SortableTableHead
              colKey="quantity"
              sortKey={sortKey}
              sortDir={sortDir}
              onToggle={onToggleSort}
              align="right"
            >
              {t("quantity")}
            </SortableTableHead>
            <SortableTableHead
              colKey="price"
              sortKey={sortKey}
              sortDir={sortDir}
              onToggle={onToggleSort}
              align="right"
            >
              {t("price")}
            </SortableTableHead>
            <SortableTableHead
              colKey="tax"
              sortKey={sortKey}
              sortDir={sortDir}
              onToggle={onToggleSort}
              align="right"
            >
              {t("tax")}
            </SortableTableHead>
            <SortableTableHead
              colKey="source"
              sortKey={sortKey}
              sortDir={sortDir}
              onToggle={onToggleSort}
            >
              {t("source")}
            </SortableTableHead>
            <SortableTableHead
              colKey="netAmount"
              sortKey={sortKey}
              sortDir={sortDir}
              onToggle={onToggleSort}
              align="right"
            >
              {t("amount")}
            </SortableTableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((tx, i) => {
            const netAmount = txNetAmount(tx);
            const isSelected = selected.has(tx.id);
            const anomaly = anomalyByTxId.get(tx.id);
            const status = tx.status ?? "normal";
            const symbol = tx.instrument?.symbol;
            const longSymbol = isLongSymbol(symbol);
            const monthKey = tx.executedAt.slice(0, 7);
            const monthCount = monthCounts?.[monthKey];
            const showBand =
              groupByMonth && (i === 0 || rows[i - 1].executedAt.slice(0, 7) !== monthKey);
            return (
              <Fragment key={tx.id}>
                {showBand && (
                  <tr role="presentation">
                    <td
                      colSpan={colSpan}
                      className="bg-card-2 px-5 py-2.5 text-body font-medium text-foreground"
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span>{monthFmt.format(new Date(tx.executedAt))}</span>
                        {monthCount !== undefined && (
                          <span className="tabular text-body-sm font-normal text-muted-foreground">
                            {t("monthCount", { count: monthCount })}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
                <TableRow
                  data-state={isSelected ? "selected" : undefined}
                  className={cn(
                    // Rows stay compact: the 44px controls set the height, not padding on top.
                    "select-none [&>td]:py-1.5",
                    status === "archived" && "opacity-50",
                    status === "draft" && "bg-muted/40",
                  )}
                  {...longPressHandlers(tx.id)}
                >
                  {selectionMode && (
                    <TableCell className="w-12 pr-0">
                      <Checkbox
                        className={ROW_CHECKBOX}
                        aria-label={tb("selectRow")}
                        checked={isSelected}
                        onCheckedChange={() => onToggle(tx.id)}
                        onClick={(e) => e.stopPropagation()}
                      />
                    </TableCell>
                  )}
                  <TableCell className="tabular whitespace-nowrap text-body-sm text-muted-foreground">
                    {rowDate(tx.executedAt)}
                  </TableCell>
                  <TableCell>
                    <div className="flex min-w-0 items-center gap-3">
                      <TypeIconChip type={tx.type} kind={tx.kind} />
                      {/* A long symbol (and the name under it) must not set the column's
                          width, or the table outgrows its box and the amount scrolls away: the
                          text takes what the other rows leave, never under 12rem. */}
                      <div className={longSymbol ? "min-w-48 flex-1" : "min-w-0"}>
                        <div className={longSymbol ? "w-0 min-w-full" : undefined}>
                          <div className="flex min-w-0 items-center gap-[7px]">
                            <span
                              className="truncate text-body font-medium"
                              title={longSymbol ? (symbol ?? undefined) : undefined}
                            >
                              {tx.kind && KIND_ICON[tx.kind] ? tt(tx.kind) : tt(tx.type)}
                              {tx.instrument?.symbol ? " · " : ""}
                              {tx.instrumentId && tx.instrument?.symbol ? (
                                <ScopeLink
                                  href={`/instruments/${tx.instrumentId}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="hover:underline"
                                >
                                  {tx.instrument.symbol}
                                </ScopeLink>
                              ) : (
                                (tx.instrument?.symbol ?? "")
                              )}
                            </span>
                            <TxFlags tx={tx} anomaly={anomaly} />
                          </div>
                          <div className="truncate text-body-sm text-muted-foreground">
                            {tx.instrument?.displayName ?? tx.instrument?.name ?? t("cashLabel")}
                          </div>
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  {showPortfolio && (
                    <TableCell className="max-w-52 text-body-sm">
                      {tx.portfolioName ? (
                        <DepotName name={tx.portfolioName} code={depotCodes?.get(tx.portfolioId)} />
                      ) : (
                        "—"
                      )}
                    </TableCell>
                  )}
                  <TableCell numeric className="text-body-sm text-muted-foreground">
                    {Number(tx.quantity) || rowQuantityDisplay(tx) || "—"}
                  </TableCell>
                  <TableCell numeric className="text-body-sm">
                    {Number(tx.quantity) > 0
                      ? m(Number(tx.price), tx.currency)
                      : (rowPerShareDisplay(tx, m) ?? "—")}
                  </TableCell>
                  <TableCell numeric className="text-body-sm text-muted-foreground">
                    {tx.tax != null && Number(tx.tax) !== 0 ? m(Number(tx.tax), tx.currency) : "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1">
                      <SourceChips tx={tx} t={t} chipClassName={SOURCE_CHIP} />
                    </div>
                  </TableCell>
                  <TableCell
                    className={cn(
                      TABLE_VALUE_STRONG,
                      "text-body font-medium",
                      netAmount > 0 && "text-success",
                    )}
                  >
                    {m(netAmount, tx.currency)}
                  </TableCell>
                  {!selectionMode && (
                    <TableCell className="w-12 pl-0 pr-1 text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={tm("viewDetails")}
                        onClick={() => onRowActivate(tx)}
                      >
                        <ChevronRight className="size-4" />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              </Fragment>
            );
          })}
          {showEmpty && (
            <TableRow>
              <TableCell
                colSpan={colSpan}
                className="py-8 text-center text-sm text-muted-foreground"
              >
                {hasActiveFilter ? t("noResults") : t("empty")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
