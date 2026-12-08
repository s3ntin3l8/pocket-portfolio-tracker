"use client";

import { useTranslations } from "next-intl";
import type { UpcomingPayment } from "@portfolio/api-client";
import { InstrumentLogo } from "@/components/instrument-logo";
import type { ChartTooltipRow } from "@/components/ui/chart-tooltip-panel";
import { useChartTooltip } from "@/components/ui/use-chart-tooltip";
import { cn, formatMoney } from "@/lib/utils";

export type CalendarTooltipContent = { title: string; rows: ChartTooltipRow[] };
export type CalendarTooltip = ReturnType<typeof useChartTooltip<CalendarTooltipContent>>;

/** Best-available display label for a payment row — clean display name, falling back
 *  to the raw instrument name, then the bare ticker. */
function paymentLabel(payment: Pick<UpcomingPayment, "displayName" | "name" | "symbol">) {
  return payment.displayName ?? payment.name ?? payment.symbol ?? "—";
}

/**
 * Status dots on the neutral chart ramp, one step each, so the states stay apart without a hue
 * (DESIGN.md "The Two Jobs Rule": a payment is not a gain). Paid is full ink; the label beside
 * each dot carries the meaning.
 */
const STATUS_DOTS: Record<UpcomingPayment["status"], string> = {
  paid: "var(--chart-1)",
  announced: "var(--chart-2)",
  projected: "var(--chart-6)",
  scheduled: "var(--chart-3)",
  grown: "var(--chart-5)",
};

export type MonthBucket = {
  key: string;
  label: string;
  year: number;
  isFirstOfYear: boolean;
  payments: Map<string, UpcomingPayment[]>;
};

function MonthLogo({
  payments,
  locale,
  tip,
}: {
  payments: UpcomingPayment[];
  locale: string;
  tip: CalendarTooltip;
}) {
  const t = useTranslations("Income");
  const rep = payments[0];
  const label = paymentLabel(rep);

  const rows: ChartTooltipRow[] = [...payments]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((p) => {
      const dateStr = new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(new Date(`${p.date}T00:00:00Z`));
      const statusKey =
        `calendarLegend${p.status.charAt(0).toUpperCase() + p.status.slice(1)}` as const;
      return {
        label: `${dateStr} · ${t(statusKey)}`,
        value: formatMoney(Number(p.amount), p.currency, locale),
        dot: STATUS_DOTS[p.status],
      };
    });

  const listeners = tip.bind({ title: label, rows });

  return (
    <button
      type="button"
      {...listeners}
      className={cn(
        "inline-flex cursor-pointer items-center justify-center rounded-tile bg-muted transition-opacity",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
      )}
    >
      {/* The logo (or its monogram) is decoration; the button is named by the hidden text, so no
          `aria-label` contradicts the monogram a sighted user sees.
          Projected payments are not dimmed: the tooltip and the legend carry the state, and a
          dimmed monogram fails contrast. */}
      <span aria-hidden className="contents">
        <InstrumentLogo
          label={label}
          symbol={rep.symbol}
          market={rep.market}
          assetClass={rep.assetClass}
          className="!size-5 !rounded-tile"
        />
      </span>
      <span className="sr-only">{`${label} — ${t("calendarDayEvents", { count: payments.length })}`}</span>
    </button>
  );
}

export function IncomeCalendarMonthCell({
  month,
  monthIdx,
  locale,
  tip,
}: {
  month: MonthBucket;
  monthIdx: number;
  locale: string;
  tip: CalendarTooltip;
}) {
  return (
    <div className={cn("min-w-[58px] flex-1 text-center", monthIdx > 0 && "border-r border-line")}>
      <p className="text-micro font-semibold text-muted-foreground">
        {month.label}
        {month.isFirstOfYear && (
          <span className="text-muted-foreground"> &apos;{String(month.year).slice(2)}</span>
        )}
      </p>
      <div className="mt-1.5 flex flex-wrap justify-center gap-1">
        {[...month.payments.entries()].map(([instrumentId, payments]) => (
          <MonthLogo key={instrumentId} payments={payments} locale={locale} tip={tip} />
        ))}
      </div>
      {month.payments.size === 0 && <p className="mt-2.5 text-micro text-muted-foreground">—</p>}
    </div>
  );
}
