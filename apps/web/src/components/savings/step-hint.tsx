"use client";

import { InfoTip } from "@/components/ui/tooltip";
import type { DetectedPlan } from "@portfolio/api-client";
import type { useTranslations } from "next-intl";
import { TrendingUp, TrendingDown } from "lucide-react";
import { formatMoney } from "@/lib/utils";

export function StepHint({
  plan,
  locale,
  t,
}: {
  plan: DetectedPlan;
  locale: string;
  t: ReturnType<typeof useTranslations>;
}) {
  if (plan.levels.length <= 1) return null;
  const prev = plan.levels[plan.levels.length - 2];
  const curr = plan.levels[plan.levels.length - 1];
  const isIncrease = Number(curr.amount) > Number(prev.amount);
  return (
    <InfoTip
      focusable
      label={t("stepSince", {
        from: formatMoney(Number(prev.amountDisplay), plan.currency, locale),
        to: formatMoney(Number(curr.amountDisplay), plan.currency, locale),
        date: curr.since.slice(0, 7),
      })}
    >
      {/* Muted: a change of the plan amount is not a gain or loss (DESIGN.md "The Two Jobs
          Rule"); the arrow's direction and the tip say which way it went. */}
      <span className="inline-flex shrink-0 items-center gap-0.5 text-muted-foreground">
        {isIncrease ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
      </span>
    </InfoTip>
  );
}
