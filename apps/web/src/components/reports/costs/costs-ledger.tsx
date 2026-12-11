"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Transaction } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { KvRows } from "@/components/insights/kv-rows";
import { DepotName } from "@/components/transactions-table/row-parts";
import { ReportDetailLink, ReportDetailOverlay } from "@/components/reports/frame/report-detail";
import { Link } from "@/i18n/navigation";
import { rowCost } from "@/lib/reports/costs";
import { useCostsLabels } from "./use-costs-labels";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { cn, formatMoney } from "@/lib/utils";

/** Rows shown at first, and how many more each "Show more" reveals (the mock's 8 and 20). */
export const LEDGER_FIRST = 8;
export const LEDGER_STEP = 20;

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
/** Phones: two-line rows. From 760px: date, instrument, type, depot, fee (a wider date column
 *  when it carries the year). */
const cols = (withYear: boolean) =>
  withYear
    ? "grid-cols-[minmax(0,1fr)_auto] tab:grid-cols-[7rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_7rem]"
    : "grid-cols-[minmax(0,1fr)_auto] tab:grid-cols-[4.5rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_7rem]";

export interface LedgerDepot {
  name: string;
  code?: DepotCodeValue;
}

const isoDay = (iso: string) => iso.slice(0, 10);

/**
 * "Transactions with costs": the rows of the chosen year that carried a cost, newest first
 * (`hasFees=true`), each fee in its transaction's own currency. A row opens the transaction
 * overlay (`?tx=`). Whether a row's currency had a rate on its day is not on the row, so
 * the page banner and the by-currency box say what is left out, not the rows.
 */
export function CostsLedgerRows({
  period,
  total,
  rows,
  depots,
  withYear,
}: {
  /** "2026" or "Lifetime", for the summary line. */
  period: string;
  /** How many rows match in all (`rows` may hold fewer: the loader's cap). */
  total: number;
  rows: Transaction[];
  depots: Map<string, LedgerDepot>;
  /** Write the year in the date (the ledger spans several years). */
  withYear: boolean;
}) {
  const t = useTranslations("CostsReport");
  const tt = useTranslations("TxType");
  const labels = useCostsLabels();
  const locale = useLocale();
  const [shown, setShown] = useState(LEDGER_FIRST);
  const date = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
  const typeLabel = (type: string) => (tt.has(type) ? tt(type) : type);
  const visible = rows.slice(0, shown);
  const more = Math.min(LEDGER_STEP, rows.length - shown);

  return (
    <div className="grid min-w-0 gap-2">
      <p className="-mt-2 text-body-sm text-muted-foreground" data-testid="costs-ledger-summary">
        {visible.length < total
          ? t("ledgerSummary", { period, shown: visible.length, total })
          : t("ledgerSummaryAll", { period, total })}
      </p>
      <div
        aria-hidden
        className={cn(
          "hidden gap-3 pb-1 text-body-sm uppercase tracking-label text-muted-foreground tab:grid",
          cols(withYear),
        )}
      >
        <span>{t("colDate")}</span>
        <span>{t("colInstrument")}</span>
        <span>{t("colType")}</span>
        <span>{t("colDepot")}</span>
        <span className="text-right">{t("colFee")}</span>
      </div>
      <ul className="grid min-w-0" data-testid="costs-ledger">
        {visible.map((tx) => {
          const depot = depots.get(tx.portfolioId);
          const day = date.format(new Date(tx.executedAt));
          const instrument =
            tx.instrument?.symbol ?? (tx.type === "fee" ? labels.kind.account : "—");
          return (
            <li key={tx.id} className="border-t border-line first:border-t-0">
              <ReportDetailLink
                param="tx"
                value={tx.id}
                data-cost-row={tx.id}
                className={cn(
                  "grid min-h-hit min-w-0 items-center gap-x-3 rounded-sm py-1.5 text-body hover:bg-muted/60",
                  cols(withYear),
                  FOCUS,
                )}
              >
                <span className="tabular hidden whitespace-nowrap text-muted-foreground tab:block">
                  {day}
                </span>
                <span className="grid min-w-0">
                  <span className="truncate font-medium">{instrument}</span>
                  <span className="truncate text-body-sm text-muted-foreground tab:hidden">
                    {typeLabel(tx.type)} · {day}
                    {depot ? ` · ${depot.name}` : ""}
                  </span>
                </span>
                <span className="hidden truncate tab:block">{typeLabel(tx.type)}</span>
                <span className="hidden min-w-0 tab:block">
                  {depot ? <DepotName name={depot.name} code={depot.code} /> : "—"}
                </span>
                <span className="grid justify-items-end text-right">
                  <span className="tabular whitespace-nowrap font-medium">
                    {formatMoney(Number(rowCost(tx)), tx.currency, locale)}
                  </span>
                </span>
              </ReportDetailLink>
            </li>
          );
        })}
      </ul>
      {more > 0 && (
        <div>
          <Button variant="outline" onClick={() => setShown((n) => n + LEDGER_STEP)}>
            {t("showMore", { count: more })}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The transaction overlay (`?tx=<id>`): what the row cost, which kind it counts as, and the
 *  transaction's facts, with a link to the transaction itself (`/transactions/<id>/edit`, as the
 *  detail sheet and search open it: Activity has no link to one transaction yet). */
export function CostTransactionOverlay({
  rows,
  depots,
}: {
  rows: Transaction[];
  depots: Map<string, LedgerDepot>;
}) {
  const t = useTranslations("CostsReport");
  const tt = useTranslations("TxType");
  const labels = useCostsLabels();
  const tx = useTranslations("Transactions");
  const locale = useLocale();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const typeLabel = (type: string) => (tt.has(type) ? tt(type) : type);
  const sourceLabel = (source: string) =>
    tx.has(`sources.${source}`) ? tx(`sources.${source}`) : tx("sourcesOther");
  const qty = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });

  return (
    <ReportDetailOverlay
      param="tx"
      title={(id) => {
        const row = byId.get(id);
        if (!row) return "";
        return row.instrument
          ? `${typeLabel(row.type)} · ${row.instrument.symbol}`
          : typeLabel(row.type);
      }}
      description={(id) => {
        const row = byId.get(id);
        if (!row) return null;
        const depot = depots.get(row.portfolioId);
        return [depot?.name, isoDay(row.executedAt)].filter(Boolean).join(" · ");
      }}
      footer={(id) => (
        <Button asChild variant="outline">
          <Link href={`/transactions/${id}/edit`}>{t("openTransaction")}</Link>
        </Button>
      )}
    >
      {(id) => {
        const row = byId.get(id);
        if (!row) return null;
        const depot = depots.get(row.portfolioId);
        const costLabel =
          row.type === "fee"
            ? t("costFee")
            : row.type === "loan_repayment"
              ? t("costMargin")
              : t("costFees");
        const counted = labels.countedAs[row.feeKind ?? "none"];
        return (
          <div className="grid gap-4" data-testid="cost-detail">
            <div className="grid gap-1">
              <span className="text-body-sm text-muted-foreground">{costLabel}</span>
              <span className="tabular text-hero font-light">
                {formatMoney(Number(rowCost(row)), row.currency, locale)}
              </span>
              <span className="text-body-sm text-muted-foreground">{counted}</span>
            </div>
            <KvRows
              rows={[
                { key: "type", label: t("factType"), value: typeLabel(row.type) },
                { key: "date", label: t("factDate"), value: isoDay(row.executedAt) },
                {
                  key: "depot",
                  label: t("factDepot"),
                  value: depot ? <DepotName name={depot.name} code={depot.code} /> : "—",
                },
                ...(row.instrument
                  ? [
                      {
                        key: "instrument",
                        label: t("factInstrument"),
                        value: row.instrument.symbol,
                        sub: row.instrument.displayName ?? row.instrument.name,
                      },
                    ]
                  : []),
                {
                  key: "qty",
                  label: t("factQtyPrice"),
                  value: `${qty.format(Number(row.quantity))} × ${new Intl.NumberFormat(locale, {
                    maximumFractionDigits: 4,
                  }).format(Number(row.price))}`,
                  sub: row.currency,
                },
                {
                  key: "fees",
                  label: t("factFees"),
                  value: formatMoney(Number(row.fees), row.currency, locale),
                },
                { key: "source", label: t("factSource"), value: sourceLabel(row.source) },
              ]}
            />
          </div>
        );
      }}
    </ReportDetailOverlay>
  );
}
