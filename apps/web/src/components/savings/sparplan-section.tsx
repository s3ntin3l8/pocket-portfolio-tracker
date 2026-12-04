"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronRight, Target } from "lucide-react";
import { BentoBox } from "@/components/holdings/bento-box";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/utils";
import {
  SparplanTargetEditor,
  type TargetSleeve,
} from "@/components/savings/sparplan-target-editor";
import type { Props } from "./sparplan-types";
import { nextExecution, shortDate } from "./sparplan-utils";
import { PlanRow } from "./plan-row";
import { AllocationSection, SEG_COLORS } from "./allocation-section";

export function SparplanSection({
  data,
  currency,
  locale,
  portfolioId,
  drift,
  contributionSplit,
}: Props) {
  const t = useTranslations("Savings");
  const td = useTranslations("DriftBadge");
  const [targetsOpen, setTargetsOpen] = useState(false);

  if (data.plans.length === 0) {
    return null;
  }

  const activePlans = data.plans.filter((p) => p.status === "active");
  const stoppedPlans = data.plans.filter((p) => p.status === "stopped");

  const driftByKey = new Map(drift?.map((d) => [d.key, d]) ?? []);
  const nameByKey = new Map(
    data.plans.map((p) => [p.instrumentId, p.name ?? p.symbol ?? p.instrumentId]),
  );

  const orderedKeys = [
    ...activePlans.map((p) => p.instrumentId),
    ...(drift ?? [])
      .map((d) => d.key)
      .filter((k) => !activePlans.some((p) => p.instrumentId === k)),
  ];
  const colorByKey = new Map(orderedKeys.map((k, i) => [k, SEG_COLORS[i % SEG_COLORS.length]]));

  const targetSleeves: TargetSleeve[] = (activePlans.length > 0 ? activePlans : data.plans).map(
    (p) => ({
      key: p.instrumentId,
      name: p.symbol ?? p.name ?? p.instrumentId,
      color: colorByKey.get(p.instrumentId) ?? SEG_COLORS[0],
    }),
  );

  const monthlyTotal = formatMoney(Number(data.activeMonthlyTotalDisplay), currency, locale);
  const nextDue =
    activePlans.length > 0
      ? activePlans.map(nextExecution).reduce((min, d) => (d < min ? d : min))
      : null;

  return (
    <BentoBox
      title={t("sparplanTitle")}
      aside={
        activePlans.length > 0 && (
          // A count, not a status: neutral (DESIGN.md "The Two Jobs Rule").
          <span className="tabular shrink-0 text-body-sm text-muted-foreground">
            {t("activeCount", { count: activePlans.length })}
          </span>
        )
      }
    >
      {(data.activePlanCount > 0 || portfolioId) && (
        <div className="-mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {data.activePlanCount > 0 && (
            <p className="min-w-0 text-body-sm text-muted-foreground">
              {t("planTotalMonthly", { amount: monthlyTotal })}
              {nextDue && (
                <>
                  {" "}
                  {" · "}
                  {t("planNext", { date: shortDate(nextDue, locale) })}
                </>
              )}
            </p>
          )}
          {portfolioId && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setTargetsOpen((v) => !v)}
              aria-expanded={targetsOpen}
              className="ml-auto"
            >
              <Target aria-hidden />
              {t("setTargets")}
            </Button>
          )}
        </div>
      )}

      {portfolioId && targetsOpen && (
        <div>
          <SparplanTargetEditor
            portfolioId={portfolioId}
            sleeves={targetSleeves}
            onClose={() => setTargetsOpen(false)}
          />
        </div>
      )}

      {activePlans.length > 0 && (
        <div className="space-y-3">
          {activePlans.map((plan) => (
            <PlanRow
              key={`${plan.instrumentId}-${plan.firstExecution}`}
              plan={plan}
              driftRow={driftByKey.get(plan.instrumentId)}
              locale={locale}
              t={t}
              td={td}
            />
          ))}
        </div>
      )}

      {stoppedPlans.length > 0 && (
        <details className="group">
          <summary className="flex min-h-hit cursor-pointer select-none items-center gap-1 text-body-sm text-muted-foreground hover:text-foreground">
            <ChevronRight
              aria-hidden
              className="size-4 transition-transform group-open:rotate-90"
            />
            {t("stoppedPlans", { count: stoppedPlans.length })}
          </summary>
          <div className="mt-3 space-y-3">
            {stoppedPlans.map((plan) => (
              <PlanRow
                key={`${plan.instrumentId}-${plan.firstExecution}`}
                plan={plan}
                driftRow={driftByKey.get(plan.instrumentId)}
                locale={locale}
                t={t}
                td={td}
              />
            ))}
          </div>
        </details>
      )}

      {drift && drift.length > 0 && (
        <AllocationSection
          drift={drift}
          contributionSplit={contributionSplit}
          nameByKey={nameByKey}
          colorByKey={colorByKey}
          monthlyTotalLabel={monthlyTotal}
          currency={currency}
          locale={locale}
          t={t}
        />
      )}
    </BentoBox>
  );
}
