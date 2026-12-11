"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink } from "lucide-react";
import type { InstrumentFundamentals } from "@portfolio/api-client";
import { BentoBox, shareOpacity } from "@/components/holdings/bento-box";
import { KvRow } from "@/components/instrument/kv-row";
import { Skeleton } from "@/components/ui/skeleton";
import { buttonVariants } from "@/components/ui/button";
import { useApiClient } from "@/lib/api";
import { cn, formatMoney, formatMoneyCompact, formatPercent, formatRatio } from "@/lib/utils";
import { RevenueEarningsChartLegend } from "@/components/charts/revenue-earnings-legend";
import { EpsActualEstimateChartLegend } from "@/components/charts/eps-actual-estimate-legend";
import type { RevenueEarningsYear } from "@/components/charts/revenue-earnings-chart";
import type { EpsQuarter } from "@/components/charts/eps-actual-estimate-chart";
import {
  LazyEpsActualEstimateChart as EpsActualEstimateChart,
  LazyRevenueEarningsChart as RevenueEarningsChart,
} from "@/components/charts/lazy";

type LoadState = "loading" | "ok" | "empty" | "error";

/** A group's heading inside the box: the label style one step quieter than the box heading. */
function GroupHeading({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3">
      <h3 className="truncate text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
        {children}
      </h3>
      {aside && <span className="shrink-0 text-body-sm text-muted-foreground">{aside}</span>}
    </div>
  );
}

/** The analyst counts, strongest buy first: the order of the bar's ink steps and its legend. */
const ANALYST_KEYS = ["strongBuy", "buy", "hold", "sell", "strongSell"] as const;

/**
 * The instrument page's "Fundamentals" box, in three groups (the agreed sketch): valuation
 * (market cap, PE, EPS, dividend yield, beta, expense ratio) with the analyst recommendations
 * (consensus, an ink-only bar and every count); price and dates (52-week range, 1Y target, next
 * earnings, ex-dividend) with the intraday snapshot, labelled "as of" the cache's refresh time;
 * and the revenue-vs-earnings and EPS charts. An external link sits in the heading row.
 * Client-fetched on mount (not server-preloaded) so a slow/unreachable provider doesn't block
 * the rest of the page.
 *
 * Coverage-driven: Yahoo's fundamentals coverage varies by asset class (equities get the
 * full set; ETFs get a reduced set — no PE/EPS/analyst data) and can be entirely absent
 * for an unresolved symbol. Only present fields render; the card renders nothing at all
 * when the fetch comes back empty or fails, rather than rows full of placeholder dashes.
 */
export function InstrumentFundamentalsCard({
  instrumentId,
  className,
}: {
  instrumentId: string;
  className?: string;
}) {
  const t = useTranslations("Instrument");
  const locale = useLocale();
  const api = useApiClient();
  const [data, setData] = useState<InstrumentFundamentals | null>(null);
  const [state, setState] = useState<LoadState>("loading");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await api.getInstrumentFundamentals(instrumentId);
        if (!active) return;
        setData(result);
        setState(result ? "ok" : "empty");
      } catch {
        if (active) setState("error");
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [api, instrumentId]);

  if (state === "empty" || state === "error") return null;

  if (state === "loading") {
    return (
      <BentoBox title={t("fundamentalsTitle")} className={className}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] gap-x-10 gap-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      </BentoBox>
    );
  }

  if (!data) return null; // exhaustiveness guard; state === "ok" implies data is set

  const money = (v: string | null | undefined) =>
    v != null ? formatMoney(Number(v), data.currency, locale) : null;
  const moneyCompact = (v: string | null | undefined) =>
    v != null ? formatMoneyCompact(Number(v), data.currency, locale) : null;
  const ratio = (v: number | null | undefined) => (v != null ? formatRatio(v, locale) : null);
  const pct = (v: number | null | undefined) => (v != null ? formatPercent(v, locale) : null);

  // Coverage-driven groups — only fields the provider actually returned.
  type Row = { label: string; value: string };
  const valuation: Row[] = [];
  const push = (rows: Row[], label: string, value: string | null) => {
    if (value != null) rows.push({ label, value });
  };
  push(valuation, t("marketCapLabel"), moneyCompact(data.marketCap));
  push(valuation, t("trailingPeLabel"), ratio(data.trailingPE));
  push(valuation, t("forwardPeLabel"), ratio(data.forwardPE));
  push(valuation, t("epsLabel"), money(data.trailingEps));
  push(valuation, t("dividendYieldLabel"), pct(data.dividendYield));
  push(valuation, t("betaLabel"), ratio(data.beta));
  push(valuation, t("expenseRatioLabel"), pct(data.expenseRatio));

  // Calendar days from the API render as that day in every timezone (no UTC shift).
  const day = (iso: string) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  const dates: Row[] = [];
  if (data.fiftyTwoWeekLow != null && data.fiftyTwoWeekHigh != null) {
    dates.push({
      label: t("fiftyTwoWeekRangeLabel"),
      value: `${money(data.fiftyTwoWeekLow)} – ${money(data.fiftyTwoWeekHigh)}`,
    });
  }
  push(dates, t("targetPriceLabel"), money(data.targetMeanPrice));
  push(dates, t("nextEarningsLabel"), data.earningsDate ? day(data.earningsDate) : null);
  push(
    dates,
    t("exDividendLabel"),
    data.exDividendDate
      ? day(data.exDividendDate) +
          (data.dividendRate != null ? ` · ${money(data.dividendRate)}` : "")
      : null,
  );

  // Intraday snapshot — separate grid, labeled with the cache's refresh date since these
  // can be up to a day stale under the self-heal cache.
  const intraday: Row[] = [];
  push(intraday, t("previousCloseLabel"), money(data.previousClose));
  if (data.dayLow != null && data.dayHigh != null) {
    intraday.push({
      label: t("dayRangeLabel"),
      value: `${money(data.dayLow)} – ${money(data.dayHigh)}`,
    });
  }
  push(intraday, t("volumeLabel"), data.volume != null ? data.volume.toLocaleString(locale) : null);
  push(
    intraday,
    t("averageVolumeLabel"),
    data.averageVolume != null ? data.averageVolume.toLocaleString(locale) : null,
  );

  const financials: RevenueEarningsYear[] =
    data.financials?.map((f) => ({
      year: f.year,
      revenue: Number(f.revenue),
      earnings: Number(f.earnings),
    })) ?? [];

  // EPS actual vs. estimate (#603). `data.epsHistory` is null when Yahoo returned no
  // earningsChart block at all; when present, `quarters` may be empty if every entry
  // had both actual/estimate missing — in that case we still render the overlay if a
  // current-quarter consensus is available.
  const epsQuarters: EpsQuarter[] = data.epsHistory?.quarters ?? [];
  const currentEstimate: number | null = data.epsHistory?.currentQuarterEstimate ?? null;
  const hasEpsData = epsQuarters.length > 0 || currentEstimate != null;

  const analystTotal = data.analystTrend
    ? data.analystTrend.strongBuy +
      data.analystTrend.buy +
      data.analystTrend.hold +
      data.analystTrend.sell +
      data.analystTrend.strongSell
    : 0;

  if (
    valuation.length === 0 &&
    dates.length === 0 &&
    intraday.length === 0 &&
    financials.length === 0 &&
    !data.analystTrend &&
    !hasEpsData
  ) {
    return null; // every field came back empty — nothing worth showing
  }

  const kvList = (rows: Row[]) => (
    <dl className="grid">
      {rows.map((r) => (
        <KvRow key={r.label} label={r.label}>
          {r.value}
        </KvRow>
      ))}
    </dl>
  );
  const analystTrend = data.analystTrend;
  const analystLabel: Record<(typeof ANALYST_KEYS)[number], string> = {
    strongBuy: t("recommendation.strong_buy"),
    buy: t("recommendation.buy"),
    hold: t("recommendation.hold"),
    sell: t("recommendation.sell"),
    strongSell: t("recommendation.strong_sell"),
  };
  const showAnalysts = analystTrend != null && analystTotal > 0;
  const consensus = data.recommendationKey
    ? t.has(`recommendation.${data.recommendationKey}`)
      ? t(`recommendation.${data.recommendationKey}`)
      : t("recommendationOther")
    : null;

  // Three groups side by side when the box is wide (the agreed sketch), stacked on a phone:
  // valuation and the analysts, price and dates with the intraday snapshot, then the charts.
  return (
    <BentoBox
      title={t("fundamentalsTitle")}
      className={className}
      aside={
        data.externalUrl ? (
          <a
            href={data.externalUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={t("viewOnYahoo")}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "-my-2.5 shrink-0")}
          >
            {t("viewOnYahoo")}
            <ExternalLink aria-hidden />
          </a>
        ) : undefined
      }
    >
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] gap-x-10 gap-y-6">
        {(valuation.length > 0 || showAnalysts) && (
          <div className="grid min-w-0 content-start gap-6">
            {valuation.length > 0 && (
              <section className="grid gap-1">
                <GroupHeading>{t("valuationHeading")}</GroupHeading>
                {kvList(valuation)}
              </section>
            )}
            {showAnalysts && (
              <section className="grid gap-2">
                <GroupHeading
                  aside={
                    data.numberOfAnalystOpinions != null
                      ? t("analystCount", { count: data.numberOfAnalystOpinions })
                      : undefined
                  }
                >
                  {t("analystRecommendationsLabel")}
                </GroupHeading>
                {consensus && (
                  <div className="grid">
                    <p className="text-display font-light">{consensus}</p>
                    <p className="text-body-sm text-muted-foreground">
                      {data.targetMeanPrice != null
                        ? t("consensusWithTarget", { target: money(data.targetMeanPrice) ?? "—" })
                        : t("consensus")}
                    </p>
                  </div>
                )}
                {/* Ink at falling opacity, strongest buy first: no colour (DESIGN.md "The Two
                    Jobs Rule"); the legend below prints every count. */}
                <span
                  aria-hidden
                  data-testid="analyst-bar"
                  className="flex h-3 gap-0.5 overflow-hidden rounded-strip"
                >
                  {ANALYST_KEYS.map((k, i) =>
                    analystTrend[k] > 0 ? (
                      <i
                        key={k}
                        className="block bg-foreground"
                        style={{
                          flexGrow: analystTrend[k],
                          flexBasis: 0,
                          opacity: shareOpacity(i),
                        }}
                      />
                    ) : null,
                  )}
                </span>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
                  {ANALYST_KEYS.map((k, i) => (
                    <li key={k} className="flex items-center gap-1.5">
                      <i
                        aria-hidden
                        className="inline-block size-2.5 rounded-cell bg-foreground"
                        style={{ opacity: shareOpacity(i) }}
                      />
                      <span className="tabular font-semibold text-foreground">
                        {analystTrend[k]}
                      </span>
                      {analystLabel[k]}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        {(dates.length > 0 || intraday.length > 0) && (
          <section className="grid min-w-0 content-start gap-1">
            <GroupHeading>{t("priceAndDatesHeading")}</GroupHeading>
            {dates.length > 0 && kvList(dates)}
            {intraday.length > 0 && (
              <>
                <p className="border-t border-line pt-2 text-body-sm text-muted-foreground">
                  {t("asOfLabel", {
                    date: new Date(data.asOf).toLocaleDateString(locale, {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    }),
                  })}
                </p>
                {kvList(intraday)}
              </>
            )}
          </section>
        )}

        {(financials.length > 0 || hasEpsData) && (
          <div className="grid min-w-0 content-start gap-6">
            {financials.length > 0 && (
              <section className="grid gap-2">
                <GroupHeading aside={data.financialCurrency ?? data.currency}>
                  {t("revenueVsEarningsLabel")}
                </GroupHeading>
                <RevenueEarningsChart
                  data={financials}
                  currency={data.financialCurrency ?? data.currency}
                />
                <RevenueEarningsChartLegend />
              </section>
            )}
            {hasEpsData && (
              <section className="grid gap-2">
                <GroupHeading aside={data.currency}>{t("epsActualVsEstimateLabel")}</GroupHeading>
                <EpsActualEstimateChart
                  data={epsQuarters}
                  currentQuarterEstimate={currentEstimate}
                />
                <EpsActualEstimateChartLegend />
              </section>
            )}
          </div>
        )}
      </div>
    </BentoBox>
  );
}
