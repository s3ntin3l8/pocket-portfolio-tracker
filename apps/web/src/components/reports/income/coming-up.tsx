"use client";

import { useLocale, useTranslations } from "next-intl";
import { ChevronRight } from "lucide-react";
import type { UpcomingPayment } from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { InstrumentLogo } from "@/components/instrument-logo";
import { PaymentStateLegend, STATE_SWATCH } from "@/components/income/income-calendar";
import { PAY_PARAM } from "@/components/income/timeline-shared";
import { ReportDetailLink } from "@/components/reports/frame/report-detail";
import {
  STATE_LABEL_KEY,
  paymentState,
  upcomingKey,
  type PaymentState,
} from "@/lib/reports/income";
import { cn, formatMoney } from "@/lib/utils";

/** The id of the payment calendar inside the lead box ("All in the calendar" jumps there). */
export const CALENDAR_ID = "income-calendar";

/**
 * "Coming up" (STRUCTURE-reports round 8): the next five payments, earliest first. Each row is
 * the date, logo and symbol, the amount in its own currency and the calendar's state (a neutral
 * swatch and the word), and opens the payment overlay (`?pay=c-…`). No new data: the rows are
 * the calendar's own first payments.
 */
export function ComingUpBox({
  payments,
  className,
}: {
  /** Already picked and ordered (`comingUp`). */
  payments: UpcomingPayment[];
  className?: string;
}) {
  const t = useTranslations("Income");
  const locale = useLocale();
  const dayFmt = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const states = [...new Set(payments.map((p) => paymentState(p.status)))] as PaymentState[];

  return (
    <BentoBox title={t("comingUpTitle")} tone="side" wrapTitle className={className}>
      <p className="-mt-2 text-body-sm text-muted-foreground">
        {t("comingUpSubtitle", { count: payments.length })}
      </p>
      {payments.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">{t("comingUpNone")}</p>
      ) : (
        <>
          <PaymentStateLegend states={states} />
          <ul className="grid">
            {payments.map((p) => {
              const state = paymentState(p.status);
              return (
                <li key={upcomingKey(p)} className="border-t border-line first:border-t-0">
                  <ReportDetailLink
                    param={PAY_PARAM}
                    value={upcomingKey(p)}
                    aria-label={t("comingUpOpen", {
                      symbol: p.symbol,
                      date: dayFmt.format(new Date(`${p.date}T00:00:00Z`)),
                    })}
                    className="flex min-h-11 min-w-0 items-center gap-2.5 py-1.5 transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="tabular w-12 shrink-0 text-body-sm text-muted-foreground">
                      {dayFmt.format(new Date(`${p.date}T00:00:00Z`))}
                    </span>
                    <InstrumentLogo
                      label={p.displayName ?? p.name ?? p.symbol}
                      symbol={p.symbol}
                      market={p.market}
                      assetClass={p.assetClass}
                      className="!size-6 !rounded-tile"
                    />
                    <span className="min-w-0 flex-1 truncate text-body-sm font-medium">
                      {p.symbol}
                    </span>
                    <span className="grid shrink-0 justify-items-end">
                      <span className="tabular text-body-sm font-medium">
                        {formatMoney(Number(p.amount), p.currency, locale)}
                      </span>
                      <span className="flex items-center gap-1 text-micro text-muted-foreground">
                        <span
                          aria-hidden
                          className={cn("size-2 rounded-cell", STATE_SWATCH[state])}
                        />
                        {t(STATE_LABEL_KEY[state])}
                      </span>
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </ReportDetailLink>
                </li>
              );
            })}
          </ul>
          <a
            href={`#${CALENDAR_ID}`}
            className="inline-flex min-h-11 items-center self-start text-body-sm font-medium underline underline-offset-4"
          >
            {t("comingUpAll")}
          </a>
        </>
      )}
    </BentoBox>
  );
}
