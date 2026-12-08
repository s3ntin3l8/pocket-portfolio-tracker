"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Area,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  useActiveTooltipDataPoints,
  useIsTooltipActive,
  usePlotArea,
} from "recharts";
import type { PerformancePoint } from "@portfolio/api-client";
import { ChartSeriesSummary } from "@/components/charts/chart-series-summary";
import { ChartTooltipPanel } from "@/components/ui/chart-tooltip-panel";
import { CHART_AXIS_TICK, CHART_SERIES_DASH } from "@/lib/chart-style";
import { mergeContributionValue } from "@/lib/chart-series";
import {
  historyShare,
  niceTicks,
  projectionTickStep,
  projectionYMax,
  separateLabels,
  type Projection,
} from "@/lib/reports/savings";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { formatMoney, formatMoneyCompact } from "@/lib/utils";

const DAY_MS = 86_400_000;

/** One plotted row: history rows carry value/contributed and the gain/loss band, projection rows
 *  the scenario band and the expected and contributed lines; the Today row carries both. */
export interface SavingsChartRow {
  x: number;
  label: string;
  value?: number;
  contributed?: number;
  gainBand?: [number, number];
  lossBand?: [number, number];
  expected?: number;
  range?: [number, number];
  planned?: number;
  projected?: boolean;
}

function addMonths(date: Date, months: number): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

/**
 * Lay history and the projection out on one 0…1 axis: history spans `[0, share]` by date, the
 * projection `[share, 1]` by month. Exported for tests.
 */
export function buildSavingsRows({
  history,
  projection,
  monthLabel,
  dayLabel,
}: {
  history: { date: string; value: number; contributed: number }[];
  projection: Projection | null;
  monthLabel: (d: Date) => string;
  dayLabel: (d: Date) => string;
}): { rows: SavingsChartRow[]; share: number; ticks: { x: number; year: number }[] } {
  if (history.length < 2) return { rows: [], share: 1, ticks: [] };
  const t0 = Date.parse(history[0]!.date);
  const tEnd = Date.parse(history[history.length - 1]!.date);
  const span = Math.max(1, tEnd - t0);
  const months = projection?.months ?? 0;
  const share = historyShare(span / DAY_MS, months);
  const xh = (t: number) => ((t - t0) / span) * share;
  const rows: SavingsChartRow[] = history.map((p) => ({
    x: xh(Date.parse(p.date)),
    label: dayLabel(new Date(p.date)),
    value: p.value,
    contributed: p.contributed,
    gainBand: [p.contributed, Math.max(p.value, p.contributed)],
    lossBand: [Math.min(p.value, p.contributed), p.contributed],
  }));

  const ticks: { x: number; year: number }[] = [];
  const firstYear = new Date(t0).getUTCFullYear();
  const lastYear = new Date(tEnd).getUTCFullYear();
  for (let y = firstYear; y <= lastYear; y++) {
    const t = Math.max(t0, Date.UTC(y, 0, 1));
    ticks.push({ x: xh(t), year: y });
  }

  if (projection && months > 0) {
    const today = new Date(tEnd);
    const xp = (k: number) => share + (k / months) * (1 - share);
    // The Today row joins both: the projection starts at today's value.
    const last = rows[rows.length - 1]!;
    last.expected = projection.series.expected[0];
    last.range = [projection.series.pessimistic[0]!, projection.series.optimistic[0]!];
    last.planned = projection.contributed[0];
    for (let k = 1; k <= months; k++) {
      rows.push({
        x: xp(k),
        label: monthLabel(addMonths(today, k)),
        expected: projection.series.expected[k],
        range: [projection.series.pessimistic[k]!, projection.series.optimistic[k]!],
        planned: projection.contributed[k],
        projected: true,
      });
    }
    const step = projectionTickStep(months / 12);
    const endYear = addMonths(today, months).getUTCFullYear();
    for (let y = Math.ceil((lastYear + 1) / step) * step; y <= endYear; y += step) {
      const monthsFromToday =
        (y - today.getUTCFullYear()) * 12 - today.getUTCMonth() - (today.getUTCDate() - 1) / 30;
      if (monthsFromToday <= 0 || monthsFromToday > months) continue;
      ticks.push({ x: xp(monthsFromToday), year: y });
    }
  }
  return { rows, share, ticks };
}

/**
 * The Savings lead chart: what was put in (dashed) against what it is worth (ink), the band
 * between them green for a gain and red for a loss. With a projection, the axis extends right of
 * a dashed Today divider: the contributed line continues dashed, the value continues as a neutral
 * band between the pessimistic and optimistic scenarios with the expected one dashed. Everything
 * right of Today is ink at low opacity: a projection is not money earned. The scale is capped at
 * the expected end (`projectionYMax`), so the optimistic edge is clipped at the top.
 */
export function SavingsChart({
  dailySeries,
  valueHistory,
  projection,
  currency,
}: {
  dailySeries: { date: string; contributed: string }[];
  valueHistory: PerformancePoint[];
  projection: Projection | null;
  currency: string;
}) {
  const t = useTranslations("SavingsReport");
  const tA11y = useTranslations("A11y");
  const locale = useLocale();
  const reducedMotion = useReducedMotion();

  const history = useMemo(
    () => mergeContributionValue(dailySeries, valueHistory),
    [dailySeries, valueHistory],
  );
  const { rows, share, ticks } = useMemo(() => {
    const month = new Intl.DateTimeFormat(locale, {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
    const day = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
    return buildSavingsRows({
      history,
      projection,
      monthLabel: (d) => month.format(d),
      dayLabel: (d) => day.format(d),
    });
  }, [history, projection, locale]);

  const historyMax = Math.max(0, ...history.map((p) => Math.max(p.value, p.contributed)));
  const yMax = projectionYMax({
    historyMax,
    expectedEnd: projection?.end.expected,
    contributedEnd: projection?.end.contributed,
  });
  const money = (v: number) => formatMoney(v, currency, locale);
  const whole = (v: number) =>
    formatMoney(v, currency, locale, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const on = projection != null && projection.months > 0;

  if (rows.length < 2) return null;

  return (
    <div
      className="h-64 w-full desk:h-84"
      data-testid="savings-chart"
      data-projection={on ? "on" : "off"}
      data-ymax={Math.round(yMax)}
    >
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={rows}
          margin={{ top: 22, right: 8, left: 8, bottom: 0 }}
          title={tA11y("chartContributionsTitle")}
          desc={tA11y("chartContributionsDesc", { count: rows.length })}
          role="img"
        >
          <defs>
            <linearGradient id="sv-gain" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-success)" stopOpacity={0.2} />
              <stop offset="100%" stopColor="var(--color-success)" stopOpacity={0.04} />
            </linearGradient>
            <linearGradient id="sv-loss" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-destructive)" stopOpacity={0.2} />
              <stop offset="100%" stopColor="var(--color-destructive)" stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="x"
            type="number"
            domain={[0, 1]}
            ticks={ticks.map((k) => k.x)}
            tickFormatter={(x: number) => String(ticks.find((k) => k.x === x)?.year ?? "")}
            interval="preserveStart"
            minTickGap={24}
            tick={CHART_AXIS_TICK}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            domain={[0, yMax]}
            allowDataOverflow
            tick={CHART_AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width="auto"
            ticks={niceTicks(yMax)}
            tickFormatter={(v: number) => formatMoneyCompact(v, currency, locale)}
          />
          <Tooltip content={<SavingsTooltip money={money} />} />

          {/* History: the gain (green) or loss (red) between the two lines: money earned or lost. */}
          <Area
            isAnimationActive={!reducedMotion}
            type="linear"
            dataKey="gainBand"
            stroke="none"
            fill="url(#sv-gain)"
            tooltipType="none"
          />
          <Area
            isAnimationActive={!reducedMotion}
            type="linear"
            dataKey="lossBand"
            stroke="none"
            fill="url(#sv-loss)"
            tooltipType="none"
          />
          <Line
            isAnimationActive={!reducedMotion}
            type="stepAfter"
            dataKey="contributed"
            stroke="var(--color-muted-foreground)"
            strokeWidth={1.5}
            strokeDasharray={CHART_SERIES_DASH}
            dot={false}
          />
          <Line
            isAnimationActive={!reducedMotion}
            type="monotone"
            dataKey="value"
            stroke="var(--color-foreground)"
            strokeWidth={2}
            dot={false}
          />

          {on && (
            <>
              {/* Right of Today: neutral ink only, a what-if is not money earned. */}
              <Area
                isAnimationActive={!reducedMotion}
                type="monotone"
                dataKey="range"
                stroke="none"
                fill="var(--color-foreground)"
                fillOpacity={0.1}
                tooltipType="none"
              />
              <Line
                isAnimationActive={!reducedMotion}
                type="monotone"
                dataKey="expected"
                stroke="var(--color-foreground)"
                strokeOpacity={0.6}
                strokeWidth={1.5}
                strokeDasharray={CHART_SERIES_DASH}
                dot={false}
              />
              <Line
                isAnimationActive={!reducedMotion}
                type="linear"
                dataKey="planned"
                stroke="var(--color-muted-foreground)"
                strokeOpacity={0.8}
                strokeWidth={1.5}
                strokeDasharray={CHART_SERIES_DASH}
                dot={false}
              />
              <ReferenceLine
                x={share}
                stroke="var(--color-muted-foreground)"
                strokeDasharray="3 3"
                label={{
                  value: t("today"),
                  // Left of the divider: history sits low there, while the end labels fill the
                  // top right.
                  position: "insideTopRight",
                  fill: "var(--color-muted-foreground)",
                  fontSize: 11,
                }}
              />
              <EndLabels
                yMax={yMax}
                items={(compact) => {
                  const f = compact
                    ? (v: number) => formatMoneyCompact(v, currency, locale)
                    : whole;
                  return [
                    {
                      key: "contributed",
                      value: projection.end.contributed,
                      text: t("endContributed", { amount: f(projection.end.contributed) }),
                    },
                    {
                      key: "expected",
                      value: projection.end.expected,
                      text: t("endExpected", { amount: f(projection.end.expected) }),
                    },
                    {
                      key: "range",
                      value: (projection.end.pessimistic + projection.end.optimistic) / 2,
                      text: t("endRange", {
                        low: f(projection.end.pessimistic),
                        high: f(projection.end.optimistic),
                      }),
                    },
                  ];
                }}
              />
            </>
          )}
        </ComposedChart>
      </ResponsiveContainer>
      <ChartSeriesSummary
        values={history.map((p) => p.value)}
        format={money}
        label={t("tipValue")}
      />
    </div>
  );
}

/** Below this plot width the end labels use compact amounts ("€1.2M"), so they fit on a phone. */
const COMPACT_LABELS_BELOW = 520;

/** End labels at the plot's right edge, pushed apart when they would overlap and kept inside the
 *  plot (the range's middle may sit above a clipped scale). */
function EndLabels({
  yMax,
  items: build,
}: {
  yMax: number;
  items: (compact: boolean) => { key: string; value: number; text: string }[];
}) {
  const area = usePlotArea();
  if (!area) return null;
  const items = build(area.width < COMPACT_LABELS_BELOW);
  const top = area.y + 10;
  const bottom = area.y + area.height - 4;
  const raw = items.map((i) =>
    Math.min(bottom, Math.max(top, area.y + area.height * (1 - i.value / yMax))),
  );
  const ys = separateLabels(raw, 16);
  const right = area.x + area.width - 4;
  return (
    <g data-testid="savings-end-labels">
      {items.map((item, idx) => (
        <text
          key={item.key}
          x={right}
          y={ys[idx]}
          textAnchor="end"
          dominantBaseline="middle"
          fontSize={11}
          fill="var(--color-foreground)"
          stroke="var(--color-card)"
          strokeWidth={4}
          paintOrder="stroke"
          strokeLinejoin="round"
        >
          {item.text}
        </text>
      ))}
    </g>
  );
}

function SavingsTooltip({ money }: { money: (v: number) => string }) {
  const t = useTranslations("SavingsReport");
  const active = useIsTooltipActive();
  const points = useActiveTooltipDataPoints<SavingsChartRow>();
  if (!active || !points?.length) return null;
  const p = points[0]!;
  const rows = p.projected
    ? [
        { label: t("tipExpected"), value: money(p.expected ?? 0) },
        {
          label: t("tipRange"),
          value: `${money(p.range?.[0] ?? 0)} – ${money(p.range?.[1] ?? 0)}`,
        },
        { label: t("tipPlanned"), value: money(p.planned ?? 0) },
      ]
    : [
        { label: t("tipContributed"), value: money(p.contributed ?? 0) },
        { label: t("tipValue"), value: money(p.value ?? 0) },
      ];
  return <ChartTooltipPanel title={p.label} rows={rows} />;
}
