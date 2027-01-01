"use client";

import { useTranslations, useLocale } from "next-intl";
import { cn, formatMoney } from "@/lib/utils";
import { onActivateKey } from "@/lib/a11y";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { TxRow, KIND_ICON } from "./types";
import { TypeIconChip, SourceChips, isLongSymbol, txNetAmount, rowPerShareDisplay } from "./utils";
import { DepotName, TxFlags } from "./row-parts";
import { SOURCE_CHIP } from "./desktop";
import type { Anomaly } from "@portfolio/api-client";
import { Checkbox } from "@/components/ui/checkbox";

/** Rows grouped under one month heading (or one unlabelled group when not sorted by date). */
export function groupRowsByMonth(
  rows: TxRow[],
  monthFmt: Intl.DateTimeFormat,
  byMonth: boolean,
): { key: string; label: string | null; rows: TxRow[] }[] {
  if (!byMonth) return rows.length > 0 ? [{ key: "all", label: null, rows }] : [];
  const groups: { key: string; label: string | null; rows: TxRow[] }[] = [];
  for (const tx of rows) {
    const key = tx.executedAt.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.rows.push(tx);
    else groups.push({ key, label: monthFmt.format(new Date(tx.executedAt)), rows: [tx] });
  }
  return groups;
}

/**
 * The ledger below 1104px of the list box's width: two-line rows under month headings. Line one is the
 * type and instrument with its flags, and the amount; line two is the date with quantity and
 * price, and the depot (code and name) in multi-portfolio scopes, else the source. A row opens
 * the detail sheet (or toggles in selection mode); a long press enters selection mode.
 */
export function MobileView({
  rows,
  monthFmt,
  groupByMonth,
  monthCounts,
  showPortfolio,
  depotCodes,
  selectionMode,
  selected,
  anomalyByTxId,
  longPressHandlers,
  onRowActivate,
  hasActiveFilter,
  showEmpty,
}: {
  rows: TxRow[];
  monthFmt: Intl.DateTimeFormat;
  groupByMonth: boolean;
  monthCounts?: Record<string, number>;
  showPortfolio: boolean;
  depotCodes?: Map<string, DepotCodeValue>;
  selectionMode: boolean;
  selected: Set<string>;
  anomalyByTxId: Map<string, Anomaly>;
  longPressHandlers: (id: string) => {
    onPointerDown: (e: React.PointerEvent) => void;
    onPointerUp: () => void;
    onPointerLeave: () => void;
    onPointerMove: (e: React.PointerEvent) => void;
  };
  onRowActivate: (tx: TxRow) => void;
  hasActiveFilter: boolean;
  showEmpty: boolean;
}) {
  const t = useTranslations("Transactions");
  const tb = useTranslations("Transactions.batch");
  const tt = useTranslations("TxType");
  const locale = useLocale();
  const m = (n: number, currency: string) => formatMoney(n, currency, locale);
  const dayFmt = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const groups = groupRowsByMonth(rows, monthFmt, groupByMonth);

  return (
    <div className="@min-[69rem]:hidden">
      {groups.map((group) => {
        const monthCount = monthCounts?.[group.key];
        return (
          <section key={group.key} aria-label={group.label ?? undefined}>
            {group.label && (
              <h2 className="flex items-baseline justify-between gap-3 rounded-tile bg-card-2 px-3.5 py-2 text-body font-medium">
                <span>{group.label}</span>
                {monthCount !== undefined && (
                  <span className="tabular shrink-0 text-body-sm font-normal text-muted-foreground">
                    {t("monthCount", { count: monthCount })}
                  </span>
                )}
              </h2>
            )}
            {group.rows.map((tx, i) => {
              const netAmount = txNetAmount(tx);
              const isSelected = selected.has(tx.id);
              const status = tx.status ?? "normal";
              const perShareDisplay = rowPerShareDisplay(tx, m);
              const qtyPrice =
                Number(tx.quantity) > 0
                  ? `${Number(tx.quantity)} × ${m(Number(tx.price), tx.currency)}`
                  : tx.shares && perShareDisplay
                    ? `${tx.shares} × ${perShareDisplay}`
                    : null;
              const date = dayFmt.format(new Date(tx.executedAt));
              const name = tx.instrument?.displayName ?? tx.instrument?.name ?? t("cashLabel");
              const symbol = tx.instrument?.symbol;
              const longSymbol = isLongSymbol(symbol);
              return (
                <div
                  key={tx.id}
                  data-testid="activity-row"
                  data-state={isSelected ? "selected" : undefined}
                  role="button"
                  tabIndex={0}
                  onClick={() => onRowActivate(tx)}
                  onKeyDown={onActivateKey(() => onRowActivate(tx))}
                  {...longPressHandlers(tx.id)}
                  className={cn(
                    "flex min-h-hit cursor-pointer select-none items-center gap-3 py-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    i > 0 && "border-t border-line",
                    status === "archived" && "opacity-50",
                    status === "draft" && "bg-muted/40",
                    isSelected && "bg-muted",
                    // A filled row inset its content from the highlight edge and rounds it to the
                    // month header's tile radius, so the checkbox and amount never touch the edge.
                    (isSelected || status === "draft") && "rounded-tile px-3",
                  )}
                >
                  {selectionMode && (
                    <Checkbox
                      aria-label={tb("selectRow")}
                      checked={isSelected}
                      tabIndex={-1}
                      className="pointer-events-none size-5 shrink-0"
                    />
                  )}
                  <TypeIconChip type={tx.type} kind={tx.kind} />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      {/* The amount and the flags always show whole. On a narrow phone the type
                        label gives way to a ticker-length symbol; a longer one (a fund stored
                        under its full name) truncates instead and the type label stays. */}
                      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-body font-medium">
                        <span
                          data-part="type"
                          className={
                            longSymbol ? "max-w-full shrink-0 truncate" : "min-w-0 truncate"
                          }
                        >
                          {tx.kind && KIND_ICON[tx.kind] ? tt(tx.kind) : tt(tx.type)}
                        </span>
                        {symbol && (
                          <span
                            data-part="symbol"
                            title={longSymbol ? symbol : undefined}
                            className={
                              longSymbol ? "min-w-0 truncate" : "shrink-0 whitespace-nowrap"
                            }
                          >
                            · {symbol}
                          </span>
                        )}
                        <TxFlags tx={tx} anomaly={anomalyByTxId.get(tx.id)} only="markers" />
                      </span>
                      <span
                        data-part="amount"
                        className={cn(
                          "tabular shrink-0 whitespace-nowrap text-body font-medium",
                          netAmount > 0 && "text-success",
                        )}
                      >
                        {m(netAmount, tx.currency)}
                      </span>
                    </div>
                    <div className="flex min-w-0 items-center gap-2 text-body-sm text-muted-foreground">
                      <TxFlags tx={tx} only="tags" />
                      <span className="tabular min-w-0 flex-1 truncate">
                        {qtyPrice ? `${date} · ${qtyPrice}` : `${date} · ${name}`}
                      </span>
                      {showPortfolio && tx.portfolioName ? (
                        <DepotName
                          name={tx.portfolioName}
                          code={depotCodes?.get(tx.portfolioId)}
                          className="max-w-[45%] shrink-0"
                        />
                      ) : (
                        <span className="flex shrink-0 items-center gap-1">
                          <SourceChips tx={tx} t={t} chipClassName={SOURCE_CHIP} />
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}
      {showEmpty && (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">
          {hasActiveFilter ? t("noResults") : t("empty")}
        </p>
      )}
    </div>
  );
}
