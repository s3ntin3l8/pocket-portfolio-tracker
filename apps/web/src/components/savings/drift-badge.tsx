"use client";

import type { DriftRow } from "@portfolio/api-client";
import { useLocale, type useTranslations } from "next-intl";
import { formatFixed, formatPercentPoints } from "@/lib/utils";

export function DriftBadge({
  driftRow,
  t,
  td,
}: {
  driftRow: DriftRow;
  t: ReturnType<typeof useTranslations>;
  td: ReturnType<typeof useTranslations>;
}) {
  const locale = useLocale();
  const { driftPct, status } = driftRow;
  const absPct = formatFixed(Math.abs(driftPct), locale, 1);
  const label =
    status === "on_target" ? t("driftOnTarget") : formatPercentPoints(driftPct, locale, 1, "pp");
  return (
    // Neutral: drift from a target is not a gain or loss (DESIGN.md "The Two Jobs Rule"); the
    // signed figure and the screen-reader text say which way it drifts.
    <span className="tabular shrink-0 rounded-pill px-2 text-micro font-semibold text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
      {label}
      {status !== "on_target" && (
        <span className="sr-only">
          {status === "over" ? td("over", { pct: absPct }) : td("under", { pct: absPct })}
        </span>
      )}
    </span>
  );
}
