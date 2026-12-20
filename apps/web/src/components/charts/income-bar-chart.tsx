"use client";

import { CHART_AXIS_TICK, CHART_BAR_CURSOR } from "@/lib/chart-style";
import {
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  useChartWidth,
  useXAxisScale,
  useYAxisScale,
} from "recharts";
import { useLocale, useTranslations } from "next-intl";
import { formatMoney, formatMoneyCompact } from "@/lib/utils";
import { ChartTooltipPanel, type ChartTooltipRow } from "@/components/ui/chart-tooltip-panel";
import { useReducedMotion } from "@/lib/use-reduced-motion";

/** One bar — a calendar year of income, or the dashed next-year forecast. */
export interface IncomeBar {
  label: string;
  value: number;
  /** Projected (rest-of-year) income stacked on top of the paid amount. */
  projected?: number;
  /** Drawn muted/translucent to read as a projection, not actual income. */
  forecast?: boolean;
  /** The part of a forecast bar that is cash interest, assumed at the last twelve months' level. */
  forecastCashInterest?: number;
}

/** One labeled row in the tooltip breakdown — a colored dot (omitted for the
 *  no-dot "Total" row) plus a label/value pair. */
type TooltipRow = ChartTooltipRow;

export { IncomeBarChartLegend } from "./income-bar-legend";

/**
 * Per-bar hover breakdown, exported so it can be unit-tested directly (the
 * `recharts` `Tooltip` wrapper only invokes `content` at real layout time, which
 * jsdom test stubs don't simulate).
 */
export function ChartTooltip({
  active,
  payload,
  label,
  money,
  t,
}: {
  active?: boolean;
  payload?: Array<{ dataKey: string; value: number; payload: IncomeBar }>;
  label?: string;
  money: (v: number) => string;
  t: (key: string) => string;
}) {
  if (!active || !payload?.length) return null;
  const bar = payload[0]?.payload;
  if (!bar) return null;
  const projected = bar.projected ?? 0;

  const rows: TooltipRow[] = bar.forecast
    ? [
        {
          label: t("tooltipForecast"),
          value: money(bar.value),
          dot: "var(--color-foreground)",
          dotOpacity: 0.24,
        },
        ...(bar.forecastCashInterest !== undefined
          ? [
              {
                label: t("tooltipForecastCashInterest"),
                value: money(bar.forecastCashInterest),
              },
            ]
          : []),
      ]
    : [
        { label: t("tooltipReceived"), value: money(bar.value), dot: "var(--color-success)" },
        ...(projected > 0
          ? [
              {
                label: t("tooltipProjected"),
                value: money(projected),
                dot: "var(--color-success)",
                dotOpacity: 0.4,
              },
            ]
          : []),
        { label: t("tooltipTotal"), value: money(bar.value + projected) },
      ];

  return <ChartTooltipPanel title={label} rows={rows} />;
}

/** Approximate advance of one character of the 11px semibold label (Jost's figures and caps). */
const LABEL_CHAR_PX = 6.6;
/** The least room between two neighbouring labels. */
const LABEL_GAP_PX = 6;

/** Estimated rendered width of a bar label. */
export function labelWidth(text: string): number {
  return text.length * LABEL_CHAR_PX;
}

/**
 * Which labels to draw above the bars so no two overlap: each candidate format is tried in
 * order (e.g. "IDR 4.25M", then "4.25M") and the first one where every pair of neighbours fits
 * between their bar centres wins. When even the shortest format does not fit, every other label
 * is drawn (the newest bar always keeps its label); the tooltip still carries every figure.
 * Returns one entry per bar: the text to draw, or null for no label.
 */
export function fitBarLabels(
  centers: readonly (number | undefined)[],
  totals: readonly number[],
  formats: readonly ((v: number) => string)[],
): (string | null)[] {
  const fits = (labels: readonly (string | null)[]) => {
    let prev: { x: number; w: number } | null = null;
    for (let i = 0; i < labels.length; i++) {
      const text = labels[i];
      const x = centers[i];
      if (text === null || x === undefined) continue;
      const w = labelWidth(text);
      if (prev && x - prev.x < (prev.w + w) / 2 + LABEL_GAP_PX) return false;
      prev = { x, w };
    }
    return true;
  };
  // A negative year (corrections outweighing payments) still gets its label; only 0 has none.
  const shown = totals.map((v) => v !== 0);
  for (const format of formats) {
    const labels = totals.map((v, i) => (shown[i] ? format(v) : null));
    if (fits(labels)) return labels;
  }
  const last = formats[formats.length - 1]!;
  const n = totals.length;
  const alternate = totals.map((v, i) => (shown[i] && (n - 1 - i) % 2 === 0 ? last(v) : null));
  if (fits(alternate)) return alternate;
  // Even every other label would overlap (many bars on a phone): label only the newest bar.
  return totals.map((v, i) => (shown[i] && i === n - 1 ? last(v) : null));
}

/**
 * The x at which a label of width `w` is drawn centred: its bar's centre, moved in just enough
 * that the label stays inside the chart (`width` wide), so the first or last label of a narrow
 * chart is not cut off at the edge.
 */
export function clampLabelX(x: number, w: number, width: number | undefined): number {
  if (width === undefined) return x;
  return Math.min(Math.max(x, w / 2), width - w / 2);
}

/**
 * Total (received + projected) above each bar, in the label weight at full-strength text colour.
 * All labels sit on one shared line, at the height of the *tallest* bar (not floating
 * individually above each bar's own top), so the row reads cleanly left to right. On a narrow
 * chart the labels drop the currency code, then every other one, rather than overlap
 * ({@link fitBarLabels}). Rendered from the axis scales directly rather than a `Bar`'s
 * `LabelList`: recharts drops any *stacked* rectangle with 0 height (an optimization
 * in `Bar.js`), which would silently drop the label for every bar whose `projected`
 * segment happens to be empty — i.e. every year but the current one. Reading the
 * scales sidesteps that filtering entirely.
 */
function BarTotalLabels({
  data,
  formats,
}: {
  data: IncomeBar[];
  formats: readonly ((v: number) => string)[];
}) {
  const xScale = useXAxisScale();
  const yScale = useYAxisScale();
  const chartWidth = useChartWidth();
  if (!xScale || !yScale) return null;
  const totals = data.map((d) => d.value + (d.projected ?? 0));
  const maxTotal = Math.max(...totals);
  if (maxTotal <= 0) return null;
  const labelY = yScale(maxTotal);
  if (labelY === undefined) return null;
  const centers = data.map((d) => xScale(d.label, { position: "middle" }));
  const labels = fitBarLabels(centers, totals, formats);
  return (
    <>
      {data.map((d, i) => {
        const text = labels[i];
        const x = centers[i];
        if (text === null || text === undefined || x === undefined) return null;
        return (
          <text
            key={i}
            x={clampLabelX(x, labelWidth(text), chartWidth)}
            y={labelY - 8}
            textAnchor="middle"
            fontSize={11}
            fontWeight={600}
            fill="var(--color-foreground)"
          >
            {text}
          </text>
        );
      })}
    </>
  );
}

/**
 * Income per calendar year as a bar chart, with the next-year forecast appended as
 * a neutral bar. Received income is green (money earned); the current year stacks its
 * projected rest-of-year income on top as the same green, hatched. Theming + axes mirror
 * {@link PriceChart}.
 */
export function IncomeBarChart({ data, currency }: { data: IncomeBar[]; currency: string }) {
  const reducedMotion = useReducedMotion();
  const locale = useLocale();
  const t = useTranslations("Income");
  const tA11y = useTranslations("A11y");
  const money = (v: number) => formatMoney(v, currency, locale);
  const moneyCompact = (v: number) => formatMoneyCompact(v, currency, locale);
  // The same figure without the currency code, for a chart too narrow for the full label
  // (the box's tooltip and the rail still name the currency).
  const numberCompact = (v: number) =>
    new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 2 }).format(v);

  return (
    <div className="h-[224px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 22, right: 8, left: 0, bottom: 0 }}
          title={tA11y("chartIncomeTitle")}
          desc={tA11y("chartIncomeDesc", { count: data.length })}
          role="img"
        >
          <defs>
            {/* Diagonal-stripe hatch for the "projected" (rest-of-year) segment. */}
            <pattern
              id="income-projected-stripe"
              width={6}
              height={6}
              patternTransform="rotate(45)"
              patternUnits="userSpaceOnUse"
            >
              <rect width={6} height={6} fill="var(--color-success)" fillOpacity={0.18} />
              <line
                x1={0}
                y1={0}
                x2={0}
                y2={6}
                stroke="var(--color-success)"
                strokeOpacity={0.9}
                strokeWidth={2}
              />
            </pattern>
          </defs>
          <XAxis
            dataKey="label"
            tick={CHART_AXIS_TICK}
            tickLine={false}
            axisLine={false}
            minTickGap={8}
          />
          <YAxis hide />
          <Tooltip cursor={CHART_BAR_CURSOR} content={<ChartTooltip money={money} t={t} />} />
          <Bar
            isAnimationActive={!reducedMotion}
            dataKey="value"
            stackId="stack"
            radius={[4, 4, 0, 0]}
          >
            {data.map((d, i) => (
              // Received income is money earned: green. Next year's forecast is neutral ink
              // (report colour rule, `lib/reports/report-colour.ts`).
              <Cell
                key={i}
                fill={d.forecast ? "var(--color-foreground)" : "var(--color-success)"}
                fillOpacity={d.forecast ? 0.24 : 1}
              />
            ))}
          </Bar>
          <Bar
            isAnimationActive={!reducedMotion}
            dataKey="projected"
            stackId="stack"
            radius={[4, 4, 0, 0]}
          >
            {data.map((d, i) => (
              <Cell key={i} fill="url(#income-projected-stripe)" />
            ))}
          </Bar>
          <BarTotalLabels data={data} formats={[moneyCompact, numberCompact]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
