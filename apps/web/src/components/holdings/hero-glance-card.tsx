"use client";

import { flatToneClass, trendGlyphOf } from "@/lib/tone";
import { useState, useCallback, useRef, startTransition, ViewTransition } from "react";
import { useTranslations, useLocale } from "next-intl";
import type { HistoryPoint } from "@portfolio/api-client";
import {
  NetWorthHistoryChart,
  type HeroSeriesSnapshot,
} from "@/components/charts/net-worth-history-chart";
import type { ChartRange } from "@/components/charts/range-toggle";
import { benchmarkLabel } from "@/lib/benchmark-labels";
import { cn, formatMoney, formatNetWorth, formatPercent } from "@/lib/utils";
import { ScopeLink } from "@/components/scope-link";
import { Card } from "@/components/ui/card";

/** Prefix a figure with its direction glyph; a flat figure gets no glyph and no stray space. */
const withGlyph = (n: number, text: string) => [trendGlyphOf(n), text].filter(Boolean).join(" ");

/**
 * The Holdings "glance" hero: neutral card with the current total portfolio
 * value (static — always today's figure), two period pills (portfolio TWR % and the
 * user's chosen benchmark's period %), a tiny legend, and the chart itself in its
 * "hero" variant. The pill values are derived from {@link NetWorthHistoryChart}'s
 * emitted TWR-normalized series (via `onSeriesChange`) — the chart strips out
 * baseline cash flows so a deposit doesn't manufacture phantom gains in the period
 * comparison.
 */
export function HeroGlanceCard({
  netWorth,
  currency,
  initialHistory,
  initialRange,
  selectedId = null,
  holderId,
  benchmarkSymbol = "^GSPC",
  atCostCount = 0,
  fxMissingCount = 0,
  atCostHref = "/holdings?filter=at-cost",
  hasIntraday = true,
  showTotal = true,
}: {
  netWorth: string;
  currency: string;
  initialHistory: HistoryPoint[];
  initialRange: ChartRange;
  selectedId?: string | null;
  /** Holder scope the server rendered `initialHistory` with — passed to the chart so range
   *  changes refetch the same scope. */
  holderId?: string;
  /** The user's configured benchmark symbol (from `userPreferences.benchmarkSymbol`).
   *  Defaults to `^GSPC` if unset, matching the server-side default. The holdings
   *  page already calls `loadPreferences()` and threads the symbol down so the
   *  pill + legend labels track the line the chart is actually drawing. */
  benchmarkSymbol?: string | null;
  /**
   * Holdings with no market price that are valued at cost basis instead (issue #744), and
   * holdings left out of the totals for lack of an FX rate (audit B2). Surfaced as a count
   * under the headline figure that links to the Holdings list filtered to exactly those
   * rows (audit G3) — the same rows are individually tagged in the positions list.
   */
  atCostCount?: number;
  fxMissingCount?: number;
  /** Where the count links to — the Holdings list filtered to at-cost / no-FX rows. */
  atCostHref?: string;
  /** `false` on a fresh install hides the 1D/7D chips until intraday snapshots exist (G8); `"unavailable"` (check failed) keeps them. */
  hasIntraday?: boolean | "unavailable";
  /**
   * `false` on the Holdings bento: the Total box already prints the scope's one hero figure and
   * the Needs attention box the at-cost count, so this card is just the history chart under a
   * plain heading.
   */
  showTotal?: boolean;
}) {
  const t = useTranslations("Holdings.hero");
  const tHoldings = useTranslations("Holdings");
  const tr = useTranslations("Chart.range");
  const tb = useTranslations("Insights.benchmark");
  const locale = useLocale();
  const [snapshot, setSnapshot] = useState<HeroSeriesSnapshot>({
    points: [],
    benchmarkPct: null,
    hasBenchmark: false,
    isIntraday: false,
  });
  const [range, setRange] = useState<ChartRange>(initialRange);

  // The first emission (mount) fills the pills in place; every later one is a range/data change
  // and goes through `startTransition` so the keyed <ViewTransition> below can tick the pills.
  // This is client state only: no route transition, URL stays a shallow replaceState.
  const hasEmitted = useRef(false);
  const onSeriesChange = useCallback((s: HeroSeriesSnapshot, r: ChartRange) => {
    const apply = () => {
      setSnapshot(s);
      setRange(r);
    };
    if (hasEmitted.current) startTransition(apply);
    else apply();
    hasEmitted.current = true;
  }, []);

  const first = snapshot.points[0];
  const last = snapshot.points[snapshot.points.length - 1];
  const hasDelta = first !== undefined && last !== undefined && snapshot.points.length > 1;
  // Intraday (1D/7D) points carry absolute currency values, not TWR %. The
  // pill 1 is rendered as a TWR % for day-grained ranges and a currency delta
  // for intraday — feeding the raw currency delta into `formatPercent` would
  // produce a nonsense figure (e.g. 10,000% for a €100 move on a €1M base).
  // Day-grained points already carry TWR % (chain-index, ×100), so the period
  // delta is the literal `close` difference between first and last (e.g. 5.4
  // means +5.4 pp of TWR) — divide by 100 for `formatPercent`.
  const closeDelta = hasDelta ? Number(last.close) - Number(first.close) : null;
  const benchmarkPct = snapshot.benchmarkPct !== null ? Number(snapshot.benchmarkPct) : null;
  const periodWord = range === "all" ? t("periodAllTime") : t("periodPast", { range: tr(range) });

  const atCostLabel = [
    atCostCount > 0 ? tHoldings("heroAtCostBanner", { count: atCostCount }) : null,
    fxMissingCount > 0 ? tHoldings("heroNoFxBanner", { count: fxMissingCount }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Card className="px-6 pb-4 pt-5">
      {!showTotal && (
        <h2 className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
          {t("historyLabel")}
        </h2>
      )}
      {showTotal && (
        <>
          <p className="text-body-sm font-medium text-muted-foreground">{t("label")}</p>
          {/* Keyed by the formatted value: a scope switch (a router transition) swaps the key,
          so the old figure fades out and the new one ticks in. Progressive enhancement: a
          no-op without View Transitions support or under prefers-reduced-motion. */}
          <ViewTransition
            key={formatNetWorth(netWorth, currency, locale)}
            enter="vt-tick"
            exit="vt-tick-out"
            default="none"
          >
            <p className="tabular mt-1 text-hero font-light leading-tight text-foreground">
              {formatNetWorth(netWorth, currency, locale)}
            </p>
          </ViewTransition>
          {(atCostCount > 0 || fxMissingCount > 0) && (
            <p className="mt-0.5 text-micro font-medium text-muted-foreground">
              <ScopeLink
                href={atCostHref}
                aria-label={atCostLabel}
                className="underline underline-offset-2 hover:text-foreground"
              >
                {atCostLabel}
              </ScopeLink>
            </p>
          )}
        </>
      )}
      {hasDelta && closeDelta !== null && (
        // Keyed by range + values: a range change swaps the key so the old pills fade out and
        // the new ones tick in (same pattern as the headline). The headline is not keyed on
        // range, so it stays put.
        <ViewTransition
          // "none" is a sentinel: the first non-null benchmark value changes the key, so it ticks in.
          key={`${range}|${snapshot.isIntraday}|${closeDelta.toFixed(4)}|${benchmarkPct?.toFixed(4) ?? "none"}`}
          enter="vt-tick"
          exit="vt-tick-out"
          default="none"
        >
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {snapshot.isIntraday ? (
              <span
                className={cn(
                  "tabular rounded-full bg-muted px-2.5 py-1 text-body-sm font-semibold",
                  flatToneClass(closeDelta),
                )}
              >
                {withGlyph(closeDelta, formatMoney(Math.abs(closeDelta), currency, locale))}{" "}
                {periodWord}
              </span>
            ) : (
              <span
                className={cn(
                  "tabular rounded-full bg-muted px-2.5 py-1 text-body-sm font-semibold",
                  flatToneClass(closeDelta),
                )}
              >
                {withGlyph(closeDelta, formatPercent(closeDelta / 100, locale))} {periodWord}
              </span>
            )}
            <span className="tabular rounded-full bg-muted px-2.5 py-1 text-body-sm font-semibold text-muted-foreground">
              {tb("vs", { symbol: benchmarkLabel(benchmarkSymbol ?? "^GSPC") })}{" "}
              {benchmarkPct !== null
                ? formatPercent(benchmarkPct / 100, locale)
                : t("benchmarkPillUnavailable")}
            </span>
          </div>
        </ViewTransition>
      )}

      <div className="mt-3.5">
        <NetWorthHistoryChart
          initial={initialHistory}
          currency={currency}
          selectedId={selectedId}
          holderId={holderId}
          variant="hero"
          hasIntraday={hasIntraday}
          initialRange={initialRange}
          onSeriesChange={onSeriesChange}
        />
      </div>

      {hasDelta && (
        <div className="mt-2 flex flex-wrap gap-3 text-micro font-medium text-muted-foreground">
          <span>
            <span
              className="mr-1 inline-block h-[2px] w-3 align-middle"
              style={{ background: "var(--primary)" }}
            />
            {t("legendPortfolio")}
          </span>
          {snapshot.hasBenchmark && (
            <span>
              <span
                className="mr-1 inline-block h-[2px] w-3 align-middle"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(90deg, var(--muted-foreground) 0 5px, transparent 5px 8px)",
                }}
              />
              {t("legendBenchmark", { symbol: benchmarkLabel(benchmarkSymbol ?? "^GSPC") })}
            </span>
          )}
        </div>
      )}
    </Card>
  );
}
