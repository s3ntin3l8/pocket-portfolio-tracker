import { signToneClass } from "@/lib/tone";
import { useTranslations } from "next-intl";
import { BentoBox } from "@/components/holdings/bento-box";
import { BoxNote, Figure } from "@/components/insights/kv-rows";
import { cn, formatFixed, formatMoney, formatPercent, formatPercentPoints } from "@/lib/utils";
import type { InsightsDrawdown, InsightsVolatility } from "@portfolio/api-client";

type UnderwaterPoint = NonNullable<InsightsDrawdown["underwater"]>[number];

const DAY_MS = 86_400_000;
const dayOf = (date: string) => Date.parse(`${date}T00:00:00Z`);
/** A year label is dropped when it would sit closer than this share of the width to the next. */
const MIN_TICK_GAP = 0.08;

/**
 * The underwater curve (sketch "Drawdown and risk"): each point's distance below the running
 * high, as the API samples it, drawn in ink from the top edge (0%) down to the deepest point,
 * placed by date so the trough day sits between its month ends. Year labels mark where each
 * year starts. Nothing is drawn without two points or without any fall below the high.
 */
export function UnderwaterChart({
  points,
  label,
}: {
  points: readonly UnderwaterPoint[];
  /** The accessible name; states the max drawdown. */
  label: string;
}) {
  const series = points
    .map((p) => ({ t: dayOf(p.date), v: Number(p.pct) }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v));
  if (series.length < 2) return null;
  const low = Math.min(...series.map((p) => p.v));
  if (!(low < 0)) return null;
  const t0 = series[0]!.t;
  const span = Math.max(series[series.length - 1]!.t - t0, DAY_MS);
  const x = (t: number) => ((t - t0) / span) * 1000;
  const y = (v: number) => (v / low) * 100;
  const line = series.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(2)}`);
  const area = `${line.join("")}L1000 0L0 0Z`;

  // A label at the start of every `step`-th year inside the range (every year while a year is at
  // least MIN_TICK_GAP wide), the first year's at the left edge unless the next label crowds it.
  const firstYear = new Date(t0).getUTCFullYear();
  const lastYear = new Date(series[series.length - 1]!.t).getUTCFullYear();
  const yearWidth = (365.25 * DAY_MS) / span;
  const step = Math.max(1, Math.ceil(MIN_TICK_GAP / yearWidth));
  const ticks: { year: number; at: number }[] = [];
  for (let year = lastYear; year > firstYear; year--) {
    if ((lastYear - year) % step !== 0) continue;
    const at = x(Date.UTC(year, 0, 1)) / 1000;
    if (at <= 1 - MIN_TICK_GAP) ticks.unshift({ year, at });
  }
  if (!ticks[0] || ticks[0].at >= MIN_TICK_GAP) ticks.unshift({ year: firstYear, at: 0 });

  return (
    <div role="img" aria-label={label} className="grid gap-1">
      <svg
        aria-hidden
        viewBox="0 0 1000 100"
        preserveAspectRatio="none"
        className="block h-18 w-full overflow-visible text-foreground"
      >
        <path d={area} fill="currentColor" opacity={0.14} />
        <path
          d={line.join("")}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div
        aria-hidden
        className="relative h-(--text-micro--line-height) text-micro text-muted-foreground"
      >
        {ticks.map((tk) => (
          <span
            key={tk.year}
            className="tabular absolute top-0"
            // Clamped so a label near the right edge stays inside the box.
            style={{ left: `min(${tk.at * 100}%, calc(100% - 2rem))` }}
          >
            {tk.year}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The book counts as "small" at the high when it was worth under this share of today's value. */
const SMALL_PEAK_SHARE = 0.25;

/**
 * Drawdown and risk (sketch "Drawdown and risk"): the deepest fall from a high with its dates and
 * recovery, the current distance from the running high, the underwater curve, then annualised volatility, Sharpe and
 * Sortino with the note that defines them. The drawdown is time-weighted, so a high set on a tiny
 * book is put into perspective with the book's value then and now.
 */
export function DrawdownCard({
  drawdown,
  volatility,
  locale,
  currency,
  className,
}: {
  drawdown: InsightsDrawdown;
  /** The risk ratios; the lower half is left out without them. */
  volatility?: InsightsVolatility;
  locale: string;
  /** Display currency of the value figures; the size context is left out without it. */
  currency?: string;
  className?: string;
}) {
  const t = useTranslations("Insights.drawdown");
  const tv = useTranslations("Insights.volatility");
  const maxDdpct = Number(drawdown.maxDrawdownPct);
  const currDdpct = Number(drawdown.currentDrawdownPct);
  const belowHigh = currDdpct < 0 && !!drawdown.currentPeakDate;

  // Each high is dated and carries ITS OWN value: the deepest episode's peak, and — when the
  // current drawdown is measured from a different, later high — that one.
  const currentValue = Number(drawdown.currentValue ?? Number.NaN);
  const isSmall = (value: string | null | undefined) => {
    const v = Number(value ?? Number.NaN);
    return !!currency && v > 0 && currentValue > 0 && v < currentValue * SMALL_PEAK_SHARE;
  };
  const sizeNotes: { date: string; peak: number }[] = [];
  if (maxDdpct < 0 && drawdown.peakDate && isSmall(drawdown.peakValue)) {
    sizeNotes.push({ date: drawdown.peakDate, peak: Number(drawdown.peakValue) });
  }
  if (
    belowHigh &&
    drawdown.currentPeakDate &&
    drawdown.currentPeakDate !== drawdown.peakDate &&
    isSmall(drawdown.currentPeakValue)
  ) {
    sizeNotes.push({ date: drawdown.currentPeakDate, peak: Number(drawdown.currentPeakValue) });
  }

  const vol = volatility?.annualizedVolatility ? Number(volatility.annualizedVolatility) : null;
  const sharpe = volatility?.sharpeRatio ? Number(volatility.sharpeRatio) : null;
  const sortino = volatility?.sortinoRatio ? Number(volatility.sortinoRatio) : null;

  return (
    <BentoBox title={volatility ? t("titleRisk") : t("title")} className={className}>
      <div className="flex items-start justify-between gap-3">
        <div className="grid gap-0.5">
          <span className="text-body-sm text-muted-foreground">{t("max")}</span>
          <span className={cn("tabular text-display font-light", signToneClass(maxDdpct))}>
            {formatPercent(maxDdpct, locale)}
          </span>
        </div>
        <div className="grid gap-0.5 text-right">
          <span className="text-body-sm text-muted-foreground">{t("current")}</span>
          <span className={cn("tabular text-body font-medium", signToneClass(currDdpct))}>
            {formatPercent(currDdpct, locale)}
          </span>
        </div>
      </div>

      <div className="grid gap-1 text-body-sm text-muted-foreground">
        <p>
          {drawdown.peakDate && drawdown.troughDate && (
            <span>
              {drawdown.peakDate} → {drawdown.troughDate}
            </span>
          )}
          {drawdown.recoveryDays !== undefined ? (
            <span>
              {" · "}
              {t("recoveredIn", { days: drawdown.recoveryDays })}
            </span>
          ) : (
            maxDdpct < 0 && (
              <span>
                {" · "}
                {t("notRecovered")}
              </span>
            )
          )}
        </p>
        {belowHigh && <p>{t("belowHigh", { date: drawdown.currentPeakDate ?? "" })}</p>}
        {currency &&
          sizeNotes.map((n, i) => (
            <p key={n.date}>
              {/* Today's value is stated once, on the first note. */}
              {i === 0
                ? t("smallPeak", {
                    date: n.date,
                    peak: formatMoney(n.peak, currency, locale),
                    current: formatMoney(currentValue, currency, locale),
                  })
                : t("smallPeakShort", {
                    date: n.date,
                    peak: formatMoney(n.peak, currency, locale),
                  })}
            </p>
          ))}
        {sizeNotes.length > 0 && <p>{t("smallPeakNote")}</p>}
      </div>

      {drawdown.underwater && (
        <UnderwaterChart
          points={drawdown.underwater}
          label={t("underwater", { pct: formatPercent(maxDdpct, locale) })}
        />
      )}

      {volatility && (
        <>
          <div className="grid grid-cols-3 gap-3 border-t border-line pt-3">
            <Figure
              label={tv("annualized")}
              value={vol !== null ? formatPercentPoints(vol * 100, locale, 1) : "—"}
            />
            <Figure
              label={tv("sharpe")}
              value={sharpe !== null ? formatFixed(sharpe, locale, 2) : "—"}
            />
            <Figure
              label={tv("sortino")}
              value={sortino !== null ? formatFixed(sortino, locale, 2) : "—"}
            />
          </div>
          <BoxNote>{tv("note")}</BoxNote>
        </>
      )}
    </BentoBox>
  );
}
