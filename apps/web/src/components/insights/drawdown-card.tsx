import { signToneClass } from "@/lib/tone";
import { useTranslations } from "next-intl";
import { BentoBox } from "@/components/holdings/bento-box";
import { BoxNote, Figure } from "@/components/insights/kv-rows";
import { cn, formatFixed, formatMoney, formatPercent, formatPercentPoints } from "@/lib/utils";
import type { InsightsDrawdown, InsightsVolatility } from "@portfolio/api-client";

/** The book counts as "small" at the high when it was worth under this share of today's value. */
const SMALL_PEAK_SHARE = 0.25;

/**
 * Drawdown and risk (sketch "Drawdown and risk"): the deepest fall from a high with its dates and
 * recovery, the current distance from the running high, then annualised volatility, Sharpe and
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
