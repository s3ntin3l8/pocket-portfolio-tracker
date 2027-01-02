"use client";

import { useEffect, useMemo, useState } from "react";
import { Decimal } from "decimal.js";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { ContributionStats, GainSummary, PerformancePoint } from "@portfolio/api-client";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { GainExplainerBody } from "@/components/gain-explainer";
import { GainFigure } from "@/components/gain-figure";
import {
  LazyContributionsChart as ContributionsChart,
  LazySavingsChart as SavingsChart,
} from "@/components/charts/lazy";
import { CashOnHandCard, type CashDepotRow } from "@/components/savings/cash-on-hand-card";
import {
  ReportBreakdown,
  ReportBreakdowns,
  ReportLeadBox,
  ReportLedger,
  ReportStrip,
} from "@/components/reports/frame/report-slots";
import { ReportDetailLink, ReportDetailOverlay } from "@/components/reports/frame/report-detail";
import { depotCodesById } from "@/components/transactions-table/row-parts";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { Switch } from "@/components/ui/switch";
import { gainLossTextClass } from "@/lib/reports/report-colour";
import {
  RETURN_MAX,
  RETURN_MIN,
  clampNumber,
  parseProjectionView,
  projectScenarios,
  yearsToTarget,
} from "@/lib/reports/savings";
import { syncUrlParams } from "@/lib/url-state";
import { toneOf } from "@/lib/tone";
import { cn, formatMoney, formatPercent, formatSignedMoney } from "@/lib/utils";
import { ProjectionSettings } from "./projection-settings";
import {
  ContributedByDepot,
  ContributedPerYear,
  type DepotContribution,
} from "./savings-breakdowns";
import { SavingsPlans, type PlanGroup } from "./savings-plans";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/**
 * Reports › Savings (STRUCTURE-reports rounds 7 and 8) on the report frame:
 *
 * - Strip: net contributed (lead), average per month, current value, gain vs net contributed
 *   (with "How is this gain calculated?", `?explain=1`), XIRR, total return vs gross contributed.
 * - Lead: contributions over time, with the "Show projection" switch (`?projection=1&years=`):
 *   the projection is drawn in the same chart right of a Today divider, in neutral ink only.
 * - Breakdowns: contributed per year, by depot, and the two kinds of depot.
 * - Side: projection settings (first), cash on hand. Below 1200px the columns interleave:
 *   strip, chart, settings, breakdowns, cash, plans.
 * - Ledger: savings plans grouped by depot (`?plan=`, `?targets=`).
 *
 * Every figure is the API's; the projection is `forecastSeries` (`@portfolio/core`), a what-if
 * that is never saved.
 */
export function SavingsReport({
  contributions: c,
  valueHistory,
  gain,
  perYear,
  depots: depotRows,
  planGroups: planRows,
  allDepots,
  singleDepot,
  scopeMonthly,
  cash,
  currentYear,
}: {
  contributions: ContributionStats;
  valueHistory: PerformancePoint[];
  gain: GainSummary | null;
  perYear: { year: number; ytd: boolean; netContributed: number }[] | null;
  depots: DepotContribution[];
  planGroups: PlanGroup[];
  /** Every depot, so a depot's code is the same as on every other page. */
  allDepots: { id: string; name: string; accountHolderId: string | null; country: string | null }[];
  singleDepot: boolean;
  /** Active plans per month in the display currency (the projection's monthly seed). */
  scopeMonthly: string | null;
  /** Cash per depot and currency (display currency), or null when neither a per-depot split nor a single depot is known. */
  cash: { displayCurrency: string; rows: CashDepotRow[]; fxMissingCurrencies?: string[] } | null;
  currentYear: number;
}) {
  const t = useTranslations("SavingsReport");
  const ts = useTranslations("Savings");
  const locale = useLocale();
  const currency = c.displayCurrency;
  const codes = useMemo(() => depotCodesById(allDepots), [allDepots]);
  const depots = depotRows.map((d) => ({ ...d, code: d.code ?? codes.get(d.id) }));
  const planGroups = planRows.map((g) => ({ ...g, code: g.code ?? codes.get(g.depotId) }));
  const m = (n: number) => formatMoney(n, currency, locale);
  const whole = (n: number) =>
    formatMoney(n, currency, locale, { minimumFractionDigits: 0, maximumFractionDigits: 0 });

  // Gain vs NET CONTRIBUTED, from the scope's one GainSummary when there is one, so the strip,
  // the chart's figures and the explainer agree (audit G2).
  const value = Number(gain?.value ?? c.currentValue);
  const netContributed = Number(gain?.netContributed ?? c.netContributed);
  const gainAmount = new Decimal(gain?.value ?? c.currentValue)
    .minus(gain?.netContributed ?? c.netContributed)
    .toNumber();
  const gainPct = c.simpleGainPct !== null ? formatPercent(c.simpleGainPct, locale) : null;

  // --- Projection: view state in the URL, inputs in React state (never saved).
  const searchParams = useSearchParams();
  const initial = parseProjectionView(searchParams);
  const target = useMemo(() => {
    const years = yearsToTarget({
      birthYear: c.birthYear,
      portfolioType: c.portfolioType,
      retirementAge: c.retirementAge,
      currentYear,
    });
    return years == null
      ? null
      : { kind: c.portfolioType === "child" ? ("child" as const) : ("retirement" as const), years };
  }, [c.birthYear, c.portfolioType, c.retirementAge, currentYear]);
  const planMonthly = Number(scopeMonthly ?? 0);
  const [on, setOn] = useState(initial.on);
  const [years, setYears] = useState(initial.years ?? target?.years ?? 10);
  const [monthly, setMonthly] = useState(() =>
    Math.round(planMonthly > 0 ? planMonthly : Math.max(0, Number(c.monthlyAverage))),
  );
  const [ratePct, setRatePct] = useState(() =>
    clampNumber(Math.round(Number(c.seedAnnualReturn) * 200) / 2, RETURN_MIN, RETURN_MAX),
  );
  const projection = useMemo(
    () =>
      projectScenarios({
        presentValue: c.currentValue,
        netContributed: c.netContributed,
        monthly,
        ratePct,
        years,
      }),
    [c.currentValue, c.netContributed, monthly, ratePct, years],
  );

  // A view-state write read back through `useSearchParams`: shallow, no history entry, never a
  // toast.
  useEffect(() => {
    syncUrlParams(
      on ? { projection: "1", years: String(years) } : { projection: null, years: null },
    );
  }, [on, years]);

  const showProjection = () => {
    setOn(true);
    document.getElementById("savings-lead")?.scrollIntoView({ block: "start" });
  };

  const since = c.dailySeries[0]?.date ?? c.series[0]?.month;
  const sinceLabel = since
    ? new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
        new Date(since.length === 7 ? `${since}-01` : since),
      )
    : null;
  const carriedDays = valueHistory.filter((p) => p.netWorthCarried === true).length;
  const hasHistory = valueHistory.length >= 2;

  const explainLink = (label: string, className?: string) =>
    gain ? (
      <ReportDetailLink
        param="explain"
        value="1"
        className={cn(
          "inline-flex min-h-hit w-fit items-center rounded-sm underline underline-offset-2 hover:text-foreground",
          FOCUS,
          className,
        )}
      >
        {label}
      </ReportDetailLink>
    ) : null;

  const gainText = formatSignedMoney(gainAmount, currency, locale);
  const longGain = gainText.length > 13;
  const gainFigure = (
    <GainFigure
      amount={gainText}
      pct={gainPct}
      tone={toneOf(gainAmount)}
      basis="contributed"
      amountClassName="text-xl font-medium"
      pctClassName="text-body-sm font-medium"
    />
  );

  return (
    <>
      <FxMissingBanner currencies={c.fxMissingCurrencies} />

      <ReportStrip
        label={t("stripLabel")}
        // Long amounts (rupiah) cannot share one row with five figures: keep the lead on its
        // own row at every width, as Tax does for its Indonesian lead box, and give the gain its
        // own row on phones.
        stacked={longGain}
        lead={{
          key: "net",
          label: t("figNet"),
          value: m(Number(c.netContributed)),
          sub: sinceLabel ? t("netSub", { date: sinceLabel }) : t("netSubNoDate"),
        }}
        figures={
          [
            {
              key: "monthly",
              label: ts("monthlyAverage"),
              value: m(Number(c.monthlyAverage)),
              sub: ts("monthsElapsed", { count: c.monthsElapsed }),
            },
            { key: "value", label: ts("currentValue"), value: m(value) },
            {
              key: "gain",
              label: ts("gainLabel"),
              value: gainFigure,
              sub: explainLink(t("explainLink")),
              wide: longGain,
            },
            {
              key: "xirr",
              label: ts("xirr"),
              value:
                c.xirr !== null ? (
                  <span className={gainLossTextClass(c.xirr)}>{formatPercent(c.xirr, locale)}</span>
                ) : (
                  "—"
                ),
              sub:
                c.xirr === null
                  ? t("xirrNone")
                  : c.monthsElapsed < 12
                    ? ts("xirrYoungHint")
                    : t("xirrSub"),
            },
            ...(typeof c.totalReturnPct === "number"
              ? [
                  {
                    key: "total",
                    label: ts("totalReturn"),
                    value: (
                      <span className={gainLossTextClass(c.totalReturnPct)}>
                        {formatPercent(c.totalReturnPct, locale)}
                      </span>
                    ),
                    sub: ts("totalReturnHint"),
                  },
                ]
              : []),
          ] as Parameters<typeof ReportStrip>[0]["figures"]
        }
      />

      <SettingsColumns
        interleave
        main={
          <>
            <ReportLeadBox
              id="savings-lead"
              className="max-desk:order-1"
              title={ts("contributionsOverTime")}
              description={
                <>
                  {sinceLabel ? ts("contributionsSubtitle", { date: sinceLabel }) : null}
                  {on && <span>{t("thenWhatIf")}</span>}
                </>
              }
              aside={
                hasHistory ? (
                  <label
                    className={cn(
                      "inline-flex min-h-hit shrink-0 cursor-pointer items-center gap-2 rounded-pill px-3.5 text-body-sm font-medium shadow-[inset_0_0_0_1px_var(--line-strong)]",
                      "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
                    )}
                  >
                    <Switch
                      checked={on}
                      onCheckedChange={setOn}
                      data-testid="projection-switch"
                      aria-label={t("showProjection")}
                      // The pill draws the focus ring, so neither the button nor its track does.
                      className="focus-visible:outline-none [&_[data-slot=switch-track]]:outline-none!"
                    />
                    {t("showProjection")}
                  </label>
                ) : undefined
              }
            >
              <Legend on={on} />
              {hasHistory ? (
                <SavingsChart
                  dailySeries={c.dailySeries}
                  valueHistory={valueHistory}
                  projection={on ? projection : null}
                  currency={currency}
                />
              ) : (
                // No value history yet: the contributions-only chart and its note.
                <ContributionsChart
                  series={c.series}
                  dailySeries={c.dailySeries}
                  valueHistory={valueHistory}
                  currency={currency}
                />
              )}
              {carriedDays > 0 && (
                <p className="text-body-sm text-muted-foreground">
                  {ts("carriedNote", { count: carriedDays })}
                </p>
              )}
              <dl
                className={cn(
                  "grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-3 tab:grid-cols-3",
                  on && "desk:grid-cols-4",
                )}
              >
                <Fig label={ts("footerInvested")}>{m(netContributed)}</Fig>
                <Fig label={ts("footerGain")}>
                  <GainFigure
                    amount={formatSignedMoney(gainAmount, currency, locale)}
                    tone={toneOf(gainAmount)}
                    basis="contributed"
                    amountClassName="text-body font-medium"
                  />
                </Fig>
                <Fig label={ts("footerNowWorth")}>{m(value)}</Fig>
                {on && (
                  <Fig label={t("inYearsExpected", { count: years })} sub={t("whatIfNote")}>
                    <span data-testid="projection-expected">{whole(projection.end.expected)}</span>
                  </Fig>
                )}
              </dl>
            </ReportLeadBox>

            <ReportBreakdowns className="max-desk:order-3">
              <ContributedPerYear
                rows={perYear}
                total={Number(c.netContributed)}
                currency={currency}
                className={singleDepot ? "tab:col-span-2" : undefined}
              />
              {!singleDepot && depots.length > 0 && <ContributedByDepot depots={depots} />}
              <ReportBreakdown title={t("kindsTitle")} className="tab:col-span-2">
                <p className="text-body-sm text-muted-foreground">{t("kindsBody")}</p>
                {explainLink(t("explainLink"), "text-body-sm font-medium")}
              </ReportBreakdown>
            </ReportBreakdowns>
          </>
        }
        side={
          <>
            <ProjectionSettings
              className="max-desk:order-2"
              monthly={monthly}
              ratePct={ratePct}
              years={years}
              projection={projection}
              presentValue={Number(c.currentValue)}
              currency={currency}
              target={target}
              showing={on && hasHistory}
              canShow={hasHistory}
              onMonthly={setMonthly}
              onRate={setRatePct}
              onYears={setYears}
              onShow={showProjection}
            />
            {cash && (
              <CashOnHandCard
                rows={cash.rows.map((r) => ({ ...r, code: r.code ?? codes.get(r.depotId) }))}
                displayCurrency={cash.displayCurrency}
                fxMissingCurrencies={cash.fxMissingCurrencies}
                locale={locale}
                tone="side"
                className="max-desk:order-4"
              />
            )}
          </>
        }
      />

      <ReportLedger id="savings-plans" title={ts("sparplanTitle")}>
        <SavingsPlans groups={planGroups} single={singleDepot} />
      </ReportLedger>

      {gain && (
        <ReportDetailOverlay
          param="explain"
          title={() => t("explainTitle")}
          description={() => t("explainDesc")}
        >
          {(v) => (v === "1" ? <GainExplainerBody gain={gain} /> : null)}
        </ReportDetailOverlay>
      )}
    </>
  );
}

function Fig({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-0.5">
      <dt className="text-body-sm text-muted-foreground">{label}</dt>
      <dd className="tabular text-body font-medium">{children}</dd>
      {sub && <dd className="text-body-sm text-muted-foreground">{sub}</dd>}
    </div>
  );
}

/** The chart legend: value ink, contributed dashed, gain green, loss red; with the projection,
 *  the neutral range and the dashed expected line. */
function Legend({ on }: { on: boolean }) {
  const t = useTranslations("SavingsReport");
  const ts = useTranslations("Savings");
  const item = (swatch: React.ReactNode, label: string) => (
    <span className="flex items-center gap-1.5">
      {swatch}
      {label}
    </span>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-micro font-medium text-muted-foreground">
      {item(
        <span aria-hidden className="h-0 w-3.5 border-t-2 border-foreground" />,
        ts("chartValue"),
      )}
      {item(
        <span aria-hidden className="h-0 w-3.5 border-t-2 border-dashed border-muted-foreground" />,
        ts("chartContributions"),
      )}
      {item(<span aria-hidden className="size-2.5 rounded-xs bg-success/40" />, t("legendGain"))}
      {item(
        <span aria-hidden className="size-2.5 rounded-xs bg-destructive/40" />,
        t("legendLoss"),
      )}
      {on &&
        item(
          <span aria-hidden className="size-2.5 rounded-xs bg-foreground/15" />,
          t("legendRange"),
        )}
      {on &&
        item(
          <span aria-hidden className="h-0 w-3.5 border-t-2 border-dashed border-foreground/60" />,
          t("legendExpected"),
        )}
    </div>
  );
}
