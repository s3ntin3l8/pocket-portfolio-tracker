"use client";

import { useTranslations } from "next-intl";
import type { IncomeEvent, UpcomingPayment } from "@portfolio/api-client";
import { monogram } from "@/lib/brokerages";
import { cn } from "@/lib/utils";
import { upcomingKey } from "@/lib/reports/income";

/** Unified row type: historical events + upcoming payments merged into one table. */
export type IncomeEventRow = IncomeEvent & {
  status?: UpcomingPayment["status"];
  growthApplied?: number;
  assumesContributions?: boolean;
  perShare?: string;
  quantity?: string;
};

export type InstrumentGroup = {
  key: string;
  symbol: string;
  displayName: string | null;
  totalByCurrency: Record<string, number>;
  totalLabel: string;
  hasReceived: boolean;
  hasForecast: boolean;
  rows: IncomeEventRow[];
};

/**
 * Reference "Payments timeline" grid template — shared by the column header
 * (see {@link TimelineColumnHeader}) and every data row so columns line up.
 * Date | Instrument | Type | Shares | Per share | Amount.
 */
export const TIMELINE_GRID = "grid-cols-[76px_minmax(0,1.3fr)_minmax(0,0.9fr)_76px_92px_116px]";

/** Desktop-only column-header row for the payments timeline. */
export function TimelineColumnHeader() {
  const t = useTranslations("Income");
  return (
    <div
      className={cn(
        "hidden gap-3.5 border-b border-line px-0.5 py-2.5 text-body-sm font-semibold uppercase tracking-label text-muted-foreground sm:grid",
        TIMELINE_GRID,
      )}
    >
      <div>{t("date")}</div>
      <div>{t("instrument")}</div>
      <div>{t("type")}</div>
      <div className="text-right">{t("shares")}</div>
      <div className="text-right">{t("perShare")}</div>
      <div className="text-right">{t("amount")}</div>
    </div>
  );
}

/** 36×36 monogram in a raised-surface rounded square (DESIGN.md: neutral, no tint), with a
 *  dashed outline instead of the fill for a forecast row. */
export function TimelineBadge({ label, forecast }: { label: string; forecast: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-tile text-micro font-semibold text-foreground",
        forecast ? "border-[1.5px] border-dashed border-line-strong" : "bg-muted",
      )}
      aria-hidden
    >
      {monogram(label)}
    </span>
  );
}

/** The search param of the Income report's payment overlay. */
export const PAY_PARAM = "pay";

/** The `?pay=` key of a timeline row: its transaction id when received, its upcoming key when
 *  forecast; null for a received row with no transaction behind it. */
export function payKeyOf(e: IncomeEventRow): string | null {
  if (e.status)
    return e.instrumentId ? upcomingKey({ instrumentId: e.instrumentId, date: e.date }) : null;
  return e.transactionId ?? null;
}
