"use client";

import { useId, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import type { Candle } from "@portfolio/api-client";
import { LazyPriceChart as PriceChart } from "@/components/charts/lazy";
import { InstrumentRangeToggle } from "@/components/charts/instrument-range-toggle";
import { BoxHeading } from "@/components/holdings/bento-box";
import { useApiClient } from "@/lib/api";
import { useMediaQuery } from "@/lib/use-media-query";
import { toApiRange, type InstrumentPriceRange } from "@/lib/instrument-price-range";
import { priceRangeStats, type LastPriceInfo } from "@/lib/instrument-price";
import { toneClass, toneOf } from "@/lib/tone";
import { cn, formatMoney, formatSignedMoney, formatPercent } from "@/lib/utils";

/**
 * The instrument page's "Price history" box (the agreed sketch): the heading with "Last price"
 * and today's move under it, the 1M/6M/1Y/All switch beside it, the chart, and the shown range's
 * low, high and price change under the chart. The today line is derived once from the initial
 * candle window (a "today" fact, not tied to whichever range is zoomed in); the range line
 * follows the range. The server page loads the initial (1Y) window; switching refetches from
 * `/instruments/:id/history`. The line is ink and its area a faint ink wash: colour is only
 * the signed figures (DESIGN.md "The Two Jobs Rule").
 */
export function InstrumentPriceCard({
  instrumentId,
  initialHistory,
  initialRange = "1y",
  currency,
  lastPrice,
  className,
}: {
  instrumentId: string;
  initialHistory: Candle[];
  initialRange?: InstrumentPriceRange;
  currency: string;
  /** Precomputed "today" headline (last close ± prior close) — frozen at the initial 1Y
   *  load, not recomputed as the user browses other ranges. Null when there's no history. */
  lastPrice: LastPriceInfo | null;
  className?: string;
}) {
  const t = useTranslations("Instrument");
  const tr = useTranslations("Instrument.priceRange");
  const locale = useLocale();
  const api = useApiClient();
  const headingId = useId();
  const isDesktop = useMediaQuery("(min-width: 760px)");
  const [range, setRange] = useState<InstrumentPriceRange>(initialRange);
  const [history, setHistory] = useState<Candle[]>(initialHistory);
  // The range whose candles are on screen: the caption under the chart describes these, so a
  // failed switch (which keeps the old candles) never labels them with the new range.
  const [loadedRange, setLoadedRange] = useState<InstrumentPriceRange>(initialRange);
  const [loading, setLoading] = useState(false);

  async function handleChange(next: InstrumentPriceRange) {
    if (next === range || loading) return;
    setRange(next);
    setLoading(true);
    try {
      const data = await api.getInstrumentHistory(instrumentId, toApiRange(next));
      setHistory(data);
      setLoadedRange(next);
    } catch {
      // Keep whatever was showing rather than blank the chart on a failed refetch, and put the
      // switch back on the range that is still shown.
      setRange(loadedRange);
    } finally {
      setLoading(false);
    }
  }

  const changeTone = toneOf(lastPrice?.change);
  const chartCurrency = history[0]?.currency ?? currency;
  const stats = priceRangeStats(history);

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-box bg-card p-3.5 text-card-foreground tab:p-[1.125rem]",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="grid min-w-0 gap-1">
          <BoxHeading id={headingId}>{t("priceHistory")}</BoxHeading>
          {lastPrice && (
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="text-body-sm text-muted-foreground">{t("lastPriceLabel")}</span>
              <span className="tabular whitespace-nowrap text-display font-light">
                {formatMoney(lastPrice.price, lastPrice.currency, locale)}
              </span>
              {lastPrice.change != null && lastPrice.changePct != null && (
                <span
                  className={cn(
                    "tabular whitespace-nowrap text-body-sm font-semibold",
                    toneClass(changeTone),
                  )}
                >
                  {t("dayChangeToday", {
                    change: formatSignedMoney(lastPrice.change, lastPrice.currency, locale),
                    pct: formatPercent(lastPrice.changePct, locale),
                  })}
                </span>
              )}
            </p>
          )}
        </div>
        <InstrumentRangeToggle value={range} onChange={handleChange} disabled={loading} />
      </div>
      <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {history.length > 0 ? (
          <PriceChart
            data={history}
            currency={chartCurrency}
            showYAxis={isDesktop}
            height={isDesktop ? 280 : 200}
            fitToData
          />
        ) : (
          <p className="py-10 text-center text-body-sm text-muted-foreground">{t("noHistory")}</p>
        )}
      </div>
      {stats && history.length > 1 && (
        <p className="tabular text-body-sm text-muted-foreground">
          {t("rangeSummary", {
            range: tr(loadedRange),
            low: formatMoney(stats.low, chartCurrency, locale),
            high: formatMoney(stats.high, chartCurrency, locale),
          })}
          {stats.changePct !== null && (
            <>
              {" · "}
              <span className={cn("font-semibold", toneClass(toneOf(stats.changePct)))}>
                {formatPercent(stats.changePct, locale)}
              </span>{" "}
              {t("priceChange")}
            </>
          )}
        </p>
      )}
    </section>
  );
}
