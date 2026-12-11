"use client";

import { useMemo, useRef, useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { useTranslations, useLocale } from "next-intl";
import type { UpcomingPayment } from "@portfolio/api-client";
import { ChartTooltipPanel } from "@/components/ui/chart-tooltip-panel";
import { InstrumentLogo } from "@/components/instrument-logo";
import { STATE_LABEL_KEY, paymentState, type PaymentState } from "@/lib/reports/income";
import { formatMoney } from "@/lib/utils";
import { useChartTooltip } from "@/components/ui/use-chart-tooltip";
import {
  IncomeCalendarMonthCell,
  type MonthBucket,
  type CalendarTooltipContent,
} from "./income-calendar-month-cell";

/** The neutral swatch of a calendar state: nothing in the calendar is paid yet, so no state is
 *  green (report colour rule); the word beside the swatch carries the meaning. */
export const STATE_SWATCH: Record<PaymentState, string> = {
  announced: "bg-foreground/60",
  scheduled: "bg-foreground/40",
  projected: "bg-foreground/24",
};

/** The calendar's legend: one neutral swatch per state the payments carry. */
export function PaymentStateLegend({ states }: { states: PaymentState[] }) {
  const t = useTranslations("Income");
  return (
    <ul className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-micro font-medium text-muted-foreground">
      {states.map((s) => (
        <li key={s} className="flex items-center gap-1.5">
          <span aria-hidden className={`size-2.5 rounded-cell ${STATE_SWATCH[s]}`} />
          {t(STATE_LABEL_KEY[s])}
        </li>
      ))}
    </ul>
  );
}

/**
 * Rolling 12-month payment calendar, drawn inside the Income report's lead box (under the
 * per-year chart). From 760px all 12 months sit in one row (scrolling sideways with a fade when
 * too narrow); on phones it is a vertical month list with each payment's amount and the month's
 * total (STRUCTURE-reports "Calendar on phones": no sideways scroll).
 */
export function IncomeCalendar({ upcoming }: { upcoming: UpcomingPayment[] }) {
  const t = useTranslations("Income");
  const locale = useLocale();
  const tip = useChartTooltip<CalendarTooltipContent>();

  const { months, droppedCount } = useMemo<{ months: MonthBucket[]; droppedCount: number }>(() => {
    const now = new Date();
    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth();
    const monthFmt = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });

    // Build 12 rolling buckets.
    const months: MonthBucket[] = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(Date.UTC(currentYear, currentMonth + i, 1));
      const year = d.getUTCFullYear();
      const monthIdx = d.getUTCMonth();
      const key = `${year}-${String(monthIdx + 1).padStart(2, "0")}`;
      months.push({
        key,
        label: monthFmt.format(d),
        year,
        isFirstOfYear: monthIdx === 0,
        payments: new Map(),
      });
    }

    // Dispatch upcoming payments into their matching bucket, grouped by instrument.
    let droppedCount = 0;
    for (const p of upcoming) {
      const [y, m] = p.date.split("-").map(Number);
      const key = `${y}-${String(m).padStart(2, "0")}`;
      const bucket = months.find((b) => b.key === key);
      if (!bucket) {
        droppedCount++;
        continue;
      }
      const existing = bucket.payments.get(p.instrumentId) ?? [];
      existing.push(p);
      bucket.payments.set(p.instrumentId, existing);
    }

    return { months, droppedCount };
  }, [upcoming, locale]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [hasOverflow, setHasOverflow] = useState(false);

  const checkOverflow = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setHasOverflow(el.scrollWidth > el.clientWidth + 1);
  }, []);

  useEffect(() => {
    checkOverflow();
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(checkOverflow);
    ro.observe(el);
    return () => ro.disconnect();
  }, [checkOverflow, upcoming]);

  return (
    <div className="grid min-w-0 gap-3">
      {/* ── Phones: a vertical month list ── */}
      <MonthList months={months} locale={locale} />

      {/* ── From 760px: the 12-month horizontal strip ── */}
      <div className="relative hidden tab:block">
        {/* Gradient fade on the right edge — hints at scrollable overflow.
            pointer-events-none so it doesn't intercept clicks/scrolls.
            Only rendered when the strip actually overflows. */}
        {hasOverflow && (
          <div
            className="pointer-events-none absolute right-0 top-0 bottom-0 z-10 w-8
                       bg-gradient-to-l from-card to-transparent"
            aria-hidden
          />
        )}
        <div ref={scrollRef} className="flex overflow-x-auto scrollbar-none">
          {months.map((m, i) => (
            <IncomeCalendarMonthCell key={m.key} month={m} monthIdx={i} locale={locale} tip={tip} />
          ))}
        </div>
      </div>

      {/* ── Footer: nothing here is paid yet, plus the truncation hint ── */}
      <p className="text-body-sm text-muted-foreground">
        {t("calendarNotPaid")}
        {droppedCount > 0 && <> {t("calendarMoreAfter", { count: droppedCount })}</>}
      </p>

      {/* ── Tooltip portal ── */}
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

/** The phone calendar: one row per month with a payment, each payment as logo, symbol and
 *  amount, and the month's total per currency. Empty months are left out. */
function MonthList({ months, locale }: { months: MonthBucket[]; locale: string }) {
  const t = useTranslations("Income");
  const dayFmt = new Intl.DateTimeFormat(locale, { day: "numeric", timeZone: "UTC" });
  const withPayments = months.filter((m) => m.payments.size > 0);
  if (withPayments.length === 0) return null;
  return (
    <ul className="grid tab:hidden" aria-label={t("calendarTitle")}>
      {withPayments.map((m) => {
        const payments = [...m.payments.values()]
          .flat()
          .sort((a, b) => a.date.localeCompare(b.date));
        const totals = new Map<string, number>();
        for (const p of payments)
          totals.set(p.currency, (totals.get(p.currency) ?? 0) + Number(p.amount));
        return (
          <li
            key={m.key}
            className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-3 border-t border-line py-2.5 first:border-t-0"
          >
            <span className="text-body-sm font-medium">
              {m.label}
              {m.isFirstOfYear || m === withPayments[0] ? (
                <span className="tabular block text-micro text-muted-foreground">{m.year}</span>
              ) : null}
            </span>
            <div className="grid min-w-0 gap-1.5">
              {payments.map((p) => (
                <div
                  key={`${p.instrumentId}-${p.date}`}
                  className="flex min-w-0 items-center gap-2"
                >
                  <InstrumentLogo
                    label={p.displayName ?? p.name ?? p.symbol}
                    symbol={p.symbol}
                    market={p.market}
                    assetClass={p.assetClass}
                    className="!size-5 !rounded-tile"
                  />
                  <span className="tabular w-5 shrink-0 text-micro text-muted-foreground">
                    {dayFmt.format(new Date(`${p.date}T00:00:00Z`))}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-body-sm font-medium">
                    {p.symbol}
                  </span>
                  <span
                    aria-hidden
                    className={`size-2 shrink-0 rounded-cell ${STATE_SWATCH[paymentState(p.status)]}`}
                  />
                  <span className="tabular shrink-0 text-body-sm">
                    {formatMoney(Number(p.amount), p.currency, locale)}
                  </span>
                </div>
              ))}
              {payments.length > 1 && (
                <span className="tabular text-right text-micro text-muted-foreground">
                  {t("calendarMonthTotal", {
                    total: [...totals.entries()]
                      .map(([c, v]) => formatMoney(v, c, locale))
                      .join(" · "),
                  })}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
