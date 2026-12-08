"use client";

import { useTranslations } from "next-intl";

/**
 * Received / Projected / Forecast key. Received income is money earned, so green; this year's
 * projection is the same green, hatched; next year's forecast is neutral (report colour rule).
 */
export function IncomeBarChartLegend() {
  const t = useTranslations("Income");
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-micro font-medium text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="size-2.5 rounded-cell bg-success" />
        {t("tooltipReceived")}
      </span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="size-2.5 rounded-cell bg-success/20"
          style={{
            backgroundImage:
              "repeating-linear-gradient(45deg, var(--color-success) 0 1.5px, transparent 1.5px 4px)",
          }}
        />
        {t("tooltipProjected")}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="size-2.5 rounded-cell bg-foreground/25" />
        {t("tooltipForecast")}
      </span>
    </div>
  );
}
