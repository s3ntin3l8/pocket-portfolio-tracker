"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { IncomeStats } from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { ExportCsvButton } from "@/components/export-csv-button";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { IncomeBarChartLegend } from "@/components/charts/income-bar-legend";
import { LazyIncomeBarChart as IncomeBarChart } from "@/components/charts/lazy";
import { IncomeHeatmap } from "@/components/charts/income-heatmap";
import { IncomeCalendar } from "@/components/income/income-calendar";
import { IncomeTimeline } from "@/components/income/income-timeline";
import type { IncomeEventRow } from "@/components/income/timeline-shared";
import { YieldsTable } from "@/components/income/yields-table";
import {
  ReportBreakdowns,
  ReportLeadBox,
  ReportStrip,
  type ReportFigure,
} from "@/components/reports/frame/report-slots";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { depotCodesById } from "@/components/transactions-table/row-parts";
import { calendarWindow, comingUp, todayKey, type IncomeScope } from "@/lib/reports/income";
import { INCOME_BAR_CLASS } from "@/lib/reports/report-colour";
import { formatMoney, formatPercent } from "@/lib/utils";
import { CALENDAR_ID, ComingUpBox } from "./coming-up";
import {
  ByClassBox,
  ByCurrencyBox,
  CashInterestBox,
  TopContributorsBox,
  WhatCountsBox,
} from "./income-boxes";
import { IncomePaymentOverlay, type PaymentDepot } from "./payment-overlay";

export interface IncomeDepot {
  id: string;
  name: string;
  accountHolderId: string | null;
  country: string | null;
}

/** A React key for a scope: a scope switch remounts the timeline, dropping lazily loaded
 *  rows of the previous scope. */
function scopeKeyOf(scope: IncomeScope): string {
  return scope.kind === "portfolio"
    ? `portfolio:${scope.portfolioId}`
    : scope.kind === "holder"
      ? `holder:${scope.holderId}`
      : "all";
}

/** Received and upcoming payments as one list of timeline rows. */
export function timelineRows(stats: IncomeStats): IncomeEventRow[] {
  return [
    ...stats.events,
    ...stats.upcoming.map((u) => ({
      ...u,
      transactionId: null,
      portfolioId: null,
      type: u.kind,
    })),
  ];
}

/** Export CSV (STRUCTURE-reports round 7 "Exports"): one line per payment on the timeline,
 *  received and forecast, built in the browser from the loaded report. */
export function useIncomeCsv(stats: IncomeStats) {
  const t = useTranslations("Income");
  const tt = useTranslations("TxType");
  const rows = timelineRows(stats).sort((a, b) => b.date.localeCompare(a.date));
  return {
    filename: "income.csv",
    label: t("exportCsv"),
    headers: [
      t("csv.date"),
      t("csv.symbol"),
      t("csv.name"),
      t("csv.type"),
      t("csv.status"),
      t("csv.amount"),
      t("csv.currency"),
    ],
    rows: rows.map((r) => [
      r.date,
      r.symbol ?? "",
      r.displayName ?? r.name ?? "",
      tt.has(r.type) ? tt(r.type) : r.type,
      r.status ? t(`csv.${r.status === "paid" ? "received" : "expected"}`) : t("csv.received"),
      r.amount,
      r.currency,
    ]),
  };
}

/** The header's Export CSV: an icon on phones, the labelled button from 760px. */
export function IncomeExportAction({ stats }: { stats: IncomeStats }) {
  const csv = useIncomeCsv(stats);
  return (
    <>
      <ExportCsvButton iconOnly className="tab:hidden" {...csv} />
      <ExportCsvButton className="hidden tab:inline-flex" {...csv} />
    </>
  );
}

/** This year's bar under the lead figure: received (green) and the projection (green, hatched). */
function ThisYearBar({ received, projected }: { received: number; projected: number }) {
  const total = received + projected;
  if (!(total > 0)) return null;
  const receivedPct = Math.max(0, Math.min(100, (received / total) * 100));
  return (
    <div
      aria-hidden
      className="mt-1 flex h-2 w-full max-w-sm overflow-hidden rounded-pill bg-muted"
    >
      <span className={`h-full ${INCOME_BAR_CLASS}`} style={{ width: `${receivedPct}%` }} />
      <span
        className="h-full bg-success/20"
        style={{
          width: `${100 - receivedPct}%`,
          backgroundImage:
            "repeating-linear-gradient(45deg, var(--color-success) 0 1.5px, transparent 1.5px 4px)",
        }}
      />
    </div>
  );
}

/**
 * The Income report (`/income`, STRUCTURE-reports round 8): the strip, then the lead box (income
 * per year with the payment calendar under it) beside the side column (coming up, by class, by
 * currency, cash interest, what counts here), top contributors and seasonality side by side,
 * trailing yield full width, and the payments timeline last. Below 1200px the boxes follow one
 * order: strip, lead, coming up, contributors and seasonality, yield, the side boxes (two across
 * from 760px), timeline. Coming up is drawn twice for that, once per breakpoint, and only one is
 * ever displayed, so the reading order matches what is seen.
 */
export function IncomeReportView({
  stats,
  depots,
  olderYears,
  today = todayKey(),
  scope,
}: {
  stats: IncomeStats;
  /** Today as `YYYY-MM-DD` (UTC), read once on the server. */
  today?: string;
  depots: IncomeDepot[];
  /** Years with income outside the timeline's first window, loaded on demand. */
  olderYears: string[];
  /** The selection the page figures were loaded for; the timeline's older years follow it. */
  scope: IncomeScope;
}) {
  const t = useTranslations("Income");
  const locale = useLocale();
  const currency = stats.displayCurrency;
  const m = (n: number | string) => formatMoney(Number(n), currency, locale);
  // Today comes from the server, so the server HTML and hydration agree across midnight.
  const now = new Date(`${today}T00:00:00Z`);
  const currentYear = today.slice(0, 4);
  const next = useMemo(() => comingUp(stats.upcoming, today), [stats.upcoming, today]);
  const rows = useMemo(() => timelineRows(stats), [stats]);
  const depotMap = useMemo(() => {
    const codes = depotCodesById(depots);
    return new Map<string, PaymentDepot>(
      depots.map((d) => [d.id, { name: d.name, code: codes.get(d.id) }]),
    );
  }, [depots]);

  // Strip.
  const received = Number(stats.thisYear);
  const projected = Number(stats.forecastRestOfYear);
  const fullYear = Number(stats.forecastFullYear);
  const lastYear = Number(stats.lastYear);
  const cashInterestRaw = Number(stats.forecastNextYearCashInterest ?? "0");
  // An older API omits the field: NaN must read as no cash interest, not render as €NaN.
  const cashInterestNext = Number.isFinite(cashInterestRaw) ? cashInterestRaw : 0;
  const vsLast = lastYear > 0 ? (fullYear - lastYear) / lastYear : null;
  const dayFmt = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const first = next[0];
  // This year's tax on income: withholding plus tax debits such as the Vorabpauschale, from
  // `/income`'s own year row; `total + taxWithheld` is the income before tax (`YearIncome`).
  const thisYearRow = stats.byYear.find((y) => y.year === currentYear);
  const withheld =
    thisYearRow?.taxWithheld !== undefined
      ? {
          taxWithheld: thisYearRow.taxWithheld,
          gross: Number(thisYearRow.total) + Number(thisYearRow.taxWithheld),
          net: thisYearRow.total,
        }
      : null;

  const figures: [ReportFigure, ReportFigure, ReportFigure, ReportFigure, ReportFigure] = [
    { key: "ttm", label: t("ttm"), value: m(stats.ttm) },
    {
      key: "next-year",
      label: t("forecastNext12"),
      value: m(stats.forecastNextYear),
      sub:
        cashInterestNext !== 0
          ? `${t("stripForecast")} · ${t("stripForecastCashInterest", { amount: m(stats.forecastNextYearCashInterest ?? "0") })}`
          : t("stripForecast"),
    },
    {
      key: "lifetime",
      label: t("lifetime"),
      value: m(stats.lifetimeTotal),
      sub: t("stripPayments", { count: stats.paymentCount }),
    },
    {
      key: "withheld",
      label: t("stripWithheld"),
      value: withheld ? m(withheld.taxWithheld) : "—",
      sub: withheld
        ? t("stripWithheldSub", { gross: m(withheld.gross), net: m(withheld.net) })
        : t("stripWithheldUnavailable"),
    },
    {
      key: "next-payment",
      label: t("stripNextPayment"),
      value: first ? dayFmt.format(new Date(`${first.date}T00:00:00Z`)) : "—",
      sub: first
        ? t("stripNextPaymentSub", {
            symbol: first.symbol,
            amount: formatMoney(Number(first.amount), first.currency, locale),
          })
        : t("comingUpNone"),
    },
  ];

  // Lead chart: one bar per year, this year's projection stacked on it, next year neutral.
  const yearBars = [
    ...stats.byYear.map((y) => ({
      label: y.year,
      value: Number(y.total),
      ...(y.year === currentYear ? { projected } : {}),
    })),
    {
      label: t("nextYear"),
      value: Number(stats.forecastNextYear),
      forecast: true,
      ...(cashInterestNext !== 0 ? { forecastCashInterest: cashInterestNext } : {}),
    },
  ];
  const monthFmt = new Intl.DateTimeFormat(locale, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const calWindow = calendarWindow(now);

  const comingUpBox = (className: string) => <ComingUpBox payments={next} className={className} />;

  return (
    <>
      <FxMissingBanner currencies={stats.fxMissingCurrencies ?? []} />

      <ReportStrip
        label={t("stripLabel")}
        lead={{
          key: "this-year",
          label: t("thisYearEstimate"),
          value: m(fullYear),
          sub: (
            <>
              <ThisYearBar received={received} projected={projected} />
              <span className="mt-1 block">
                {[
                  t("stripReceived", { amount: m(received) }),
                  projected > 0 ? t("stripProjected", { amount: m(projected) }) : null,
                  vsLast !== null
                    ? `${formatPercent(vsLast, locale)} ${t("vsLastYear", { year: String(Number(currentYear) - 1) })}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </>
          ),
        }}
        figures={figures}
      />

      <SettingsColumns
        sideTwoUp
        main={
          <>
            <ReportLeadBox
              id="income-per-year"
              title={t("perYearTitle")}
              description={t("perYearSubtitle")}
            >
              <IncomeBarChartLegend />
              {stats.byYear.length > 0 && <IncomeBarChart data={yearBars} currency={currency} />}
              <section
                id={CALENDAR_ID}
                aria-labelledby={`${CALENDAR_ID}-title`}
                className="grid scroll-mt-[calc(var(--topbar-h)+16px)] gap-3 border-t border-line pt-4"
              >
                <div className="grid gap-0.5">
                  <h3
                    id={`${CALENDAR_ID}-title`}
                    className="text-micro font-semibold uppercase tracking-label text-muted-foreground"
                  >
                    {t("calendarTitle")}
                  </h3>
                  <p className="text-body-sm text-muted-foreground">
                    {t("calendarWindow", {
                      from: monthFmt.format(calWindow.from),
                      to: monthFmt.format(calWindow.to),
                    })}
                  </p>
                </div>
                {stats.upcoming.length > 0 ? (
                  <IncomeCalendar upcoming={stats.upcoming} />
                ) : (
                  <p className="text-body-sm text-muted-foreground">{t("calendarEmptyBody")}</p>
                )}
              </section>
            </ReportLeadBox>

            {comingUpBox("desk:hidden")}

            {(stats.byInstrument.length > 0 || stats.monthly.length > 0) && (
              <ReportBreakdowns>
                {stats.byInstrument.length > 0 && <TopContributorsBox stats={stats} />}
                {stats.monthly.length > 0 && (
                  <BentoBox title={t("seasonalityTitle")} tone="side" wrapTitle>
                    <p className="-mt-2 text-body-sm text-muted-foreground">
                      {t("seasonalitySubtitle")}
                    </p>
                    <IncomeHeatmap monthly={stats.monthly} currency={currency} />
                  </BentoBox>
                )}
              </ReportBreakdowns>
            )}

            {stats.yields.length > 0 && (
              <BentoBox title={t("yieldTitle")} className="overflow-hidden" wrapTitle>
                <p className="-mt-2 text-body-sm text-muted-foreground">{t("yieldSubtitle")}</p>
                <YieldsTable rows={stats.yields} />
              </BentoBox>
            )}
          </>
        }
        side={
          <>
            {comingUpBox("hidden desk:grid")}
            <ByClassBox stats={stats} />
            <ByCurrencyBox stats={stats} />
            <CashInterestBox stats={stats} />
            <WhatCountsBox currency={currency} />
          </>
        }
      />

      {rows.length > 0 && (
        <IncomeTimeline
          key={scopeKeyOf(scope)}
          rows={rows}
          locale={locale}
          olderYears={olderYears}
          scope={scope}
        />
      )}

      <IncomePaymentOverlay upcoming={stats.upcoming} events={stats.events} depots={depotMap} />
    </>
  );
}
