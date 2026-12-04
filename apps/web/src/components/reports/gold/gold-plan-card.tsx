import { useTranslations } from "next-intl";
import type { GoldPlan } from "@portfolio/api-client";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TABLE_VALUE,
} from "@/components/ui/table";
import { formatMoney, formatQuantity } from "@/lib/utils";
import { GoldInstallmentMenu } from "./gold-installment-menu";
import { GoldPlanActions } from "./gold-plan-actions";

function formatDate(date: string, locale: string): string {
  // Date-only keys are calendar dates, not instants: pin to UTC so they never shift a day.
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

function Fact({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-body-sm text-muted-foreground">{label}</dt>
      <dd
        className={`tabular truncate text-body font-medium ${muted ? "text-muted-foreground" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * One financed gold-purchase (cicilan) plan: progress through the installments, what is
 * still owed, the next installment, the gold's current buyback value, and the full schedule
 * (a native `<details>`, so it stays a server component). Contract amounts are in the
 * contract's own currency; the buyback value is in the display currency.
 */
export function GoldPlanCard({
  plan,
  title,
  displayCurrency,
  locale,
}: {
  plan: GoldPlan;
  /** The gold's name (from its holding); falls back to the contract number. */
  title: string | null;
  displayCurrency: string;
  locale: string;
}) {
  const t = useTranslations("GoldReport");
  const money = (v: string | number) => formatMoney(Number(v), plan.currency, locale);
  const total = Math.max(plan.tenorMonths, plan.schedule.length, 1);
  const pct = Math.min(100, Math.round((plan.paidCount / total) * 100));
  const overdue = plan.nextDue?.overdue === true;

  // Status is a fact, not a gain or loss: a neutral badge (colour means gain or loss only).
  // Three looks without a hue: overdue asks for action (ink outline), a finished plan (paid
  // off, completed) is a muted outline, and on track is the plain raised fill.
  const FINISHED = "border-line text-muted-foreground";
  const status = plan.closedAt
    ? { label: t("statusPaidOff"), variant: "outline" as const, className: FINISHED }
    : plan.completed
      ? { label: t("statusCompleted"), variant: "outline" as const, className: FINISHED }
      : overdue
        ? { label: t("statusOverdue"), variant: "outline" as const, className: undefined }
        : { label: t("statusOnTrack"), variant: "default" as const, className: undefined };

  const valueText =
    plan.fxMissing || plan.value === null
      ? "—"
      : formatMoney(Number(plan.value), displayCurrency, locale);

  return (
    <Card className="p-3.5 tab:p-[1.125rem]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-body font-medium">
              {title ?? plan.contractNo ?? t("planFallbackTitle")}
            </h3>
            <p className="text-body-sm text-muted-foreground">
              {[plan.provider, plan.contractNo].filter(Boolean).join(" · ")}
              {plan.provider || plan.contractNo ? " · " : ""}
              {t("started", { date: formatDate(plan.startDate, locale) })}
            </p>
          </div>
          <Badge variant={status.variant} className={status.className}>
            {status.label}
          </Badge>
        </div>

        <div>
          <div className="flex items-baseline justify-between text-body-sm text-muted-foreground">
            <span>{t("progress", { paid: plan.paidCount, total })}</span>
            <span className="tabular">{pct}%</span>
          </div>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={plan.paidCount}
            aria-label={t("progress", { paid: plan.paidCount, total })}
            className="mt-1.5 h-1.5 overflow-hidden rounded-pill bg-muted"
          >
            <div className="h-full rounded-pill bg-foreground" style={{ width: `${pct}%` }} />
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 @lg:grid-cols-4">
          <Fact
            label={t("planGrams")}
            value={formatQuantity(Number(plan.grams), "grams", locale)}
          />
          <Fact label={t("planValue")} value={valueText} muted={plan.valuedAtCost} />
          <Fact label={t("planOutstanding")} value={money(plan.outstandingPrincipal)} />
          <Fact label={t("planMonthly")} value={money(plan.monthlyInstallment)} />
          <Fact
            label={t("planPaid")}
            value={money(Number(plan.paidPrincipal) + Number(plan.paidMargin))}
          />
          <Fact label={t("planPurchase")} value={money(plan.purchasePrice)} />
          <Fact label={t("planDown")} value={money(plan.downPayment)} />
          <Fact label={t("planMargin")} value={money(plan.marginTotal)} />
        </dl>
        {plan.valuedAtCost && (
          <p className="text-body-sm text-muted-foreground">{t("valuedAtCostNote")}</p>
        )}

        {plan.nextDue && (
          <p
            className={`rounded-tile bg-muted px-3 py-2 text-body-sm ${
              overdue ? "shadow-[inset_0_0_0_1px_var(--line-strong)]" : ""
            }`}
          >
            <span className="font-medium">{overdue ? t("nextOverdue") : t("nextDue")}</span>{" "}
            {t("nextDueDetail", {
              n: plan.nextDue.n,
              date: formatDate(plan.nextDue.dueDate, locale),
              amount: money(plan.nextDue.amount),
            })}
          </p>
        )}

        {plan.schedule.some((r) => r.skipped) && (
          <p className="text-body-sm text-muted-foreground">{t("skippedNote")}</p>
        )}

        <GoldPlanActions
          portfolioId={plan.portfolioId}
          loanId={plan.loanId}
          currency={plan.currency}
          outstanding={plan.outstandingPrincipal}
          closedAt={plan.closedAt}
          completed={plan.completed}
        />

        {plan.schedule.length > 0 && (
          <details className="group">
            <summary className="flex min-h-hit cursor-pointer items-center text-body-sm font-semibold uppercase tracking-label text-foreground">
              {t("scheduleToggle")}
            </summary>
            <div className="mt-2 overflow-x-auto">
              <Table caption={t("plansTitle")}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("colNumber")}</TableHead>
                    <TableHead>{t("colDue")}</TableHead>
                    <TableHead className="text-right">{t("colPrincipal")}</TableHead>
                    <TableHead className="text-right">{t("colMargin")}</TableHead>
                    <TableHead className="text-right">{t("colTotal")}</TableHead>
                    <TableHead>{t("colStatus")}</TableHead>
                    <TableHead className="w-10">
                      <span className="sr-only">{t("colActions")}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {plan.schedule.map((r) => (
                    <TableRow key={r.n}>
                      <TableCell className="tabular">{r.n}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDate(r.dueDate, locale)}
                      </TableCell>
                      <TableCell className={TABLE_VALUE}>{money(r.pokok)}</TableCell>
                      <TableCell className={TABLE_VALUE}>{money(r.sewaModal)}</TableCell>
                      <TableCell className={TABLE_VALUE}>{money(r.angsuran)}</TableCell>
                      <TableCell>
                        <Badge variant={r.overdue && !r.paid && !r.closed ? "outline" : "default"}>
                          {r.paid
                            ? t("rowPaid")
                            : r.closed
                              ? t("rowClosed")
                              : r.skipped
                                ? t("rowSkipped")
                                : r.overdue
                                  ? t("rowOverdue")
                                  : t("rowUpcoming")}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {!r.paid && !r.closed && (
                          <GoldInstallmentMenu
                            portfolioId={plan.portfolioId}
                            loanId={plan.loanId}
                            n={r.n}
                            skipped={r.skipped}
                          />
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </details>
        )}
      </div>
    </Card>
  );
}
