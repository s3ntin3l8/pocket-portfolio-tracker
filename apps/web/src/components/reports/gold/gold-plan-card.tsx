"use client";

import { useTranslations } from "next-intl";
import type { GoldPlan } from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ReportDetailLink } from "@/components/reports/frame/report-detail";
import { marketLabel } from "@/lib/market-label";
import { maskContract } from "@/lib/reports/gold";
import { cn, formatMoney, formatQuantity } from "@/lib/utils";

/** Date-only keys are calendar dates, not instants: pin to UTC so they never shift a day. */
export function formatPlanDate(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/** The plan's heading: the financed weight ("Cicilan emas · 10 g"), so two plans on the same
 *  gold stay apart. */
export function usePlanTitle() {
  const t = useTranslations("GoldReport");
  return (plan: GoldPlan, locale: string) =>
    t("planTitle", { grams: formatQuantity(Number(plan.grams), "grams", locale) });
}

/** Dealer · contract (masked) · start date: the line under a plan's title. */
export function usePlanSubline() {
  const t = useTranslations("GoldReport");
  const tMarket = useTranslations("Market");
  return (plan: GoldPlan, locale: string, withStart = true) => {
    const contract = maskContract(plan.contractNo);
    const provider = plan.provider ? marketLabel(tMarket, plan.provider) : null;
    return [
      provider,
      contract ? t("contract", { no: contract }) : null,
      withStart ? t("started", { date: formatPlanDate(plan.startDate, locale) }) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  };
}

/**
 * A plan's status as a neutral badge (colour means gain or loss only). Overdue asks for action
 * (ink outline), a finished plan is a muted outline, and on track is the plain raised fill.
 */
export function PlanStatus({ plan }: { plan: GoldPlan }) {
  const t = useTranslations("GoldReport");
  const FINISHED = "border-line text-muted-foreground";
  const status = plan.closedAt
    ? { label: t("statusPaidOff"), variant: "outline" as const, className: FINISHED }
    : plan.completed
      ? { label: t("statusCompleted"), variant: "outline" as const, className: FINISHED }
      : plan.nextDue?.overdue
        ? { label: t("statusOverdue"), variant: "outline" as const, className: undefined }
        : { label: t("statusOnTrack"), variant: "default" as const, className: undefined };
  return (
    <Badge variant={status.variant} className={status.className}>
      {status.label}
    </Badge>
  );
}

export function PlanFact({
  label,
  value,
  muted,
}: {
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-body-sm text-muted-foreground">{label}</dt>
      <dd className={cn("tabular text-body font-medium", muted && "text-muted-foreground")}>
        {value}
      </dd>
    </div>
  );
}

/** The plan's gold at today's buyback price, or "—" when it cannot be converted. */
export function planValueText(plan: GoldPlan, displayCurrency: string, locale: string): string {
  return plan.fxMissing || plan.value === null
    ? "—"
    : formatMoney(Number(plan.value), displayCurrency, locale);
}

/**
 * One open purchase plan (cicilan) in the plan list. Every card has the same parts: title,
 * dealer, contract and start date; status; progress; four facts (financed gold, buyback value,
 * still owed, per month); the next installment; Schedule (the plan overlay, `?plan=`) and Pay off
 * early (`?payoff=`). Contract amounts are in the contract's currency; the buyback value is in
 * the display currency.
 */
export function GoldPlanCard({
  plan,
  displayCurrency,
  locale,
}: {
  plan: GoldPlan;
  displayCurrency: string;
  locale: string;
}) {
  const t = useTranslations("GoldReport");
  const title = usePlanTitle();
  const subline = usePlanSubline();
  const money = (v: string | number) => formatMoney(Number(v), plan.currency, locale);
  const total = Math.max(plan.tenorMonths, plan.schedule.length, 1);
  const pct = Math.min(100, Math.round((plan.paidCount / total) * 100));
  const overdue = plan.nextDue?.overdue === true;
  const progress = t("progress", { paid: plan.paidCount, total });

  return (
    <BentoBox title={title(plan, locale)} aside={<PlanStatus plan={plan} />} wrapTitle>
      <p className="-mt-2 text-body-sm text-muted-foreground">{subline(plan, locale)}</p>

      <div>
        <div className="flex items-baseline justify-between text-body-sm text-muted-foreground">
          <span>{progress}</span>
          <span className="tabular">{pct}%</span>
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={plan.paidCount}
          aria-label={progress}
          className="mt-1.5 h-1.5 overflow-hidden rounded-pill bg-muted"
        >
          <div className="h-full rounded-pill bg-foreground" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 @lg:grid-cols-4">
        <PlanFact
          label={t("planGrams")}
          value={formatQuantity(Number(plan.grams), "grams", locale)}
        />
        <PlanFact
          label={t("planValue")}
          value={planValueText(plan, displayCurrency, locale)}
          muted={plan.valuedAtCost}
        />
        <PlanFact label={t("planOutstanding")} value={money(plan.outstandingPrincipal)} />
        <PlanFact label={t("planMonthly")} value={money(plan.monthlyInstallment)} />
      </dl>
      {plan.valuedAtCost && (
        <p className="text-body-sm text-muted-foreground">{t("valuedAtCostNote")}</p>
      )}

      {plan.nextDue && (
        <p
          className={cn(
            "rounded-tile bg-muted px-3 py-2 text-body-sm",
            overdue && "shadow-[inset_0_0_0_1px_var(--line-strong)]",
          )}
        >
          <span className="font-medium">{overdue ? t("nextOverdue") : t("nextDue")}</span>{" "}
          {t("nextDueDetail", {
            n: plan.nextDue.n,
            date: formatPlanDate(plan.nextDue.dueDate, locale),
            amount: money(plan.nextDue.amount),
          })}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button asChild variant="outline">
          <ReportDetailLink param="plan" value={plan.loanId}>
            {t("scheduleAction")}
          </ReportDetailLink>
        </Button>
        {Number(plan.outstandingPrincipal) > 0 && (
          <Button asChild variant="outline">
            <ReportDetailLink param="payoff" value={plan.loanId}>
              {t("payoffAction")}
            </ReportDetailLink>
          </Button>
        )}
      </div>
    </BentoBox>
  );
}

/**
 * A finished plan (paid off early, or every installment paid) folded to one row: title, the
 * date it was paid off and the margin paid. The row opens the plan overlay, which has Undo
 * payoff.
 */
export function GoldPaidOffRow({ plan, locale }: { plan: GoldPlan; locale: string }) {
  const t = useTranslations("GoldReport");
  const title = usePlanTitle();
  const subline = usePlanSubline();
  return (
    <ReportDetailLink
      param="plan"
      value={plan.loanId}
      data-testid="gold-paid-off-row"
      className="grid min-h-hit min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-box border border-line px-3.5 py-3 text-body hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring tab:grid-cols-[minmax(0,1fr)_auto_auto_auto] tab:px-[1.125rem]"
    >
      <span className="min-w-0">
        <span className="block font-medium">{title(plan, locale)}</span>
        <span className="block text-body-sm text-muted-foreground">
          {subline(plan, locale, false)}
        </span>
      </span>
      <span className="col-start-1 text-body-sm tab:col-start-auto tab:text-right">
        <span className="block text-muted-foreground">
          {plan.closedAt ? t("statusPaidOff") : t("statusCompleted")}
        </span>
        <span className="tabular">
          {plan.closedAt
            ? formatPlanDate(plan.closedAt, locale)
            : formatPlanDate(
                plan.schedule[plan.schedule.length - 1]?.dueDate ?? plan.startDate,
                locale,
              )}
        </span>
      </span>
      <span className="col-start-1 text-body-sm tab:col-start-auto tab:text-right">
        <span className="block text-muted-foreground">{t("planMarginPaid")}</span>
        <span className="tabular">
          {formatMoney(Number(plan.paidMargin), plan.currency, locale)}
        </span>
      </span>
      {/* Pinned to its column at every width: an item with only a row pinned (`row-start-1`)
          is placed before the auto-placed ones, so at `tab:` it took the first, widest column
          and pushed the title right. */}
      <span
        data-slot="paid-off-status"
        className="col-start-2 row-start-1 justify-self-end tab:col-start-4"
      >
        <PlanStatus plan={plan} />
      </span>
    </ReportDetailLink>
  );
}
