import { useTranslations } from "next-intl";
import { BentoBox } from "@/components/holdings/bento-box";
import { BoxNote, Figure } from "@/components/insights/kv-rows";
import { formatFixed, formatMonth, formatPercentPoints } from "@/lib/utils";
import type { AllocationBreakdown, ConcentrationPoint } from "@portfolio/api-client";

/** An ink line across the cell's width. Decorative: the figure above it prints the latest value. */
export function Sparkline({ data }: { data: readonly number[] }) {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const w = 100;
  const h = 24;
  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - ((v - min) / range) * (h - 4) - 2;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className="block h-8 w-full text-foreground"
    >
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

const nonZero = (slices: readonly { value: string }[]) =>
  slices.filter((s) => Number(s.value) > 0).length;

/**
 * Concentration and diversification (sketch "Concentration and diversification"): the largest
 * asset class with the concentration label, how many classes, regions and currencies are held,
 * then the monthly concentration trend (the largest holding's weight and the HHI, each with its
 * change since the first sample and an ink sparkline). Changes are neutral: concentrating is not
 * a loss.
 */
export function ConcentrationTrendCard({
  allocation,
  topClass,
  trend,
  locale,
  className,
}: {
  allocation: AllocationBreakdown;
  /** The largest asset class, already labelled. */
  topClass: { label: string; pct: number } | null;
  /** Monthly samples, oldest first; the trend half is left out with fewer than one. */
  trend: readonly ConcentrationPoint[];
  locale: string;
  className?: string;
}) {
  const t = useTranslations("Insights");
  const td = useTranslations("Dashboard");
  const tone = td(
    allocation.concentration.label === "diversified"
      ? "concentrationDiversified"
      : allocation.concentration.label === "moderate"
        ? "concentrationModerate"
        : "concentrationConcentrated",
  ).toLowerCase();

  const latest = trend.length > 0 ? trend[trend.length - 1]! : null;
  const first = trend.length > 1 ? trend[0]! : null;
  const since = first ? formatMonth(first.date.slice(0, 7), locale) : null;
  const signed = (n: number, digits: number) =>
    `${n > 0 ? "+" : ""}${formatFixed(n, locale, digits)}`;

  return (
    <BentoBox title={t("concentration.title")} className={className}>
      <div className="flex items-start justify-between gap-4">
        <div className="grid min-w-0 gap-0.5">
          <span className="text-body-sm text-muted-foreground">{t("concentration.topClass")}</span>
          <span className="tabular text-display font-light">
            {topClass ? formatPercentPoints(topClass.pct, locale, 1) : "—"}
          </span>
          <span className="text-body-sm text-muted-foreground">
            {topClass ? t("concentration.topClassSub", { label: topClass.label, tone }) : tone}
          </span>
        </div>
        <div className="grid min-w-0 gap-0.5 text-right">
          <span className="text-body-sm text-muted-foreground">{t("diversification.label")}</span>
          <span className="text-body font-medium">
            {t("diversification.value", { count: nonZero(allocation.byAssetClass) })}
          </span>
          <span className="text-body-sm text-muted-foreground">
            {t("diversification.caption", {
              regions: nonZero(allocation.byRegion),
              currencies: nonZero(allocation.byCurrency),
            })}
          </span>
        </div>
      </div>

      {latest ? (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-line pt-3">
            <h3 className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
              {t("concentrationTrend.title")}
            </h3>
            <span className="text-body-sm text-muted-foreground">
              {t("concentrationTrend.samples", {
                count: trend.length,
                classes: latest.classCount,
              })}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid min-w-0 gap-1.5">
              <Figure
                label={t("concentrationTrend.topHoldingLabel")}
                value={formatPercentPoints(latest.top1Pct, locale, 1)}
                sub={
                  first && since
                    ? t("concentrationTrend.change", {
                        delta: signed(latest.top1Pct - first.top1Pct, 1),
                        date: since,
                      })
                    : undefined
                }
              />
              <Sparkline data={trend.map((p) => p.top1Pct)} />
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Figure
                label={t("concentrationTrend.hhiLabel")}
                value={formatFixed(latest.hhi * 100, locale, 1)}
                sub={
                  first && since
                    ? t("concentrationTrend.change", {
                        delta: signed((latest.hhi - first.hhi) * 100, 1),
                        date: since,
                      })
                    : undefined
                }
              />
              <Sparkline data={trend.map((p) => p.hhi)} />
            </div>
          </div>
          <BoxNote>{t("concentrationTrend.note")}</BoxNote>
        </>
      ) : (
        <div className="border-t border-line pt-3">
          <Figure
            label={t("concentrationTrend.topHoldingLabel")}
            value={formatPercentPoints(allocation.concentration.top1Pct, locale, 1)}
          />
        </div>
      )}
    </BentoBox>
  );
}
