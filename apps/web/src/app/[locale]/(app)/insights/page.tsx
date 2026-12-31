import { DataState } from "@/components/data-state";
import { retryAfterOf } from "@/lib/data-status";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Scale } from "lucide-react";
import { RebalancingCard } from "@/components/insights/rebalancing-card";
import { BestWorstCard, type BestWorstPeriod } from "@/components/insights/best-worst-card";
import { DrawdownCard } from "@/components/insights/drawdown-card";
import { StreaksCard } from "@/components/insights/streaks-card";
import { BenchmarkCard } from "@/components/insights/benchmark-card";
import { ConcentrationTrendCard } from "@/components/insights/concentration-trend-card";
import { CompositionCard } from "@/components/insights/composition-card";
import { ReturnHeroCard } from "@/components/insights/return-hero-card";
import { LazyYearlyReturnsCard as YearlyReturnsCard } from "@/components/charts/lazy";
import {
  loadNetWorth,
  loadNetWorthHistory,
  loadHoldings,
  loadPreferences,
  loadInsights,
  loadContributions,
  getSelectedPortfolioId,
} from "@/lib/server-api";
import { bestAndWorst, periodToMover } from "@/lib/movers";
import { BENTO_CONTAINER } from "@/lib/holdings-bento-layout";
import { INSIGHTS_GRID, insightsPlacement, type InsightsBoxKey } from "@/lib/insights-layout";
import { isIntradayPoint, type PerformancePoint } from "@portfolio/api-client";
import { PageHeader } from "@/components/page-header";
import { cn } from "@/lib/utils";

const TIMING = typeof process !== "undefined" && process.env?.TIMING_ENABLED === "true";

export default async function InsightsPage({ params }: { params: Promise<{ locale: string }> }) {
  // eslint-disable-next-line react-hooks/purity
  const t0 = TIMING ? performance.now() : 0;
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Insights");
  const tc = await getTranslations("AssetClass");
  const te = await getTranslations("Empty");

  const prefsPromise = loadPreferences();
  const historyPromise = loadNetWorthHistory("all");
  const selectedIdPromise = getSelectedPortfolioId();
  const insightsPromise = loadInsights("all");
  const contributionsPromise = loadContributions();

  const prefs = await prefsPromise;
  const costBasis = prefs?.costBasisMode;

  const [result, history, holdingsView, selectedId, insights, contributions] = await Promise.all([
    loadNetWorth(costBasis),
    historyPromise,
    // Same basis as loadNetWorth: the API applies the saved preference when costBasis is undefined.
    loadHoldings(costBasis),
    selectedIdPromise,
    insightsPromise,
    contributionsPromise,
  ]);

  if (TIMING) {
    // eslint-disable-next-line react-hooks/purity
    const durationMs = performance.now() - t0;
    console.log(
      JSON.stringify({
        level: "info",
        msg: `[timing] InsightsPage data fetch`,
        durationMs: Math.round(durationMs * 100) / 100,
      }),
    );
  }

  if (result.status !== "ok") {
    return (
      <div className="space-y-5">
        <PageHeader title={t("title")} titleHidden />
        <DataState
          status={result.status}
          retryAfter={retryAfterOf(result)}
          icon={Scale}
          empty={{ title: te("noPortfolioTitle"), description: te("noPortfolioBody") }}
        />
      </div>
    );
  }

  const summary = result.data;
  const allocation = summary.allocation;

  const daily = history.filter((p) => !isIntradayPoint(p)) as PerformancePoint[];
  const firstPoint = daily[0];
  const sinceYear = firstPoint ? Number(firstPoint.date.slice(0, 4)) : new Date().getUTCFullYear();
  // The time-weighted return since the first snapshot, as the history series reports it.
  const lastPct = [...daily].reverse().find((p) => p.pct !== undefined)?.pct;

  const filteredClasses = allocation?.byAssetClass.filter((s) => Number(s.value) > 0) ?? [];
  const assetClassSlices = filteredClasses.map((s) => ({
    key: s.key,
    label: s.key === "cash" ? tc("cash") : tc(s.key),
    actualPct: s.pct,
  }));
  const topClass =
    filteredClasses.length > 0 ? [...filteredClasses].sort((a, b) => b.pct - a.pct)[0] : null;

  const movers = bestAndWorst(
    holdingsView.status === "ok"
      ? holdingsView.holdings.filter((h) => Number(h.quantity) !== 0)
      : [],
  );

  const insightsData = insights.status === "ok" ? insights.data : null;
  const symbols = prefs?.benchmarkSymbols ?? [];
  const thisYear = insightsData?.yearlyReturns.find((r) => r.isCurrentYear);
  const benchmark = insightsData?.benchmark ?? null;
  const monthYear = (date: string) =>
    new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${date}T00:00:00Z`),
    );

  const periodOf = (
    p: NonNullable<typeof insightsData>["bestWorstMonthly"],
  ): Pick<BestWorstPeriod, "best" | "worst" | "staleMessage"> => ({
    best: p.best ? periodToMover(p.best) : null,
    worst: p.worst ? periodToMover(p.worst) : null,
    staleMessage: p.reason === "stale_prices" ? t("bestWorst.staleData") : undefined,
  });
  const periods: BestWorstPeriod[] = [
    {
      key: "day",
      label: t("bestWorst.timeframe"),
      best: movers?.best ?? null,
      worst: movers?.worst ?? null,
    },
    ...(insightsData
      ? [
          {
            key: "month",
            label: t("bestWorst.monthlyTitle"),
            tag: t("bestWorst.monthlyTimeframe"),
            ...periodOf(insightsData.bestWorstMonthly),
          },
          {
            key: "year",
            label: t("bestWorst.yearlyTitle"),
            tag: t("bestWorst.yearlyTimeframe"),
            ...periodOf(insightsData.bestWorstYearly),
          },
        ]
      : []),
  ];
  const hasBestWorst = periods.some((p) => (p.best && p.worst) || p.staleMessage);

  const shown = new Set<InsightsBoxKey>(["hero", "rebalancing"]);
  if (insightsData) {
    for (const k of ["risk", "streaks", "benchmark"] as const) shown.add(k);
    if (insightsData.yearlyReturns.length > 0) shown.add("yearly");
  }
  if (hasBestWorst) shown.add("bestWorst");
  if (allocation) {
    shown.add("concentration");
    shown.add("composition");
  }
  const place = insightsPlacement(shown);

  return (
    <div className="space-y-3">
      <PageHeader title={t("title")} titleHidden />

      <div className={BENTO_CONTAINER}>
        <div className={INSIGHTS_GRID}>
          <ReturnHeroCard
            xirr={summary.xirr}
            sinceYear={sinceYear}
            young={contributions.status === "ok" && contributions.data.monthsElapsed < 12}
            thisYearXirr={thisYear?.portfolioXirr != null ? Number(thisYear.portfolioXirr) : null}
            twrSincePct={lastPct !== undefined ? Number(lastPct) : null}
            benchmark={
              benchmark
                ? {
                    symbol: benchmark.symbol,
                    activeReturn: Number(benchmark.activeReturn),
                    since: benchmark.since ? monthYear(benchmark.since) : null,
                  }
                : null
            }
            className={place.hero}
          />

          {/* The chart is code-split; the wrapper holds the grid placement so the loading
            skeleton already sits where the box will. */}
          {insightsData && insightsData.yearlyReturns.length > 0 && (
            <div className={cn("flex", place.yearly)}>
              <YearlyReturnsCard
                rows={insightsData.yearlyReturns}
                symbols={symbols}
                currency={summary.displayCurrency}
                locale={locale}
                className="w-full"
              />
            </div>
          )}

          {hasBestWorst && <BestWorstCard periods={periods} className={place.bestWorst} />}

          {insightsData && (
            <>
              <DrawdownCard
                drawdown={insightsData.drawdown}
                volatility={insightsData.volatility}
                locale={locale}
                currency={summary.displayCurrency}
                className={place.risk}
              />
              <StreaksCard
                streaks={insightsData.streaks}
                locale={locale}
                className={place.streaks}
              />
              <BenchmarkCard
                benchmark={benchmark}
                symbols={symbols}
                locale={locale}
                className={place.benchmark}
              />
            </>
          )}

          <RebalancingCard
            portfolioId={selectedId ?? undefined}
            slices={assetClassSlices}
            drift={summary.drift?.asset_class}
            className={place.rebalancing}
          />

          {allocation && (
            <>
              <ConcentrationTrendCard
                allocation={allocation}
                topClass={
                  topClass
                    ? {
                        label: topClass.key === "cash" ? tc("cash") : tc(topClass.key),
                        pct: topClass.pct,
                      }
                    : null
                }
                trend={insightsData?.concentrationTrend ?? []}
                locale={locale}
                className={place.concentration}
              />
              <CompositionCard
                allocation={allocation}
                currency={summary.displayCurrency}
                holdings={holdingsView.status === "ok" ? holdingsView.holdings : undefined}
                portfolioId={selectedId ?? undefined}
                className={place.composition}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
