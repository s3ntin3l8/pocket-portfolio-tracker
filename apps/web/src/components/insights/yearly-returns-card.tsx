"use client";

import { CHART_AXIS_TICK, CHART_BAR_CURSOR, CHART_GRID } from "@/lib/chart-style";
import { signToneClass } from "@/lib/tone";
import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { BarChart, Bar, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BentoBox } from "@/components/holdings/bento-box";
import { ChartTooltipPanel, type ChartTooltipRow } from "@/components/ui/chart-tooltip-panel";
import { cn, formatPercent, formatPercentPoints } from "@/lib/utils";
import { benchmarkLabel } from "@/lib/benchmark-labels";
import type { BenchmarkSymbolEntry, YearlyReturnRow } from "@portfolio/api-client";
import { useReducedMotion } from "@/lib/use-reduced-motion";

/**
 * Neutral series (DESIGN.md "The Two Jobs Rule": a chart carries no colour of its own): the
 * portfolio in ink, each benchmark a lighter grey. Gain and loss colour is on the figures only.
 */
const SERIES = [
  "var(--color-chart-1)",
  "var(--color-chart-2)",
  "var(--color-chart-3)",
  "var(--color-chart-4)",
];
const seriesFill = (i: number) => SERIES[Math.min(i, SERIES.length - 1)]!;

interface YearlyReturnsCardProps {
  rows: YearlyReturnRow[];
  symbols: BenchmarkSymbolEntry[];
  currency: string;
  locale: string;
  className?: string;
}

/**
 * Per-year returns (sketch "Per-year returns"): one bar group per calendar year (portfolio TWR
 * and each benchmark), then the exact figures newest year first. From 760px a table with one
 * column per figure; on phones each year is a row with the portfolio TWR beside it and the other
 * figures on a line below.
 */
export function YearlyReturnsCard({
  rows,
  symbols,
  currency,
  locale,
  className,
}: YearlyReturnsCardProps) {
  const reducedMotion = useReducedMotion();
  const t = useTranslations("Insights.yearlyReturns");
  const tA11y = useTranslations("A11y");

  const chartData = useMemo(
    () =>
      rows.map((r) => {
        const out: { year: string; portfolio: number | null; [k: string]: number | string | null } =
          {
            year: r.isCurrentYear ? `${r.year} ${t("ytdLabel")}` : String(r.year),
            portfolio: r.portfolioTwr !== null ? Number(r.portfolioTwr) * 100 : null,
          };
        for (const b of r.benchmarks) {
          out[b.symbol] = b.twr !== null ? Number(b.twr) * 100 : null;
        }
        return out;
      }),
    [rows, t],
  );

  const nameOf = (s: BenchmarkSymbolEntry) => s.displayName || benchmarkLabel(s.symbol);

  if (rows.length === 0) {
    return (
      <BentoBox title={t("title")} className={className}>
        <p className="text-body-sm text-muted-foreground">{t("insufficientData")}</p>
      </BentoBox>
    );
  }

  const subtitle = t("subtitle", {
    currency,
    benchmarks: symbols.map(nameOf).join(" · "),
  });
  const newestFirst = [...rows].reverse();
  const pct = (v: string | null) =>
    v === null ? (
      <span className="text-muted-foreground">{t("noData")}</span>
    ) : (
      <span className={signToneClass(Number(v))}>{formatPercent(Number(v), locale)}</span>
    );

  const legend = [
    { key: "portfolio", label: t("headerPortfolioTwr"), fill: seriesFill(0) },
    ...symbols.map((s, i) => ({ key: s.symbol, label: nameOf(s), fill: seriesFill(i + 1) })),
  ];

  return (
    <BentoBox
      title={t("title")}
      className={className}
      aside={
        <ul className="flex flex-wrap justify-end gap-x-3 gap-y-1 text-body-sm text-muted-foreground max-tab:hidden">
          {legend.map((l) => (
            <li key={l.key} className="flex items-center gap-1.5 whitespace-nowrap">
              <i aria-hidden className="size-2.5 rounded-cell" style={{ background: l.fill }} />
              {l.label}
            </li>
          ))}
        </ul>
      }
    >
      <p className="-mt-2 truncate text-body-sm text-muted-foreground">{subtitle}</p>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-muted-foreground tab:hidden">
        {legend.map((l) => (
          <li key={l.key} className="flex items-center gap-1.5 whitespace-nowrap">
            <i aria-hidden className="size-2.5 rounded-cell" style={{ background: l.fill }} />
            {l.label}
          </li>
        ))}
      </ul>

      <div className="h-40 w-full tab:h-44">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 4, right: 4, left: 0, bottom: 0 }}
            title={tA11y("chartYearlyReturnsTitle")}
            desc={tA11y("chartYearlyReturnsDesc", { count: chartData.length })}
            role="img"
          >
            <CartesianGrid {...CHART_GRID} />
            <XAxis dataKey="year" tick={CHART_AXIS_TICK} tickLine={false} axisLine={false} />
            <YAxis
              tick={CHART_AXIS_TICK}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v: number) => formatPercentPoints(v, locale, 0)}
              width="auto"
            />
            <Tooltip
              cursor={CHART_BAR_CURSOR}
              content={({ active, payload, label }) => {
                if (!active || !payload || payload.length === 0) return null;
                const tooltipRows: ChartTooltipRow[] = [];
                const portfolioEntry = payload.find((p) => p.dataKey === "portfolio");
                if (portfolioEntry && portfolioEntry.value !== null) {
                  tooltipRows.push({
                    label: t("headerPortfolioTwr"),
                    value: formatPercent(Number(portfolioEntry.value) / 100, locale),
                  });
                }
                for (const p of payload) {
                  if (p.dataKey === "portfolio") continue;
                  const sym = String(p.dataKey);
                  tooltipRows.push({
                    label: benchmarkLabel(sym),
                    value:
                      p.value === null ? t("noData") : formatPercent(Number(p.value) / 100, locale),
                  });
                }
                return <ChartTooltipPanel title={String(label)} rows={tooltipRows} />;
              }}
            />
            <Bar
              isAnimationActive={!reducedMotion}
              dataKey="portfolio"
              fill={seriesFill(0)}
              radius={[2, 2, 0, 0]}
            />
            {symbols.map((s, i) => (
              <Bar
                isAnimationActive={!reducedMotion}
                key={s.symbol}
                dataKey={s.symbol}
                fill={seriesFill(i + 1)}
                radius={[2, 2, 0, 0]}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* From 760px: the table. */}
      <div className="overflow-x-auto max-tab:hidden">
        <table className="w-full min-w-max text-body tabular">
          <caption className="sr-only">{t("title")}</caption>
          <thead>
            <tr className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
              <th scope="col" className="py-2 pr-3 text-left font-semibold">
                {t("headerYear")}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                {t("headerPortfolioTwr")}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                {t("headerPortfolioXirr")}
              </th>
              {symbols.map((s) => (
                <th key={s.symbol} scope="col" className="px-3 py-2 text-right font-semibold">
                  {nameOf(s)}
                </th>
              ))}
              {symbols.map((s) => (
                <th
                  key={`act-${s.symbol}`}
                  scope="col"
                  className="py-2 pl-3 text-right font-semibold last:pr-0"
                >
                  {t("headerActiveReturn", { symbol: nameOf(s) })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {newestFirst.map((r) => (
              <tr key={r.year} className="border-t border-line">
                <th scope="row" className="py-2 pr-3 text-left font-medium">
                  {r.year}
                  {r.isCurrentYear && (
                    <span className="ml-1.5 font-normal text-muted-foreground">
                      {t("ytdLabel")}
                    </span>
                  )}
                </th>
                <td className="px-3 py-2 text-right">{pct(r.portfolioTwr)}</td>
                <td className="px-3 py-2 text-right">{pct(r.portfolioXirr)}</td>
                {symbols.map((s) => (
                  <td key={s.symbol} className="px-3 py-2 text-right">
                    {pct(r.benchmarks.find((b) => b.symbol === s.symbol)?.twr ?? null)}
                  </td>
                ))}
                {symbols.map((s) => (
                  <td key={`act-${s.symbol}`} className="py-2 pl-3 text-right">
                    {pct(r.benchmarks.find((b) => b.symbol === s.symbol)?.activeReturn ?? null)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phones: one row per year. */}
      <ul className="grid tab:hidden">
        {newestFirst.map((r) => (
          <li key={r.year} className="grid gap-0.5 border-t border-line py-2 tabular">
            <span className="flex items-baseline justify-between gap-3 text-body">
              <span className="font-medium">
                {r.year}
                {r.isCurrentYear && (
                  <span className="ml-1.5 font-normal text-muted-foreground">{t("ytdLabel")}</span>
                )}
              </span>
              <span className={cn("font-medium")}>{pct(r.portfolioTwr)}</span>
            </span>
            <span className="flex flex-wrap gap-x-3 text-body-sm text-muted-foreground">
              <span>
                {t("shortXirr")} {pct(r.portfolioXirr)}
              </span>
              {symbols.map((s) => {
                const b = r.benchmarks.find((x) => x.symbol === s.symbol);
                return (
                  <span key={s.symbol}>
                    {nameOf(s)} {pct(b?.twr ?? null)}
                  </span>
                );
              })}
              {symbols.map((s) => {
                const b = r.benchmarks.find((x) => x.symbol === s.symbol);
                return (
                  <span key={`act-${s.symbol}`}>
                    {t("headerActiveReturn", { symbol: nameOf(s) })} {pct(b?.activeReturn ?? null)}
                  </span>
                );
              })}
            </span>
          </li>
        ))}
      </ul>
    </BentoBox>
  );
}
