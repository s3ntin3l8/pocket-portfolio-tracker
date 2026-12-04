import { getLocale, getTranslations } from "next-intl/server";
import { BentoBox, ShareBar, ShareSwatch } from "@/components/holdings/bento-box";
import { KvRows } from "@/components/insights/kv-rows";
import {
  LazyAllocationDonut as AllocationDonut,
  LazyIncomeBarChart as IncomeBarChart,
} from "@/components/charts/lazy";
import { IncomeBarChartLegend } from "@/components/charts/income-bar-legend";
import { IncomeHeatmap } from "@/components/charts/income-heatmap";
import { YieldsTable } from "@/components/income/yields-table";
import { TABLE_LABEL, TABLE_SUBLABEL, TABLE_VALUE_STRONG } from "@/components/ui/table";
import { IncomeTimeline } from "@/components/income/income-timeline";
import { CashInterestLine } from "@/components/income/cash-interest-line";
import { IncomeCalendar } from "@/components/income/income-calendar";
import { IncomeCalendarEmpty } from "@/components/income/income-calendar-empty";
import type { IncomeEventRow } from "@/components/income/income-events-table";
import { incomeStatsOnce } from "@/components/income/income-data";
import { formatMoney, formatPercent, formatPercentPoints, cn } from "@/lib/utils";

/*
 * One async server component per Income section. The page resolves `incomeStatsOnce()`
 * itself first (its error / empty states replace the whole page), then streams each section
 * behind its own <Suspense>; every section re-reads the same request-cached payload. A
 * section with nothing to show renders null.
 */

type SectionProps = { locale: string };

/**
 * The active locale for a section that isn't handed one. `getLocale()` resolves inside a
 * request; where there is no request context at all, fall back to the default locale
 * instead of letting the browser's locale decide (a mixed-convention number).
 */
async function activeLocale(): Promise<string> {
  try {
    return await getLocale();
  } catch {
    return "en";
  }
}

async function load() {
  const result = await incomeStatsOnce();
  return result.status === "ok" ? result.data : null;
}

export async function IncomeYearChartSection() {
  const [t, s] = await Promise.all([getTranslations("Income"), load()]);
  if (!s || s.byYear.length === 0) return null;
  const currency = s.displayCurrency;
  const currentYear = String(new Date().getUTCFullYear());

  // Yearly bars: current year includes projected rest-of-year as a stacked segment.
  const yearBars = [
    ...s.byYear.map((y) => ({
      label: y.year,
      value: Number(y.total),
      ...(y.year === currentYear ? { projected: Number(s.forecastRestOfYear) } : {}),
    })),
    { label: t("nextYear"), value: Number(s.forecastNextYear), forecast: true },
  ];

  return (
    <BentoBox title={t("perYearTitle")}>
      <IncomeBarChartLegend />
      <IncomeBarChart data={yearBars} currency={currency} />
    </BentoBox>
  );
}

/** Seasonality heatmap — full width for better readability. */
export async function IncomeSeasonalitySection() {
  const [t, s] = await Promise.all([getTranslations("Income"), load()]);
  if (!s || s.monthly.length === 0) return null;
  return (
    <BentoBox title={t("seasonalityTitle")}>
      <IncomeHeatmap monthly={s.monthly} currency={s.displayCurrency} />
    </BentoBox>
  );
}

/** Summary cards in a two-column grid. */
export async function IncomeSummarySection({ locale }: SectionProps) {
  const [t, s] = await Promise.all([getTranslations("Income"), load()]);
  if (!s) return null;
  if (!(s.byInstrument.length > 0 || s.yields.length > 0 || s.byCurrency.length > 1)) return null;
  const m = (n: number) => formatMoney(n, s.displayCurrency, locale);

  return (
    <div className="@container grid gap-3 @2xl:grid-cols-2 @2xl:items-start">
      {s.byInstrument.length > 0 && (
        <BentoBox title={t("topContributorsTitle")}>
          <div className="space-y-3">
            {s.byInstrument.slice(0, 8).map((c) => (
              <div key={c.instrumentId ?? c.symbol ?? "—"} className="space-y-1">
                <div className="flex items-baseline justify-between gap-3">
                  <div className="min-w-0 flex-1 truncate">
                    <span className={TABLE_LABEL}>{c.symbol ?? "—"}</span>
                    {(c.displayName ?? c.name) && (
                      <span className={cn("ml-2", TABLE_SUBLABEL)}>{c.displayName ?? c.name}</span>
                    )}
                  </div>
                  <span className={cn("shrink-0", TABLE_VALUE_STRONG)}>
                    {m(Number(c.total))}{" "}
                    <span className="text-muted-foreground">({formatPercent(c.pct, locale)})</span>
                  </span>
                </div>
                <div aria-hidden className="h-1.5 w-full overflow-hidden rounded-pill bg-muted">
                  <div
                    className="h-full rounded-pill bg-foreground"
                    style={{ width: `${Math.max(2, c.pct * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </BentoBox>
      )}
      {s.yields.length > 0 && (
        <BentoBox title={t("yieldTitle")} className="overflow-hidden">
          <YieldsTable rows={s.yields} />
        </BentoBox>
      )}
    </div>
  );
}

/**
 * Payments calendar (forward-looking, getquin-style) — sits above the timeline so the
 * user's primary question ("what's paying me next?") has the most prominent slot. Renders
 * its own empty state when `upcoming` is empty.
 */
export async function IncomeCalendarSection() {
  const s = await load();
  if (!s) return null;
  return s.upcoming.length > 0 ? <IncomeCalendar upcoming={s.upcoming} /> : <IncomeCalendarEmpty />;
}

/**
 * Payments timeline — one card, year sub-headers newest-first, with its own year/status
 * filter chips + search (reference).
 */
export async function IncomeTimelineSection({ locale }: SectionProps) {
  const s = await load();
  if (!s) return null;

  // Merge historical events + upcoming payments into one flat row array — the
  // year-grouping, next-year-forecast split, and per-year subtitle/subtotal logic now
  // live in <IncomeTimeline>, which re-runs them AFTER its own filters (year/status/
  // search) so a filtered view still groups and sorts correctly.
  const timelineRows: IncomeEventRow[] = [
    ...s.events,
    ...s.upcoming.map((u) => ({
      ...u,
      type: u.kind,
      growthApplied: u.growthApplied,
      assumesContributions: u.assumesContributions,
      perShare: u.perShare,
      quantity: u.quantity,
    })),
  ];
  if (timelineRows.length === 0) return null;

  // Years with data that aren't in the initial 3-year events window → collapsed
  // year headers that load on demand.
  const eventYears = new Set(s.events.map((e) => e.date.slice(0, 4)));
  const olderYears = s.byYear
    .map((y) => String(y.year))
    .filter((y) => !eventYears.has(y))
    .sort((a, b) => Number(b) - Number(a));

  return <IncomeTimeline rows={timelineRows} locale={locale} olderYears={olderYears} />;
}

/**
 * The rail's headline box (DESIGN.md: one box, not a column of identical stat cards): this
 * year's full-year estimate as the box's large figure with its change against last year under
 * it, then the trailing, forecast, lifetime and payment figures as rows.
 */
export async function IncomeStatsSection({ locale }: SectionProps) {
  const [t, s] = await Promise.all([getTranslations("Income"), load()]);
  if (!s) return null;
  const m = (n: number) => formatMoney(n, s.displayCurrency, locale);

  const lastYearLabel = String(new Date().getUTCFullYear() - 1);
  const thisFullYear = Number(s.forecastFullYear);
  const lastYearTotal = Number(s.lastYear);
  const deltaAbs = thisFullYear - lastYearTotal;
  const deltaPct = lastYearTotal > 0 ? deltaAbs / lastYearTotal : null;

  return (
    // The value is the full-year estimate (received so far + rest-of-year forecast), not
    // actuals, so the heading says so.
    <BentoBox title={t("thisYearEstimate")}>
      <div className="grid gap-1">
        <p className="tabular text-hero font-light">{m(thisFullYear)}</p>
        {deltaPct !== null && (
          // A change in income, not a gain or loss: neutral (DESIGN.md "The Two Jobs Rule").
          <p className="tabular text-body-sm text-muted-foreground">
            {formatPercent(deltaPct, locale)} {t("vsLastYear", { year: lastYearLabel })}
          </p>
        )}
      </div>
      <KvRows
        rows={[
          { key: "ttm", label: t("ttm"), value: m(Number(s.ttm)) },
          { key: "next", label: t("forecastNext12"), value: m(Number(s.forecastNextYear)) },
          {
            key: "lifetime",
            // The basis goes under the label: as a sub line under the value it would widen
            // the value column and squeeze the label.
            label: (
              <>
                {t("lifetime")}
                <span className="block">{t("lifetimeBasis")}</span>
              </>
            ),
            value: m(Number(s.lifetimeTotal)),
          },
          {
            key: "payments",
            label: t("payments"),
            value: String(s.paymentCount),
            sub: t("avgPerPayment", { avg: m(Number(s.averagePerPayment)) }),
          },
        ]}
      />
    </BentoBox>
  );
}

export async function IncomeCashInterestSection({ locale }: SectionProps) {
  const [t, s] = await Promise.all([getTranslations("Income"), load()]);
  // Guarded like the page's `hasIncome` gate (income/page.tsx): response validation is off
  // in production, so an API without `interest` must hide this line, not throw.
  const interest = s?.interest;
  if (!s || !interest || !(Number(interest.lifetime) > 0)) return null;
  const m = (n: number) => formatMoney(n, s.displayCurrency, locale);
  return (
    <CashInterestLine
      label={t("cashInterest")}
      ytdLabel={t("thisYear")}
      ttmLabel={t("ttm")}
      lifetimeLabel={t("lifetime")}
      ytd={m(Number(interest.ytd))}
      ttm={m(Number(interest.ttm))}
      lifetime={m(Number(interest.lifetime))}
    />
  );
}

export async function IncomeAllocationSection() {
  const [t, tc, s] = await Promise.all([
    getTranslations("Income"),
    getTranslations("AssetClass"),
    load(),
  ]);
  if (!s) return null;
  const classSlices = s.byAssetClass.map((c) => ({
    key: c.assetClass,
    label: tc(c.assetClass),
    value: Number(c.total),
  }));
  if (classSlices.length === 0) return null;
  return (
    <BentoBox title={t("byClassTitle")} className="@container">
      <AllocationDonut
        data={classSlices}
        currency={s.displayCurrency}
        total={Number(s.lifetimeTotal)}
      />
    </BentoBox>
  );
}

export async function IncomeCurrencySection() {
  const [t, s, locale] = await Promise.all([getTranslations("Income"), load(), activeLocale()]);
  if (!s || s.byCurrency.length <= 1) return null;
  return (
    <BentoBox title={t("currencyTitle")} className="@container">
      <ShareBar
        segments={s.byCurrency.map((c) => ({
          key: c.currency,
          value: Number(c.totalNormalized),
        }))}
      />
      <div className="grid grid-cols-1 gap-x-5 gap-y-2.5 @sm:grid-cols-2 @sm:gap-x-7 @lg:grid-cols-3">
        {s.byCurrency.map((c, i) => (
          <div key={c.currency} className="flex items-center gap-2">
            <ShareSwatch index={i} />
            <span className="min-w-0 flex-1 truncate text-body-sm font-medium">{c.currency}</span>
            <span className="tabular shrink-0 text-body-sm text-muted-foreground">
              {Number(s.lifetimeTotal) > 0
                ? formatPercentPoints(
                    (Number(c.totalNormalized) / Number(s.lifetimeTotal)) * 100,
                    locale,
                    1,
                  )
                : "—"}
            </span>
          </div>
        ))}
      </div>
    </BentoBox>
  );
}
