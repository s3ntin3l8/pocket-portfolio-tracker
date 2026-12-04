"use client";

import type { DetectedPlan, DriftRow } from "@portfolio/api-client";
import type { useTranslations } from "next-intl";
import { formatMoney, formatPercentPoints } from "@/lib/utils";
import { monogram } from "@/lib/brokerages";
import { StepHint } from "./step-hint";
import { DriftBadge } from "./drift-badge";
import { cadenceLabel, nextExecution, shortDate } from "./sparplan-utils";

/** A neutral tag beside a plan's name: micro label in an inset `line-strong` outline pill. */
export const PLAN_TAG =
  "shrink-0 rounded-pill px-2 text-micro font-semibold uppercase tracking-label text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]";

export function PlanRow({
  plan,
  driftRow,
  locale,
  t,
  td,
}: {
  plan: DetectedPlan;
  driftRow?: DriftRow;
  locale: string;
  t: ReturnType<typeof useTranslations>;
  td: ReturnType<typeof useTranslations>;
}) {
  const label = plan.name ?? plan.symbol ?? plan.instrumentId;
  const amount = formatMoney(Number(plan.currentAmountDisplay), plan.currency, locale);

  return (
    <div className="flex items-center gap-3">
      {/* Monogram in a raised-surface rounded square (DESIGN.md "Position row"), no tint. */}
      <span
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-tile bg-muted text-body-sm font-semibold text-foreground"
        aria-hidden
      >
        {monogram(label)}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 truncate text-body font-medium">{label}</span>
          <StepHint plan={plan} locale={locale} t={t} />
          {driftRow && <DriftBadge driftRow={driftRow} t={t} td={td} />}
          {plan.source === "heuristic" && <span className={PLAN_TAG}>{t("sourceHeuristic")}</span>}
        </div>
        <p className="mt-0.5 truncate text-body-sm text-muted-foreground">
          {cadenceLabel(plan.cadenceMonths, t)}
          {plan.status === "active" && (
            <>
              {" "}
              {" · "}
              {t("planNext", { date: shortDate(nextExecution(plan), locale) })}
            </>
          )}
        </p>
      </div>

      <div className="shrink-0 text-right">
        <p className="tabular text-body font-medium">{amount}</p>
        {driftRow ? (
          <p className="tabular mt-0.5 text-body-sm text-muted-foreground">
            {t("nowPct", { pct: formatPercentPoints(driftRow.actualPct, locale, 0) })}
          </p>
        ) : (
          plan.status === "stopped" && (
            <p className="mt-0.5 text-body-sm text-muted-foreground">{t("statusStopped")}</p>
          )
        )}
      </div>
    </div>
  );
}
