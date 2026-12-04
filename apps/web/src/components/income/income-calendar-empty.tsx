"use client";

import { BentoBox } from "@/components/holdings/bento-box";
import { useTranslations } from "next-intl";
import { CalendarClock } from "lucide-react";
import { EmptyState } from "@/components/empty-state";

/**
 * Empty-state card shown instead of the calendar grid when the user has no
 * upcoming/forecast payments at all. Distinct from "this month has no events"
 * (which still renders the grid — just with empty cells).
 */
export function IncomeCalendarEmpty() {
  const t = useTranslations("Income");
  return (
    <BentoBox title={t("calendarTitle")}>
      <p className="-mt-2 text-body-sm text-muted-foreground">{t("calendarSubtitle")}</p>
      <EmptyState
        icon={CalendarClock}
        title={t("calendarEmptyTitle")}
        description={t("calendarEmptyBody")}
      />
    </BentoBox>
  );
}
