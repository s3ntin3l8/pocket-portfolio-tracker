"use client";

import { useTranslations } from "next-intl";

/**
 * Received / Projected / Forecast key, a row under the box heading (beside it there is no room
 * on a phone). Ink swatches: received income is not a gain (DESIGN.md "The Two Jobs Rule").
 */
export function IncomeBarChartLegend() {
  const t = useTranslations("Income");
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-micro font-medium text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="size-2.5 rounded-cell bg-primary" />
        {t("tooltipReceived")}
      </span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="size-2.5 rounded-cell bg-primary/25"
          style={{
            backgroundImage:
              "repeating-linear-gradient(45deg, var(--color-primary) 0 1.5px, transparent 1.5px 4px)",
          }}
        />
        {t("tooltipProjected")}
      </span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="size-2.5 rounded-cell border border-dashed border-primary bg-primary/10"
        />
        {t("tooltipForecast")}
      </span>
    </div>
  );
}
