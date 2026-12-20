"use client";

import { gainLossTextClass } from "@/lib/reports/report-colour";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import type { ExcludedTrade, Trade } from "@portfolio/api-client";
import type { RealizedDepotMeta } from "@/components/reports/trades/realized-by-depot";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import { TradeDetailOverlay } from "@/components/trade-detail";
import { formatMoney, formatSignedMoney, cn } from "@/lib/utils";
import { replaceUrlParam } from "@/lib/url-state";
import { useTableSort } from "@/lib/table-sort";
import {
  type StatusFilter,
  type PnlFilter,
  COLS,
  effectiveTotalReturn,
  tradeDetailKeys,
} from "./trades-table/constants";
import { FilterBar } from "./trades-table/filter-bar";
import { DesktopRow } from "./trades-table/desktop-row";
import { MobileRow } from "./trades-table/mobile-row";
import { ExcludedDesktopRow, ExcludedMobileRow } from "./trades-table/excluded-rows";

export interface TradesTableProps {
  trades: Trade[];
  currency: string;
  /** The trade log's own totals (`totalRealized`, `totalDividends`, `totalReturn`), drawn in
   *  the footer as the API gives them: they cover every trade, whatever the filters show. */
  totals?: { realized: string; income: string; totalReturn: string };
  /** Depot names and codes keyed by portfolioId, for the Trade details overlay. */
  depots?: Record<string, RealizedDepotMeta>;
  /** Trades left out for a missing FX rate: listed after the rest with amounts in their own
   *  currency, in none of the totals, never sorted or filtered by gain or loss. */
  excluded?: ExcludedTrade[];
}

export function TradesTable({ trades, currency, totals, depots, excluded = [] }: TradesTableProps) {
  const t = useTranslations("Trades");
  const locale = useLocale();
  const { sortKey, sortDir, toggle, sort } = useTableSort<Trade>(COLS);
  const searchParams = useSearchParams();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  // The year filter is view state in the URL (`?year=`, a shallow replace), so the Overview's
  // year sheet can link straight to one year's trades.
  const yearParam = searchParams.get("year");
  const yearFilter = yearParam && /^\d{4}$/.test(yearParam) ? yearParam : null;
  const setYearFilter = (year: string | null) => {
    replaceUrlParam("year", year);
  };
  const detailKeys = useMemo(() => tradeDetailKeys(trades), [trades]);
  const [pnlFilter, setPnlFilter] = useState<PnlFilter>("all");
  const [query, setQuery] = useState("");

  const signed = (n: number) => formatSignedMoney(n, currency, locale);

  const yearOptions = useMemo(() => {
    const years = new Set<string>();
    for (const tr of [...trades, ...excluded]) {
      if (tr.entryDate) years.add(tr.entryDate.slice(0, 4));
      if (tr.exitDate) years.add(tr.exitDate.slice(0, 4));
    }
    // A deep-linked year stays pickable even when no trade falls in it.
    if (yearFilter) years.add(yearFilter);
    return [...years].sort().reverse();
  }, [trades, excluded, yearFilter]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return trades.filter((tr) => {
      if (statusFilter !== "all" && tr.status !== statusFilter) return false;
      if (yearFilter) {
        const entryYear = tr.entryDate?.slice(0, 4);
        const exitYear = tr.exitDate?.slice(0, 4);
        if (entryYear !== yearFilter && exitYear !== yearFilter) return false;
      }
      if (pnlFilter !== "all") {
        const ret = effectiveTotalReturn(tr);
        // Neutrals (ret === 0) pass through both Gain and Loss chips; fall through
        // to the text-search check below rather than returning early so the user
        // can still narrow neutrals by symbol/name.
        if (ret < 0 && pnlFilter === "gain") return false;
        if (ret > 0 && pnlFilter === "loss") return false;
      }
      if (!q) return true;
      const symbol = tr.instrument?.symbol?.toLowerCase() ?? "";
      const name = (tr.instrument?.displayName ?? tr.instrument?.name ?? "").toLowerCase();
      return symbol.includes(q) || name.includes(q);
    });
  }, [trades, statusFilter, yearFilter, pnlFilter, query]);
  const visible = useMemo(() => sort(filtered), [filtered, sort]);
  // An excluded trade has no converted return, so a Gain or Loss filter has nothing to match.
  const visibleExcluded = useMemo(() => {
    if (pnlFilter !== "all") return [];
    const q = query.trim().toLowerCase();
    return excluded.filter((tr) => {
      if (statusFilter !== "all" && tr.status !== statusFilter) return false;
      if (yearFilter && tr.entryDate?.slice(0, 4) !== yearFilter) {
        if (tr.exitDate?.slice(0, 4) !== yearFilter) return false;
      }
      if (!q) return true;
      const symbol = tr.instrument?.symbol?.toLowerCase() ?? "";
      const name = (tr.instrument?.displayName ?? tr.instrument?.name ?? "").toLowerCase();
      return symbol.includes(q) || name.includes(q);
    });
  }, [excluded, statusFilter, yearFilter, pnlFilter, query]);

  return (
    <div className="space-y-3">
      <FilterBar
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        yearFilter={yearFilter}
        setYearFilter={setYearFilter}
        yearOptions={yearOptions}
        pnlFilter={pnlFilter}
        setPnlFilter={setPnlFilter}
        query={query}
        setQuery={setQuery}
      />

      {visible.length === 0 && visibleExcluded.length === 0 ? (
        <p className="py-8 text-center text-body-sm text-muted-foreground">{t("noMatches")}</p>
      ) : (
        <div>
          {/* ── Desktop table (lg+) ── */}
          <div className="hidden lg:block">
            <Table stickyHeader caption={t("title")}>
              <TableHeader>
                <TableRow>
                  <SortableTableHead
                    colKey="instrument"
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onToggle={toggle}
                  >
                    {t("instrument")}
                  </SortableTableHead>
                  <SortableTableHead
                    colKey="entryDate"
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onToggle={toggle}
                    className="whitespace-nowrap"
                  >
                    {t("period")}
                  </SortableTableHead>
                  <SortableTableHead
                    colKey="held"
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onToggle={toggle}
                    align="right"
                    className="whitespace-nowrap"
                  >
                    {t("held")}
                  </SortableTableHead>
                  <SortableTableHead
                    colKey="invested"
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onToggle={toggle}
                    align="right"
                    className="whitespace-nowrap"
                  >
                    {t("invested")}
                  </SortableTableHead>
                  <SortableTableHead
                    colKey="realized"
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onToggle={toggle}
                    align="right"
                    className="whitespace-nowrap"
                  >
                    {t("realized")}
                  </SortableTableHead>
                  <SortableTableHead
                    colKey="dividends"
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onToggle={toggle}
                    align="right"
                    className="whitespace-nowrap"
                  >
                    {t("dividends")}
                  </SortableTableHead>
                  <SortableTableHead
                    colKey="totalReturn"
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onToggle={toggle}
                    align="right"
                    className="whitespace-nowrap"
                  >
                    {t("totalReturn")}
                  </SortableTableHead>
                  <SortableTableHead
                    colKey="annualized"
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onToggle={toggle}
                    align="right"
                    className="whitespace-nowrap"
                    hint={t("annualizedTooltip")}
                  >
                    {t("annualized")}
                  </SortableTableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((tr) => (
                  <DesktopRow
                    key={detailKeys.get(tr)}
                    tr={tr}
                    detailKey={detailKeys.get(tr)!}
                    currency={currency}
                  />
                ))}
                {visibleExcluded.map((tr) => (
                  <ExcludedDesktopRow
                    key={`${tr.portfolioId}:${tr.instrumentId}:${tr.entryDate}`}
                    tr={tr}
                  />
                ))}
              </TableBody>
              {totals && (
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={4}>{t("footerTotal")}</TableCell>
                    <TableCell
                      numeric
                      className={cn(
                        "text-body-sm font-medium",
                        gainLossTextClass(Number(totals.realized)),
                      )}
                    >
                      {signed(Number(totals.realized))}
                    </TableCell>
                    <TableCell numeric className="text-body-sm font-medium">
                      {formatMoney(Number(totals.income), currency, locale)}
                    </TableCell>
                    <TableCell
                      numeric
                      className={cn(
                        "text-body-sm font-medium",
                        gainLossTextClass(Number(totals.totalReturn)),
                      )}
                    >
                      {signed(Number(totals.totalReturn))}
                    </TableCell>
                    <TableCell />
                  </TableRow>
                </TableFooter>
              )}
            </Table>
          </div>

          {/* ── Mobile list (< lg) ── */}
          <div className="divide-y divide-line lg:hidden">
            {visible.map((tr) => (
              <MobileRow
                key={detailKeys.get(tr)}
                tr={tr}
                detailKey={detailKeys.get(tr)!}
                currency={currency}
              />
            ))}
            {visibleExcluded.map((tr) => (
              <ExcludedMobileRow
                key={`${tr.portfolioId}:${tr.instrumentId}:${tr.entryDate}`}
                tr={tr}
              />
            ))}
          </div>
        </div>
      )}

      <TradeDetailOverlay
        trades={trades}
        detailKeys={detailKeys}
        currency={currency}
        depots={depots}
      />
    </div>
  );
}
