"use client";

import { Fragment, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { cn, formatMoney, formatMoneyCompact } from "@/lib/utils";
import { HEAT_OPACITY, heatBounds, heatStep } from "@/lib/reports/income";
import { useChartTooltip } from "@/components/ui/use-chart-tooltip";
import { ChartTooltipPanel, type ChartTooltipRow } from "@/components/ui/chart-tooltip-panel";

/** A step's fill: the gain green mixed toward transparent, so a focus or active ring drawn on the
 *  same element keeps full strength (an `opacity` would dim it too). */
function heatFill(step: number): CSSProperties {
  const pct = Math.round(HEAT_OPACITY[step]! * 100);
  return {
    backgroundColor:
      pct === 100 ? "var(--success)" : `color-mix(in srgb, var(--success) ${pct}%, transparent)`,
  };
}

/**
 * Monthly seasonality grid (STRUCTURE-reports round 6): one row per year, one column per
 * month. Received income is money earned, so each cell is the gain green in one of five steps
 * of the busiest month (`heatStep`), or outlined when nothing was received. Relative steps read
 * the same in any display currency; the legend names each step's upper bound.
 *
 * Two read affordances, both layered:
 * - The line under the grid: the keyboard/server-rendered fallback that updates when a cell is
 *   clicked or tapped.
 * - Floating tooltip (portal'd, hover/focus/tap), the same shell as the other chart tooltips.
 */
export function IncomeHeatmap({
  monthly,
  currency,
}: {
  monthly: { month: string; total: string }[];
  currency: string;
}) {
  const locale = useLocale();
  const t = useTranslations("Income");
  const [active, setActive] = useState<{ year: string; monthIdx: number } | null>(null);
  const tip = useChartTooltip<{ title: string; rows: ChartTooltipRow[] }>();

  // Fold the flat month list into a year → 12-month-totals matrix.
  const byYear = new Map<string, number[]>();
  let max = 0;
  for (const m of monthly) {
    const [year, mm] = m.month.split("-");
    const idx = Number(mm) - 1;
    const row = byYear.get(year) ?? Array.from({ length: 12 }, () => 0);
    row[idx] += Number(m.total);
    byYear.set(year, row);
    if (row[idx] > max) max = row[idx];
  }
  const years = [...byYear.keys()].sort();

  const monthFullFmt = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  const monthFullLabels = Array.from({ length: 12 }, (_, i) =>
    monthFullFmt.format(new Date(Date.UTC(2020, i, 1))),
  );
  const monthInitialFmt = new Intl.DateTimeFormat(locale, { month: "narrow", timeZone: "UTC" });
  const monthInitials = Array.from({ length: 12 }, (_, i) =>
    monthInitialFmt.format(new Date(Date.UTC(2020, i, 1))),
  );

  const activeValue = active ? (byYear.get(active.year)?.[active.monthIdx] ?? 0) : 0;
  const caption = active
    ? t("heatmapCellSubtitle", {
        month: `${monthFullLabels[active.monthIdx]} ${active.year}`,
        amount: activeValue > 0 ? formatMoney(activeValue, currency, locale) : "—",
      })
    : t("heatmapDefaultSubtitle");
  const compact = (v: number) => formatMoneyCompact(v, currency, locale);
  const bounds = heatBounds(max);

  return (
    <div className="grid min-w-0 gap-2 text-body-sm">
      <div
        className="grid items-center gap-x-1 text-center text-muted-foreground"
        style={{ gridTemplateColumns: "2.75rem repeat(12, minmax(0, 1fr))" }}
      >
        <span />
        {monthInitials.map((m, i) => (
          <span key={i} aria-hidden className="text-micro">
            {m}
          </span>
        ))}
        {years.map((year) => (
          <Fragment key={year}>
            <span className="tabular text-left text-micro">{year}</span>
            {monthFullLabels.map((monthLabel, i) => {
              const value = byYear.get(year)?.[i] ?? 0;
              const step = heatStep(value, max);
              const cellTitle =
                value > 0
                  ? `${monthLabel} ${year}: ${formatMoney(value, currency, locale)}`
                  : `${monthLabel} ${year}`;
              const isActive = active?.year === year && active.monthIdx === i;
              // Pull the bind's listeners into a const so the explicit onClick below
              // composes with the hook's click-toggle rather than overwriting it (JSX
              // props merge left-to-right — the bug the #478 review caught).
              const listeners = tip.bind({
                title: `${monthLabel} ${year}`,
                rows: [
                  {
                    label: t("heatmapCellAmount"),
                    value: value > 0 ? formatMoney(value, currency, locale) : "—",
                    dot: "var(--color-success)",
                  },
                ],
              });
              return (
                <button
                  key={i}
                  {...listeners}
                  type="button"
                  title={cellTitle}
                  aria-label={cellTitle}
                  aria-pressed={isActive}
                  data-step={step}
                  onClick={(e) => {
                    setActive({ year, monthIdx: i });
                    // Run the hook's tap-toggle after the caption update so the floating
                    // tooltip opens on touch devices (no real mouseenter there).
                    listeners.onClick(e);
                  }}
                  // 44px tall (DESIGN.md: every control, on desktop too); the swatch painted
                  // inside is 24px, the grid's look. Twelve columns leave ~22px of width on
                  // a 390px phone, plus the gap.
                  className="group flex h-11 min-w-0 items-center p-0 focus-visible:outline-none"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "h-6 w-full rounded-cell group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-ring",
                      step === 0 && "shadow-[inset_0_0_0_1px_var(--line-strong)]",
                      isActive && "ring-2 ring-foreground ring-offset-1 ring-offset-background",
                    )}
                    style={step > 0 ? heatFill(step) : undefined}
                  />
                </button>
              );
            })}
          </Fragment>
        ))}
      </div>
      <p className="min-h-5 font-medium text-muted-foreground" aria-live="polite">
        {caption}
      </p>
      <ul
        aria-label={t("heatmapLegend")}
        className="flex flex-wrap items-center gap-x-3 gap-y-1 text-micro text-muted-foreground"
      >
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="size-2.5 rounded-cell shadow-[inset_0_0_0_1px_var(--line-strong)]"
          />
          {t("heatmapNone")}
        </li>
        {bounds.map((upper, i) => (
          <li key={i} className="tabular flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-cell" style={heatFill(i + 1)} />
            {i === 0
              ? t("heatmapUpTo", { amount: compact(upper) })
              : t("heatmapRange", { from: compact(bounds[i - 1]!), to: compact(upper) })}
          </li>
        ))}
      </ul>
      {tip.open &&
        tip.content &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            style={{
              position: "fixed",
              top: tip.y,
              left: tip.x,
              zIndex: 60,
              pointerEvents: "none",
            }}
          >
            <ChartTooltipPanel
              title={tip.content.title}
              rows={tip.content.rows}
              onSize={tip.setSize}
            />
          </div>,
          document.body,
        )}
    </div>
  );
}
