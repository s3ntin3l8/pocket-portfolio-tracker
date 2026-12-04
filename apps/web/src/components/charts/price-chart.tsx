"use client";

import { CHART_AXIS_TICK, CHART_CURSOR, CHART_GRID } from "@/lib/chart-style";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
} from "recharts";
import { useLocale, useTranslations } from "next-intl";
import { formatMoney, formatPercentPoints } from "@/lib/utils";
import { ChartTooltipPanel } from "@/components/ui/chart-tooltip-panel";
import { ChartSeriesSummary } from "@/components/charts/chart-series-summary";
import { useReducedMotion } from "@/lib/use-reduced-motion";

/**
 * One point of the plotted series. `close` is `null` when the source has no value for
 * that point — the chart then breaks the line there instead of drawing a drop to zero.
 * The API's `Candle` (a date + a decimal-string close) satisfies this shape.
 */
export interface PriceChartPoint {
  date: string;
  close: string | number | null;
  currency?: string;
}

export function PriceChart({
  data,
  currency,
  unit = "currency",
  minimal = false,
  showYAxis = true,
  height = 280,
  title,
  desc,
  fitToData = false,
}: {
  data: PriceChartPoint[];
  currency: string;
  unit?: "currency" | "percent";
  /** Hide axes/grid — just the area+line, for a compact sparkline (e.g. the Holdings hero). */
  minimal?: boolean;
  /** Show Y-axis on the left. Disable on narrow viewports — the tooltip cursor already shows the price. */
  showYAxis?: boolean;
  height?: number;
  /** The chart's accessible name (the SVG's `<title>`). Defaults to "Price history". */
  title?: string;
  /** The chart's accessible description (the SVG's `<desc>`). */
  desc?: string;
  /**
   * A price view (the instrument page): the y axis spans the data (padded) on the right, not
   * from zero, and day-grained x ticks read as short dates ("Mar 26") instead of ISO strings.
   */
  fitToData?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const locale = useLocale();
  const t = useTranslations("A11y");
  // A missing value stays null so recharts breaks the line there (a 0 would draw a cliff).
  const points = data.map((d) => ({
    date: d.date,
    close: d.close === null ? null : Number(d.close),
  }));
  const gradientId = "price-fill";
  const lineColor = "var(--color-primary)";
  const chartTitle = title ?? t("chartPriceTitle");

  const formatValue = (v: number) =>
    unit === "percent" ? formatPercentPoints(v, locale, 2) : formatMoney(v, currency, locale);

  const xTicks = fitToData ? monthTicks(points) : undefined;
  const tickFmt = new Intl.DateTimeFormat(
    locale,
    xTicks ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" },
  );
  const formatTick = (v: unknown) =>
    typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)
      ? tickFmt.format(pointDate(v))
      : String(v);
  // 8% of the shown span above and below, so the line never touches the box's edges.
  const pad = fitToData ? (fitPad(points) ?? 0) : 0;
  const fitDomain: [(min: number) => number, (max: number) => number] = [
    (min) => min - pad,
    (max) => max + pad,
  ];

  const dateLabelFmt = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  // The tooltip's label defaults to recharts' x category — which, in `minimal` mode
  // (no <XAxis>), is the row *index* (e.g. "364" on a 1Y daily series). Pull the real
  // `date` off the hovered point's payload instead. Day-grained points carry a raw
  // ISO date (YYYY-MM-DD) → format it; intraday points already carry a display label
  // (e.g. "14:30", "3 Jul") → pass it through untouched.
  const formatLabel = (
    _label: unknown,
    payload: ReadonlyArray<{ payload?: { date?: string } }> | undefined,
  ) => {
    const d = payload?.[0]?.payload?.date;
    if (!d) return "";
    return /^\d{4}-\d{2}-\d{2}/.test(d) ? dateLabelFmt.format(pointDate(d)) : d;
  };

  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height }}>
        <AreaChart
          data={points}
          title={chartTitle}
          desc={desc ?? t("chartPriceDesc", { count: points.length })}
          role="img"
          margin={
            minimal
              ? { top: 4, right: 0, left: 0, bottom: 0 }
              : { top: 8, right: 8, left: 0, bottom: 0 }
          }
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={lineColor} stopOpacity={0.35} />
              <stop offset="100%" stopColor={lineColor} stopOpacity={0} />
            </linearGradient>
          </defs>
          {!minimal && (
            <>
              <CartesianGrid {...CHART_GRID} />
              <XAxis
                dataKey="date"
                tick={CHART_AXIS_TICK}
                tickLine={false}
                minTickGap={32}
                tickFormatter={fitToData ? formatTick : undefined}
                ticks={xTicks}
              />
              {showYAxis && (
                <YAxis
                  tick={CHART_AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  width="auto"
                  tickFormatter={formatValue}
                  orientation={fitToData ? "right" : "left"}
                  domain={fitToData ? fitDomain : undefined}
                  tickCount={fitToData ? 4 : undefined}
                />
              )}
            </>
          )}
          <Tooltip
            cursor={CHART_CURSOR}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const raw = payload[0]?.value;
              // A missing point has no value to show — no tooltip row rather than a fake 0.
              if (raw === null || raw === undefined) return null;
              const v = Number(raw);
              if (!Number.isFinite(v)) return null;
              return (
                <ChartTooltipPanel
                  rows={[{ label: formatLabel(label, payload), value: formatValue(v) }]}
                />
              );
            }}
          />
          <Area
            isAnimationActive={!reducedMotion}
            type="monotone"
            dataKey="close"
            stroke={lineColor}
            strokeWidth={2.4}
            fill={`url(#${gradientId})`}
            activeDot={{ r: 4 }}
          />
        </AreaChart>
      </ResponsiveContainer>
      {/* The text equivalent of the series (audit E8) — visually hidden. */}
      <ChartSeriesSummary
        values={points.map((p) => p.close)}
        format={formatValue}
        label={chartTitle}
      />
    </div>
  );
}

/** 8% of the series' span (or of its level when flat): the padding of a fitted y axis. */
function fitPad(points: readonly { close: number | null }[]): number | null {
  const vals = points.map((p) => p.close).filter((v): v is number => v !== null);
  if (vals.length === 0) return null;
  const lo = vals.reduce((a, b) => Math.min(a, b));
  const hi = vals.reduce((a, b) => Math.max(a, b));
  return (hi - lo) * 0.08 || Math.abs(hi) * 0.08 || 1;
}

/**
 * One x tick per month (its first day in the series), thinned to at most eight evenly spaced
 * ones, so a fitted price chart never prints the same month twice. Undefined for a series that
 * is not day-grained or spans under three months (recharts then picks its own, as days).
 */
export function monthTicks(points: readonly { date: string }[]): string[] | undefined {
  const firsts: string[] = [];
  let last = "";
  for (const p of points) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(p.date)) return undefined;
    const month = p.date.slice(0, 7);
    if (month !== last) {
      firsts.push(p.date);
      last = month;
    }
  }
  // Under three months (the 1M range) the ticks are days, not months.
  if (firsts.length < 3) return undefined;
  if (firsts.length <= 8) return firsts;
  const step = Math.ceil(firsts.length / 8);
  return firsts.filter((_, i) => i % step === 0);
}

/**
 * A point's ISO date as a `Date`. A bare calendar day ("2026-03-01") is that day at local
 * midnight, so it reads as the same day in every timezone (`new Date` would take it as UTC and a
 * UTC-negative zone would show the day before); a full timestamp keeps its time.
 */
export function pointDate(iso: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00`) : new Date(iso);
}
