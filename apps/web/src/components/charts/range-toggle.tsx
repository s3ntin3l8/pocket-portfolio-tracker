"use client";

import { useTranslations } from "next-intl";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/**
 * Snapshot-history ranges. `1d`/`7d` read the timestamped intraday table (see
 * net-worth-history-chart.tsx); the rest are understood by the API's `rangeStart`
 * (+ `all` → full) against the day-grained daily-snapshot table.
 */
export const RANGES = ["1d", "7d", "1m", "3m", "ytd", "1y", "all"] as const;
export type ChartRange = (typeof RANGES)[number];

export function RangeToggle({
  value,
  onChange,
  disabled,
  ranges = RANGES,
}: {
  value: ChartRange;
  onChange: (range: ChartRange) => void;
  disabled?: boolean;
  /** Subset of ranges to render as chips (e.g. the hero card only shows 1D/7D/1M/1Y/ALL). */
  ranges?: readonly ChartRange[];
}) {
  const t = useTranslations("Chart.range");
  // The shared segmented switch (ui/toggle-group): 44px pills, the active one an ink pill.
  return (
    <ToggleGroup value={value} onValueChange={onChange} disabled={disabled} aria-label={t("label")}>
      {ranges.map((r) => (
        <ToggleGroupItem key={r} value={r} className="px-3">
          {t(r)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
