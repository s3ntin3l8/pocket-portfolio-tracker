"use client";

import * as React from "react";
import { ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { YearLedger, YearLedgerRow } from "@portfolio/api-client";
import type { DocumentsResult } from "@/lib/server-api/documents";
import { ReportDetailLink } from "@/components/reports/frame/report-detail";
import { ReportLedger } from "@/components/reports/frame/report-slots";
import { INCOME_PROJECTION_CLASS } from "./hub-bar";
import { INCOME_BAR_CLASS, gainLossBarClass, gainLossTextClass } from "@/lib/reports/report-colour";
import {
  barShare,
  cellNumber,
  columnScales,
  expectedIncome,
  ledgerTotals,
  newestFirst,
  type LedgerColumn,
} from "@/lib/reports/overview";
import { cn, formatMoney, formatPercent, formatSignedMoney } from "@/lib/utils";
import type { CoverageDepot } from "@/lib/reports/documents-coverage";
import { YearSheet } from "./year-sheet";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/**
 * The row grid. From 1200px one line per year: year, five money columns, the year-end value, the
 * return and a chevron. On phones a row is two lines: the year with its value at the right, then
 * the other figures as labelled small text (STRUCTURE-reports round 7 §3).
 */
const ROW =
  "flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-line py-3 desk:grid desk:grid-cols-[4rem_repeat(5,minmax(0,1fr))_minmax(0,1.15fr)_minmax(0,0.8fr)_1.25rem] desk:items-start desk:gap-x-4";

/** Visual order below 1200px: year, value, line break, then the rest (from 1200px: DOM order). */
const PHONE_ORDER = {
  year: "order-0",
  value: "order-1 ml-auto",
  break: "order-2",
  rest: "order-3",
} as const;

/**
 * Reports overview › "Money by year" (`GET /networth/years`): one row per year, newest first,
 * the current year marked YTD, a total row, then the note on what each column is. A row opens
 * the year sheet (`?year=`), that one year read across every report.
 */
export function YearLedgerSection({
  ledger,
  documents,
  depots,
  currentYear,
}: {
  ledger: YearLedger;
  documents: DocumentsResult;
  depots: CoverageDepot[];
  currentYear: number;
}) {
  const t = useTranslations("Reports.ledger");
  const locale = useLocale();
  const currency = ledger.currency;
  const rows = newestFirst(ledger.years);
  const scales = columnScales(ledger.years);
  const totals = ledgerTotals(ledger.years);
  const m = (v: number) => formatMoney(v, currency, locale);
  // Signed when non-zero; a zero gain is a plain zero, never "+0".
  const sm = (v: number) => (v === 0 ? m(0) : formatSignedMoney(v, currency, locale));
  const ytd = ledger.years.find((r) => r.ytd);
  const holderLevel = ledger.years.some((r) => r.tax.unavailable === "holder_level");
  const partial = ledger.years.some((r) => r.tax.partial);

  const head = (key: string, label: string, className?: string) => (
    <span
      key={key}
      className={cn(
        "text-body-sm font-semibold uppercase tracking-label text-muted-foreground",
        className,
      )}
    >
      {label}
    </span>
  );

  const money = (row: YearLedgerRow, column: LedgerColumn) => {
    const v = cellNumber(row, column);
    if (column === "tax" && v === null) {
      return (
        <>
          <span className="text-muted-foreground">—</span>
          <span className="block text-body-sm text-muted-foreground">
            {row.tax.unavailable === "holder_level" ? t("taxHolderLevel") : t("taxNoAllowance")}
          </span>
        </>
      );
    }
    if (v === null) return <span className="text-muted-foreground">—</span>;
    if (column === "realized") {
      // Nothing realized is a plain zero ("—" means not measured).
      return v === 0 ? m(0) : <span className={gainLossTextClass(v)}>{sm(v)}</span>;
    }
    return (
      <>
        {m(v)}
        {column === "tax" && row.tax.partial && (
          <span aria-label={t("partialMark")} title={t("partialMark")}>
            *
          </span>
        )}
      </>
    );
  };

  const bar = (row: YearLedgerRow, column: LedgerColumn) => {
    const v = cellNumber(row, column);
    const share = barShare(v, scales[column]);
    // The expected income is its own segment after the received one, on the same scale.
    const expected =
      column === "income" ? barShare(Math.max(0, expectedIncome(row) ?? 0), scales[column]) : 0;
    if (share === 0 && expected === 0) return null;
    const fill =
      column === "income"
        ? INCOME_BAR_CLASS
        : column === "realized"
          ? gainLossBarClass(v)
          : "bg-foreground";
    return (
      <span aria-hidden className="mt-1.5 hidden h-1 w-full rounded-pill bg-muted desk:flex">
        <span
          data-segment="actual"
          className={cn("ml-auto h-full rounded-pill", fill)}
          style={{ width: `${share * 100}%` }}
        />
        {expected > 0 && (
          <span
            data-segment="expected"
            className={cn("h-full rounded-pill", INCOME_PROJECTION_CLASS)}
            style={{ width: `${expected * 100}%` }}
          />
        )}
      </span>
    );
  };

  const cell = (row: YearLedgerRow, column: LedgerColumn, label: string) => (
    <span
      key={column}
      className={cn(
        "tabular min-w-0 text-body-sm text-muted-foreground desk:text-right desk:text-body desk:text-foreground",
        PHONE_ORDER.rest,
        "desk:order-none",
      )}
    >
      <span className="desk:sr-only">{label} </span>
      <span className="text-foreground desk:font-medium">{money(row, column)}</span>
      {bar(row, column)}
    </span>
  );

  const ret = (row: YearLedgerRow) => (
    <span
      className={cn(
        "tabular min-w-0 text-body-sm text-muted-foreground desk:text-right desk:text-body",
        PHONE_ORDER.rest,
        "desk:order-none",
      )}
    >
      <span className="desk:sr-only">{t("short.return")} </span>
      {row.twr === null ? (
        <span title={t("notMeasured")}>—</span>
      ) : (
        <span className={cn("font-medium", gainLossTextClass(Number(row.twr)))}>
          {formatPercent(Number(row.twr), locale)}
        </span>
      )}
      <span className="ml-1 desk:ml-0 desk:block desk:text-body-sm desk:text-muted-foreground">
        {t("timeWeighted")}
      </span>
    </span>
  );

  const columns: [LedgerColumn, string][] = [
    ["netContributed", t("short.netContributed")],
    ["income", t("short.income")],
    ["realized", t("short.realized")],
    ["costs", t("short.costs")],
    ["tax", t("short.tax")],
  ];

  const notes = [
    t("noteIncome"),
    t("noteRealized"),
    holderLevel ? t("noteHolderLevel") : ledger.regime === "ID" ? t("noteTaxID") : t("noteTaxDE"),
    partial ? t("notePartial") : null,
    t("noteReturn"),
    ytd?.netWorthYearEnd
      ? t("noteValue", {
          year: ytd.year,
          date: new Intl.DateTimeFormat(locale, {
            day: "numeric",
            month: "short",
            timeZone: "UTC",
          }).format(new Date(`${ytd.netWorthYearEnd.date}T00:00:00Z`)),
        })
      : null,
    ledger.fxMissingCurrencies.length > 0
      ? t("noteFx", { currencies: ledger.fxMissingCurrencies.join(", ") })
      : null,
  ].filter(Boolean);

  return (
    <>
      <ReportLedger
        title={t("heading")}
        id="money-by-year"
        aside={
          <ul className="hidden flex-wrap justify-end gap-x-4 gap-y-1 text-body-sm text-muted-foreground desk:flex">
            <li className="flex items-center gap-1.5">
              <span aria-hidden className={cn("size-2.5 rounded-xs", INCOME_BAR_CLASS)} />
              {t("legendIncome")}
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden className={cn("size-2.5 rounded-xs", INCOME_PROJECTION_CLASS)} />
              {t("legendExpected")}
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-xs bg-foreground" />
              {t("legendNeutral")}
            </li>
          </ul>
        }
      >
        <p className="-mt-2 text-body-sm text-muted-foreground">{t("description")}</p>
        <div data-slot="year-ledger" className="grid min-w-0">
          <div aria-hidden className={cn(ROW, "hidden border-t-0 pt-0 desk:grid")}>
            {head("year", t("columns.year"))}
            {head("in", t("columns.netContributed"), "text-right")}
            {head("income", t("columns.income"), "text-right")}
            {head("realized", t("columns.realized"), "text-right")}
            {head("costs", t("columns.costs"), "text-right")}
            {head("tax", t("columns.tax"), "text-right")}
            {head("value", t("columns.value"), "text-right")}
            {head("return", t("columns.return"), "text-right")}
            <span />
          </div>
          {rows.map((row) => (
            <ReportDetailLink
              key={row.year}
              param="year"
              value={String(row.year)}
              data-year-row={row.year}
              className={cn(ROW, "group -mx-1 rounded-sm px-1 hover:bg-muted/50", FOCUS)}
            >
              <span className={cn("flex items-center gap-2", PHONE_ORDER.year, "desk:order-none")}>
                <span className="tabular text-body font-semibold">{row.year}</span>
                {row.ytd && (
                  <span className="rounded-pill px-1.5 text-body-sm text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
                    {t("ytd")}
                  </span>
                )}
              </span>
              {columns.map(([column, label]) => cell(row, column, label))}
              <span
                className={cn(
                  "tabular min-w-0 text-body font-semibold desk:text-right desk:font-medium",
                  PHONE_ORDER.value,
                  "desk:order-none desk:ml-0",
                )}
              >
                <span className="sr-only">{t("columns.value")} </span>
                {money(row, "value")}
                {bar(row, "value")}
              </span>
              <span aria-hidden className={cn("basis-full desk:hidden", PHONE_ORDER.break)} />
              {ret(row)}
              <ChevronRight
                aria-hidden
                className="hidden size-4 self-center text-muted-foreground group-hover:text-foreground desk:block"
              />
            </ReportDetailLink>
          ))}
          <div data-slot="year-ledger-total" className={cn(ROW, "border-t-line-strong")}>
            <span className={cn("text-body font-semibold", PHONE_ORDER.year, "desk:order-none")}>
              {t("total")}
            </span>
            {(
              [
                ["netContributed", m(Number(totals.netContributed))],
                ["income", m(Number(totals.income))],
                [
                  "realized",
                  <span key="r" className={gainLossTextClass(Number(totals.realized))}>
                    {sm(Number(totals.realized))}
                  </span>,
                ],
                ["costs", m(Number(totals.costs))],
                ["tax", totals.tax === null ? "—" : m(Number(totals.tax))],
              ] as [LedgerColumn, React.ReactNode][]
            ).map(([column, value]) => (
              <span
                key={column}
                className={cn(
                  "tabular text-body-sm text-muted-foreground desk:text-right desk:text-body desk:font-semibold desk:text-foreground",
                  PHONE_ORDER.rest,
                  "desk:order-none",
                )}
              >
                <span className="desk:sr-only">{columns.find(([c]) => c === column)?.[1]} </span>
                <span className="text-foreground">{value}</span>
              </span>
            ))}
            <span
              className={cn(
                "tabular text-body font-semibold desk:text-right",
                PHONE_ORDER.value,
                "desk:order-none desk:ml-0",
              )}
            >
              <span className="sr-only">{t("columns.value")} </span>
              {totals.value === null ? "—" : m(Number(totals.value))}
              <span className="block text-body-sm font-normal text-muted-foreground">
                {t("today")}
              </span>
            </span>
            <span aria-hidden className={cn("basis-full desk:hidden", PHONE_ORDER.break)} />
            <span className="hidden desk:block" />
            <span className="hidden desk:block" />
          </div>
        </div>
        <p
          data-slot="year-ledger-note"
          className="border-t border-line pt-3 text-body-sm text-muted-foreground"
        >
          {notes.join(" ")}
        </p>
      </ReportLedger>
      <YearSheet ledger={ledger} documents={documents} depots={depots} currentYear={currentYear} />
    </>
  );
}
