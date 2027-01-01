import { getTranslations } from "next-intl/server";
import { Upload } from "lucide-react";
import { DataState } from "@/components/data-state";
import { ScopeLink } from "@/components/scope-link";
import { Button } from "@/components/ui/button";
import type { KvRow } from "@/components/insights/kv-rows";
import { KindBar } from "@/components/reports/costs/kind-bar";
import {
  contributionsReport,
  documentsScopeReport,
  feesReport,
  goldReport,
  incomeReport,
  taxDocumentsReport,
  taxIdDetailReport,
  taxRegimeOf,
  taxReport,
  tradesReport,
  yearsReport,
} from "@/components/reports/reports-data";
import { GainFigure } from "@/components/gain-figure";
import { mergeContributionValue } from "@/lib/chart-series";
import { retryAfterOf } from "@/lib/data-status";
import { ID_ALL_PORTFOLIOS_ID } from "@/lib/server-api/_shared";
import { toneOf } from "@/lib/tone";
import { firstCostYear, largestKind, yearRow } from "@/lib/reports/costs";
import {
  documentsCoverage,
  documentsSummary,
  toCoverageDepot,
  uploadParam,
} from "@/lib/reports/documents-coverage";
import {
  INCOME_BAR_CLASS,
  gainLossBarClass,
  gainLossTextClass,
  neutralStepStyle,
} from "@/lib/reports/report-colour";
import {
  cn,
  formatMoney,
  formatPercent,
  formatPercentUnsigned,
  formatSignedMoney,
} from "@/lib/utils";
import { HubBar, INCOME_PROJECTION_CLASS, TAX_EXCESS_CLASS } from "./hub-bar";
import { HubEntry, Raised } from "./hub-entry";
import { HUB_LAST_BOX_CLASS } from "./hub-skeleton";
import { SavingsMiniChart } from "./savings-mini-chart";

/*
 * One async server component per report on the Reports overview (STRUCTURE-reports rounds 6/7,
 * "Hub"). Each awaits its own request-cached loader, so every box streams behind its own
 * <Suspense>. A box whose source failed or is empty renders nothing; failures are said once,
 * by <ReportsStatus>, except the Documents box which owns its documents failure.
 *
 * Every figure is the API's; a box only picks this year's row, formats and tones it with the
 * colour rule (`lib/reports/report-colour.ts`).
 */

type BoxProps = { locale: string; currentYear: number };

const n = (v: string | null | undefined): number => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

/** "18 Dec" in the page's language (UTC: the API's dates are calendar days). */
function shortDate(date: string, locale: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(d);
}

/** "Jan 2021" in the page's language. */
function monthYear(month: string, locale: string): string {
  const d = new Date(`${month}-01T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return month;
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

export async function IncomeBox({ locale, currentYear }: BoxProps) {
  const [t, income] = await Promise.all([getTranslations("Reports"), incomeReport()]);
  if (income.status !== "ok") return null;
  const s = income.data;
  const m = (v: number) => formatMoney(v, s.displayCurrency, locale);
  const received = n(s.thisYear);
  const rest = Math.max(0, n(s.forecastRestOfYear));
  const fullYear = n(s.forecastFullYear);
  const lastYear = n(s.lastYear);
  // The full-year outlook (received + projected) against last year's received, as the Income
  // page's own headline compares them.
  const vsLastYear = lastYear > 0 ? (fullYear - lastYear) / lastYear : null;
  const today = new Date().toISOString().slice(0, 10);
  const next =
    [...s.upcoming]
      .filter((p) => p.date >= today && p.status !== "paid")
      .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;

  const facts: KvRow[] = [];
  if (next) {
    facts.push({
      key: "next",
      label: t("income.nextPayment"),
      value: t("income.nextPaymentValue", {
        date: shortDate(next.date, locale),
        symbol: next.symbol,
      }),
      sub: t("income.nextPaymentSub", {
        amount: formatMoney(n(next.amount), next.currency, locale),
      }),
    });
  }
  facts.push({ key: "ttm", label: t("income.ttm"), value: m(n(s.ttm)) });
  if (vsLastYear !== null) {
    facts.push({
      key: "vs",
      label: t("income.vsLastYear", { year: currentYear - 1 }),
      value: formatPercent(vsLastYear, locale),
      sub: t("income.vsLastYearSub"),
    });
  }

  return (
    <HubEntry
      title={t("income.title")}
      href="/income"
      openLabel={t("open", { report: t("income.title") })}
      lead={m(received)}
      leadSub={rest > 0 ? t("income.leadExpected", { amount: m(fullYear) }) : t("income.lead")}
      visual={
        received + rest > 0 ? (
          <HubBar
            segments={[
              { key: "received", value: received, className: INCOME_BAR_CLASS },
              { key: "expected", value: rest, className: INCOME_PROJECTION_CLASS },
            ]}
          />
        ) : undefined
      }
      facts={facts}
    />
  );
}

export async function TradesBox({ locale, currentYear }: BoxProps) {
  const [t, trades] = await Promise.all([getTranslations("Reports"), tradesReport()]);
  if (!(trades.status === "ok" && trades.data.trades.length > 0)) return null;
  const log = trades.data;
  // Signed when non-zero; nothing realized is a plain zero, never "+0".
  const m = (v: number) =>
    v === 0
      ? formatMoney(0, log.displayCurrency, locale)
      : formatSignedMoney(v, log.displayCurrency, locale);
  // No row for this year means nothing was realized this year: 0, never the all-time total.
  const thisYear = n(log.realizedByYear.find((y) => y.year === currentYear)?.amount);
  const closed = log.trades.filter((tr) => tr.status === "closed");
  const wins = closed
    .filter((tr) => n(tr.totalReturn) > 0)
    .reduce((sum, tr) => sum + n(tr.totalReturn), 0);
  const losses = closed
    .filter((tr) => n(tr.totalReturn) < 0)
    .reduce((sum, tr) => sum - n(tr.totalReturn), 0);
  const allTime = n(log.totalRealized);

  const facts: KvRow[] = [];
  if (log.winRate !== null) {
    facts.push({
      key: "win",
      label: t("trades.winRate"),
      // A share of trades, not a gain: unsigned and ink.
      value: formatPercentUnsigned(log.winRate, locale),
      sub: t("trades.winRateSub", { count: closed.length }),
    });
  }
  facts.push({
    key: "all",
    label: t("trades.allTime"),
    value: m(allTime),
    valueClassName: gainLossTextClass(allTime),
  });

  return (
    <HubEntry
      title={t("trades.title")}
      href="/trades"
      openLabel={t("open", { report: t("trades.title") })}
      lead={m(thisYear)}
      leadClassName={gainLossTextClass(thisYear)}
      leadSub={t("trades.lead")}
      visual={
        wins + losses > 0 ? (
          <HubBar
            segments={[
              { key: "wins", value: wins, className: gainLossBarClass(1) },
              { key: "losses", value: losses, className: gainLossBarClass(-1) },
            ]}
          />
        ) : undefined
      }
      facts={facts}
    />
  );
}

export async function CostsBox({ locale, currentYear }: BoxProps) {
  const [t, tc, fees] = await Promise.all([
    getTranslations("Reports"),
    getTranslations("CostsReport"),
    feesReport(),
  ]);
  if (fees.status !== "ok") return null;
  const r = fees.data;
  const m = (v: number) => formatMoney(v, r.currency, locale);
  const year = yearRow(r, currentYear);
  const since = firstCostYear(r);
  const largest = largestKind(r.total);
  const share = year?.tradingCostShare ?? null;

  const facts: KvRow[] = [
    {
      key: "share",
      label: t("costs.share"),
      value: share === null ? "—" : formatPercentUnsigned(n(share), locale),
      sub: share === null ? t("costs.shareNone") : t("costs.shareSub"),
    },
  ];
  if (largest) {
    facts.push({
      key: "largest",
      label: t("costs.largest"),
      value: {
        order: tc("kinds.order"),
        savingsPlan: tc("kinds.savingsPlan"),
        account: tc("kinds.account"),
        financing: tc("kinds.financing"),
        other: tc("kinds.other"),
      }[largest.kind],
      sub: t("costs.largestSub", { amount: m(largest.amount) }),
    });
  }

  return (
    <HubEntry
      title={t("costs.title")}
      href="/reports/costs"
      openLabel={t("open", { report: t("costs.title") })}
      lead={m(n(year?.total))}
      leadSub={
        since !== null
          ? t("costs.lead", { lifetime: m(n(r.total.total)), year: since })
          : t("costs.leadNoHistory")
      }
      visual={year && n(year.total) > 0 ? <KindBar totals={year} /> : undefined}
      facts={facts}
    />
  );
}

export async function SavingsBox({ locale }: BoxProps) {
  const [t, contributions] = await Promise.all([getTranslations("Reports"), contributionsReport()]);
  if (contributions.status !== "ok") return null;
  const s = contributions.data;
  const currency = s.displayCurrency;
  const value = n(s.currentValue);
  const netContributed = n(s.netContributed);
  const gain = value - netContributed;
  const points = mergeContributionValue(s.dailySeries, contributions.valueHistory);
  const firstMonth = s.series[0]?.month ?? null;

  const facts: KvRow[] = [
    {
      key: "monthly",
      label: t("savings.monthly"),
      value: formatMoney(n(s.monthlyAverage), currency, locale),
    },
  ];
  if (s.xirr !== null) {
    facts.push({
      key: "xirr",
      label: t("savings.xirr"),
      value: formatPercent(s.xirr, locale),
      valueClassName: gainLossTextClass(s.xirr),
      sub: firstMonth ? t("savings.xirrSub", { month: monthYear(firstMonth, locale) }) : undefined,
    });
  }

  return (
    <HubEntry
      title={t("savings.title")}
      href="/savings"
      openLabel={t("open", { report: t("savings.title") })}
      lead={formatMoney(value, currency, locale)}
      leadSub={
        s.simpleGainPct !== null ? (
          <GainFigure
            layout="inline"
            amount={formatSignedMoney(gain, currency, locale)}
            tone={toneOf(gain)}
            basis="contributed"
            amountClassName="font-medium"
            className="text-body-sm"
          />
        ) : (
          t("savings.lead")
        )
      }
      visual={
        points.length >= 2 ? (
          <div className="grid gap-2">
            <SavingsMiniChart points={points} label={t("savings.chartLabel")} />
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
              <li className="flex items-center gap-1.5">
                <span aria-hidden className="h-0 w-3.5 border-t-2 border-foreground" />
                {t("savings.chartValue")}
              </li>
              <li className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="h-0 w-3.5 border-t-2 border-dashed border-muted-foreground"
                />
                {t("savings.chartContributed", {
                  amount: formatMoney(netContributed, currency, locale, {
                    maximumFractionDigits: 0,
                    minimumFractionDigits: 0,
                  }),
                })}
              </li>
            </ul>
          </div>
        ) : undefined
      }
      facts={facts}
    />
  );
}

export async function TaxBox({ locale, currentYear }: BoxProps) {
  const [t, taxResult, regime, years] = await Promise.all([
    getTranslations("Reports"),
    taxReport(),
    taxRegimeOf(),
    yearsReport(),
  ]);
  const holders = taxResult.status === "ok" ? taxResult.holders : [];
  const row =
    years.status === "ok" ? (years.data.years.find((y) => y.year === currentYear) ?? null) : null;
  if (holders.length === 0 && !row) return null;
  const currency = years.status === "ok" ? years.data.currency : (holders[0]?.currency ?? "EUR");
  const m = (v: number, c = currency) => formatMoney(v, c, locale);
  const estimated = row?.tax.estimated ?? null;
  const title = t("tax.titleYear", { year: currentYear });
  const idDetail = regime === "ID" ? await taxIdDetailReport() : null;

  const people =
    regime === "ID"
      ? holders
          // All portfolios under ID is one merged entry, not a person: the lead already is it.
          .filter((h) => h.holder.id !== ID_ALL_PORTFOLIOS_ID)
          .map((h) => {
            // A failed load is not "no tax": no figure, no split (ReportsStatus has the retry).
            if (idDetail?.failed.has(h.holder.id)) {
              return (
                <li
                  key={h.holder.id}
                  className="flex justify-between gap-3 border-t border-line pt-2"
                >
                  <span className="min-w-0 truncate text-body font-medium">{h.holder.name}</span>
                  <span className="text-body">—</span>
                </li>
              );
            }
            const id = idDetail?.details.get(h.holder.id)?.indonesianFinalTax;
            const total = n(id?.estimatedTax);
            const withheld = n(id?.taxWithheldAtSource);
            const self = n(id?.taxToSelfPay);
            return (
              <li key={h.holder.id} className="grid gap-1.5 border-t border-line pt-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-body font-medium">{h.holder.name}</span>
                  <span className="tabular text-body">{m(total, h.currency)}</span>
                </div>
                {total > 0 ? (
                  <>
                    <HubBar
                      segments={[
                        { key: "withheld", value: withheld, style: neutralStepStyle(0) },
                        { key: "self", value: self, style: neutralStepStyle(2) },
                      ]}
                    />
                    <span className="text-body-sm text-muted-foreground">
                      {t("tax.idSplit", {
                        withheld: m(withheld, h.currency),
                        self: m(self, h.currency),
                      })}
                    </span>
                  </>
                ) : (
                  <span className="text-body-sm text-muted-foreground">{t("tax.idNone")}</span>
                )}
              </li>
            );
          })
      : holders
          .filter((h) => h.allowanceUsage)
          .map((h) => {
            const a = h.allowanceUsage!;
            const cap = n(a.allowanceAnnual);
            const used = n(a.usedYtd);
            const excess = n(a.taxableExcess);
            const whole = Math.max(cap, used) + excess;
            return (
              <li key={h.holder.id} className="grid gap-1.5 border-t border-line pt-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-body font-medium">{h.holder.name}</span>
                  {a.estimatedTax !== undefined && (
                    <span className="tabular text-body">{m(n(a.estimatedTax), h.currency)}</span>
                  )}
                </div>
                {whole > 0 && (
                  <HubBar
                    fill={1}
                    segments={[
                      { key: "used", value: used, style: neutralStepStyle(0) },
                      { key: "left", value: Math.max(0, cap - used) },
                      { key: "excess", value: excess, className: TAX_EXCESS_CLASS },
                    ]}
                  />
                )}
                <span className="text-body-sm text-muted-foreground">
                  {t("tax.used", { used: m(used, h.currency), cap: m(cap, h.currency) })}
                  {excess > 0 ? ` · ${t("tax.exceeded")}` : ""}
                </span>
              </li>
            );
          });

  return (
    <HubEntry
      title={title}
      href="/tax"
      openLabel={t("open", { report: title })}
      lead={estimated === null ? "—" : m(n(estimated))}
      leadSub={
        estimated === null && row?.tax.unavailable === "no_tax_allowance"
          ? t("tax.leadUnavailable")
          : estimated === null && row?.tax.unavailable === "holder_level"
            ? t("tax.leadHolderLevel")
            : regime === "ID"
              ? t("tax.leadId")
              : t("tax.lead")
      }
      extra={
        people.length > 0 ? (
          <ul className="grid gap-2" data-slot="tax-people">
            {people}
          </ul>
        ) : undefined
      }
    />
  );
}

export async function GoldBox({ locale }: BoxProps) {
  const [t, tg, gold] = await Promise.all([
    getTranslations("Reports"),
    getTranslations("Gain"),
    goldReport(),
  ]);
  if (!(gold.status === "ok" && (gold.data.holdings.length > 0 || gold.data.plans.length > 0)))
    return null;
  const g = gold.data;
  const currency = g.displayCurrency;
  const unrealized = n(g.totals.unrealized);
  const measuredCost = n(g.totals.measuredCost);
  const openPlans = g.plans.filter((p) => !p.completed).length;
  const owed = Object.entries(
    g.totals.outstandingTotalByCurrency ?? g.totals.outstandingByCurrency ?? {},
  )
    .filter(([, v]) => n(v) !== 0)
    .map(([c, v]) => formatMoney(n(v), c, locale))
    .join(" · ");

  const facts: KvRow[] = [];
  if (measuredCost > 0) {
    facts.push({
      key: "gain",
      label: t("gold.gain"),
      value: formatSignedMoney(unrealized, currency, locale),
      valueClassName: gainLossTextClass(unrealized),
      sub: tg("basisCost"),
    });
  }
  facts.push({
    key: "weight",
    label: t("gold.weight"),
    value: `${new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(n(g.totals.grams))} g`,
  });
  facts.push(
    owed
      ? {
          key: "owed",
          label: t("gold.owed"),
          value: owed,
          sub: t("gold.owedSub", { count: openPlans }),
        }
      : { key: "plans", label: t("gold.openPlans"), value: String(openPlans) },
  );

  return (
    <HubEntry
      title={t("gold.title")}
      href="/reports/gold"
      openLabel={t("open", { report: t("gold.title") })}
      lead={formatMoney(n(g.totals.value), currency, locale)}
      leadSub={t("gold.lead")}
      facts={facts}
    />
  );
}

export async function DocumentsBox({ currentYear }: BoxProps) {
  const [t, tp, documents, scope] = await Promise.all([
    getTranslations("Reports"),
    getTranslations("ReportFrame"),
    taxDocumentsReport(),
    documentsScopeReport(),
  ]);
  if (documents.status !== "ok") {
    return (
      <HubEntry
        title={t("documents.title")}
        href="/reports/documents"
        openLabel={t("open", { report: tp("pills.documents") })}
        className={HUB_LAST_BOX_CLASS}
        lead={
          <Raised className="font-normal">
            <DataState compact status={documents.status} retryAfter={retryAfterOf(documents)} />
          </Raised>
        }
      />
    );
  }
  const summary = documentsSummary(documents.data);
  const coverage = documentsCoverage(
    scope.portfolios.map(toCoverageDepot),
    documents.data,
    currentYear,
  );
  const missing = coverage.latestMissing[0];
  const uploadHref = missing
    ? `/reports/documents?upload=${encodeURIComponent(uploadParam(missing.id, coverage.latestYear))}`
    : "/reports/documents";
  // One dot per depot with a report in or due for that year.
  const dots = coverage.rows.flatMap((row) => {
    const cell = row.cells[row.cells.length - 1];
    if (!cell || cell.kind === "none") return [];
    return [{ id: row.depot.id, name: row.depot.name, in: cell.kind === "in" }];
  });

  return (
    <HubEntry
      title={t("documents.title")}
      href="/reports/documents"
      openLabel={t("open", { report: tp("pills.documents") })}
      className={HUB_LAST_BOX_CLASS}
      bodyClassName="desk:flex-row desk:items-end desk:gap-10"
      lead={String(summary.total)}
      leadSub={t("documents.lead", { fromTr: summary.fromSync, uploaded: summary.uploaded })}
      visual={
        dots.length > 0 ? (
          <div className="grid gap-1.5">
            <span className="text-body-sm text-muted-foreground">
              {t("documents.coverage", {
                year: coverage.latestYear,
                in: coverage.latestIn,
                total: dots.length,
              })}
            </span>
            <ul className="flex flex-wrap gap-1.5" data-slot="coverage-dots">
              {dots.map((d) => (
                <li
                  key={d.id}
                  title={t("documents.coverageDot", {
                    depot: d.name,
                    state: d.in ? t("documents.dotIn") : t("documents.dotMissing"),
                  })}
                  className={cn("h-2 w-5 rounded-xs", d.in ? "bg-foreground" : TAX_EXCESS_CLASS)}
                >
                  <span className="sr-only">
                    {t("documents.coverageDot", {
                      depot: d.name,
                      state: d.in ? t("documents.dotIn") : t("documents.dotMissing"),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : undefined
      }
      extra={
        scope.portfolios.length > 0 ? (
          <Raised className="desk:ml-auto">
            <Button asChild variant="outline">
              <ScopeLink href={uploadHref}>
                <Upload aria-hidden />
                {t("documents.upload")}
              </ScopeLink>
            </Button>
          </Raised>
        ) : undefined
      }
    />
  );
}
