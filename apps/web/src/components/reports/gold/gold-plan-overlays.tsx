"use client";

import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { GoldPlan, GoldPlanScheduleRow } from "@portfolio/api-client";
import { useRouter } from "@/i18n/navigation";
import { useApiClient } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Spinner } from "@/components/ui/spinner";
import { showSaveToast } from "@/components/ui/save-toast";
import {
  ReportDetailLink,
  ReportDetailOverlay,
  useReportDetail,
  refreshFromDetail,
} from "@/components/reports/frame/report-detail";
import { stripTrailingDot } from "@/lib/number-format";
import { isPlanFinished, openMargin, scheduleView, type FoldedRun } from "@/lib/reports/gold";
import { marketLabel } from "@/lib/market-label";
import { cn, formatMoney, formatQuantity } from "@/lib/utils";
import { GoldInstallmentMenu } from "./gold-installment-menu";
import { goldErrorMessage } from "./gold-errors";
import {
  PlanFact,
  formatPlanDate,
  planValueText,
  usePlanSubline,
  usePlanTitle,
} from "./gold-plan-card";

const NOTE = "rounded-box bg-muted px-3.5 py-3 text-body-sm text-muted-foreground";

/** The caller's "today" as a `YYYY-MM-DD` key in the browser's own calendar. */
function todayKey(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function KeyValues({ rows }: { rows: [string, ReactNode, ReactNode?][] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-body">
      {rows.map(([k, v, sub]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">
            {k}
            {sub ? <span className="block text-body-sm">{sub}</span> : null}
          </dt>
          <dd className="tabular text-right font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function rowStatus(r: GoldPlanScheduleRow, nextN: number | null, t: (k: string) => string) {
  if (r.skipped) return t("rowSkipped");
  if (r.overdue) return t("rowOverdue");
  if (r.n === nextN) return t("rowNext");
  return t("rowUpcoming");
}

/** One folded run (all paid installments, or all settled by the payoff): a disclosure whose
 *  summary is the range, the dates and the sum, and whose body lists the rows. */
function FoldedRow({ run, plan, locale }: { run: FoldedRun; plan: GoldPlan; locale: string }) {
  const t = useTranslations("GoldReport");
  const money = (v: string) => formatMoney(Number(v), plan.currency, locale);
  // A range only when the run is contiguous: a repayment linked to a later installment can leave
  // earlier ones open, and "#1–4" would then claim installments that were not paid.
  const contiguous = run.to.n - run.from.n + 1 === run.count;
  const range =
    run.count === 1
      ? `#${run.from.n}`
      : contiguous
        ? `#${run.from.n}–${run.to.n}`
        : t("installmentCount", { count: run.count });
  const dates =
    run.kind === "closed" && plan.closedAt
      ? t("closedOn", { date: formatPlanDate(plan.closedAt, locale) })
      : run.count === 1
        ? formatPlanDate(run.from.dueDate, locale)
        : t("dateRange", {
            from: formatPlanDate(run.from.dueDate, locale),
            to: formatPlanDate(run.to.dueDate, locale),
          });
  return (
    <li className="border-t border-line first:border-t-0">
      <details className="collapsible group" data-testid={`gold-run-${run.kind}`}>
        <summary className="grid min-h-hit cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 text-body">
          <span className="min-w-0">
            <span className="tabular font-medium">{range}</span>{" "}
            <span className="text-muted-foreground">{dates}</span>
          </span>
          <span className="flex items-center gap-2">
            <Badge variant="outline" className="border-line text-muted-foreground">
              {run.kind === "paid" ? t("rowPaid") : t("rowClosed")}
            </Badge>
          </span>
        </summary>
        <ul className="mb-2 grid gap-1 border-l border-line pl-3">
          {run.rows.map((r) => (
            <li
              key={r.n}
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 text-body-sm text-muted-foreground"
            >
              <span>
                <span className="tabular">#{r.n}</span> · {formatPlanDate(r.dueDate, locale)}
              </span>
              <span className="tabular">{money(r.angsuran)}</span>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

/** The installment schedule: paid installments folded into one row, then each open installment
 *  (two lines: number and date, principal and margin) with its amount, status and ⋯ menu. */
function PlanSchedule({ plan, locale }: { plan: GoldPlan; locale: string }) {
  const t = useTranslations("GoldReport");
  const money = (v: string) => formatMoney(Number(v), plan.currency, locale);
  const view = scheduleView(plan.schedule);
  const nextN = plan.nextDue?.n ?? null;
  const editable = plan.closedAt === null;
  return (
    <section aria-labelledby={`schedule-${plan.loanId}`} className="grid gap-2">
      <h3
        id={`schedule-${plan.loanId}`}
        className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground"
      >
        {t("scheduleHeading", { count: plan.schedule.length })}
      </h3>
      <ul className="grid" data-testid="gold-schedule">
        {view.paid && <FoldedRow run={view.paid} plan={plan} locale={locale} />}
        {view.closed && <FoldedRow run={view.closed} plan={plan} locale={locale} />}
        {view.open.map((r) => (
          <li
            key={r.n}
            data-testid="gold-schedule-row"
            className="grid min-h-hit grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 border-t border-line py-1.5 first:border-t-0"
          >
            <span className="min-w-0">
              <span className="block text-body">
                <span className="tabular font-medium">#{r.n}</span>{" "}
                {formatPlanDate(r.dueDate, locale)}
              </span>
              <span className="block text-body-sm text-muted-foreground">
                {t("rowSplit", { principal: money(r.pokok), margin: money(r.sewaModal) })}
              </span>
            </span>
            <span className="grid justify-items-end gap-0.5">
              <span className="tabular text-body">{money(r.angsuran)}</span>
              <Badge
                variant={r.overdue || r.n === nextN ? "outline" : "default"}
                className={cn(r.skipped && "border-line text-muted-foreground")}
              >
                {rowStatus(r, nextN, t)}
              </Badge>
            </span>
            {editable ? (
              <GoldInstallmentMenu
                portfolioId={plan.portfolioId}
                loanId={plan.loanId}
                n={r.n}
                skipped={r.skipped}
              />
            ) : (
              <span />
            )}
          </li>
        ))}
      </ul>
      {plan.schedule.some((r) => r.skipped) && (
        <p className="text-body-sm text-muted-foreground">{t("skippedNote")}</p>
      )}
    </section>
  );
}

/**
 * A plan's details (`?plan=<loanId>`), the same layout for an open and a finished plan: the lead
 * figure (still owed, or when it was paid off), the facts, the installment schedule and the
 * actions (Pay off early, or Undo payoff).
 */
export function GoldPlanOverlay({
  plans,
  displayCurrency,
}: {
  plans: GoldPlan[];
  displayCurrency: string;
}) {
  const t = useTranslations("GoldReport");
  const locale = useLocale();
  const { close } = useReportDetail("plan");
  const title = usePlanTitle();
  const subline = usePlanSubline();
  const find = (id: string) => plans.find((p) => p.loanId === id);

  return (
    <ReportDetailOverlay
      param="plan"
      title={(id) => {
        const plan = find(id);
        return plan ? title(plan, locale) : "";
      }}
      description={(id) => {
        const plan = find(id);
        return plan ? subline(plan, locale) : null;
      }}
      footer={(id) => {
        const plan = find(id);
        if (!plan) return null;
        return (
          <>
            {plan.closedAt ? (
              <Button asChild variant="outline">
                <ReportDetailLink param="undo" value={plan.loanId}>
                  {t("reopenAction")}
                </ReportDetailLink>
              </Button>
            ) : !isPlanFinished(plan) && Number(plan.outstandingPrincipal) > 0 ? (
              <Button asChild variant="outline">
                <ReportDetailLink param="payoff" value={plan.loanId}>
                  {t("payoffAction")}
                </ReportDetailLink>
              </Button>
            ) : null}
            <Button onClick={close}>{t("done")}</Button>
          </>
        );
      }}
    >
      {(id) => {
        const plan = find(id);
        if (!plan) return null;
        const money = (v: string | number) => formatMoney(Number(v), plan.currency, locale);
        const total = Math.max(plan.tenorMonths, plan.schedule.length, 1);
        const firstClosed = scheduleView(plan.schedule).closed?.from.n ?? null;
        return (
          <>
            <div className="grid gap-1" data-testid="gold-plan-lead">
              {plan.closedAt ? (
                <>
                  <span className="text-body-sm text-muted-foreground">{t("statusPaidOff")}</span>
                  <span className="tabular text-hero font-light">
                    {formatPlanDate(plan.closedAt, locale)}
                  </span>
                  <span className="text-body-sm text-muted-foreground">
                    {firstClosed !== null
                      ? t("paidOffEarlyAt", { n: firstClosed, total })
                      : t("paidOffEarly")}
                  </span>
                </>
              ) : plan.completed ? (
                <>
                  <span className="text-body-sm text-muted-foreground">{t("statusCompleted")}</span>
                  <span className="tabular text-hero font-light">
                    {t("progress", { paid: plan.paidCount, total })}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-body-sm text-muted-foreground">{t("planOutstanding")}</span>
                  <span className="tabular text-hero font-light">
                    {money(plan.outstandingTotal)}
                  </span>
                  <span className="text-body-sm text-muted-foreground">
                    {[
                      t("installmentsLeft", { left: plan.remainingCount, total }),
                      plan.nextDue
                        ? t("nextShort", {
                            n: plan.nextDue.n,
                            date: formatPlanDate(plan.nextDue.dueDate, locale),
                          })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </>
              )}
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              <PlanFact
                label={t("planGrams")}
                value={formatQuantity(Number(plan.grams), "grams", locale)}
              />
              <PlanFact
                label={t("planValue")}
                value={planValueText(plan, displayCurrency, locale)}
                muted={plan.valuedAtCost}
              />
              <PlanFact label={t("planPurchase")} value={money(plan.purchasePrice)} />
              <PlanFact label={t("planDown")} value={money(plan.downPayment)} />
              <PlanFact
                label={t("planPaid")}
                value={money(Number(plan.paidPrincipal) + Number(plan.paidMargin))}
              />
              <PlanFact label={t("planMargin")} value={money(plan.marginTotal)} />
            </dl>
            {plan.valuedAtCost && (
              <p className="text-body-sm text-muted-foreground">{t("valuedAtCostNote")}</p>
            )}
            {plan.schedule.length > 0 && <PlanSchedule plan={plan} locale={locale} />}
            {plan.closedAt && <p className={NOTE}>{t("undoHint")}</p>}
          </>
        );
      }}
    </ReportDetailOverlay>
  );
}

/** Pay a plan off early (`?payoff=<loanId>`): one repayment for the remaining principal on the
 *  chosen date, plus optional fees. Ends with the toast "Plan paid off" and its Undo. */
export function GoldPayoffOverlay({ plans }: { plans: GoldPlan[] }) {
  const t = useTranslations("GoldReport");
  const tMarket = useTranslations("Market");
  const tToast = useTranslations("SaveToast");
  const locale = useLocale();
  const router = useRouter();
  const api = useApiClient();
  const { value: openId, close } = useReportDetail("payoff");
  const title = usePlanTitle();
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState(todayKey);
  const [fees, setFees] = useState("");
  // The form belongs to one plan: a fresh date and no fees each time a payoff opens, so an
  // amount typed for one contract is never booked on another.
  const [formFor, setFormFor] = useState(openId);
  if (openId !== formFor) {
    setFormFor(openId);
    setDate(todayKey());
    setFees("");
  }
  const find = (id: string) =>
    plans.find((p) => p.loanId === id && !isPlanFinished(p) && Number(p.outstandingPrincipal) > 0);

  async function reopen(plan: GoldPlan) {
    try {
      await api.reopenLoan(plan.portfolioId, plan.loanId);
      refreshFromDetail(router);
      showSaveToast({ message: t("reopened") });
    } catch (err) {
      showSaveToast({
        message: goldErrorMessage(err, t),
        tone: "failure",
        action: { label: tToast("retry"), onAction: () => void reopen(plan) },
      });
    }
  }

  async function payoff(plan: GoldPlan) {
    setBusy(true);
    try {
      // NumberField keeps a trailing dot while typing ("12."); the API needs digits after it.
      const sentFees = stripTrailingDot(fees);
      await api.payoffLoan(plan.portfolioId, plan.loanId, {
        date,
        ...(sentFees ? { fees: sentFees } : {}),
      });
      close();
      refreshFromDetail(router);
      showSaveToast({
        message: t("paidOff"),
        action: { label: tToast("undo"), onAction: () => void reopen(plan) },
      });
    } catch (err) {
      showSaveToast({
        message: goldErrorMessage(err, t),
        tone: "failure",
        action: { label: tToast("retry"), onAction: () => void payoff(plan) },
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <ReportDetailOverlay
      param="payoff"
      title={() => t("payoffTitle")}
      description={(id) => {
        const plan = find(id);
        const provider = plan?.provider ? marketLabel(tMarket, plan.provider) : null;
        return plan ? [title(plan, locale), provider].filter(Boolean).join(" · ") : null;
      }}
      footer={(id) => {
        const plan = find(id);
        if (!plan) return null;
        return (
          <>
            <Button variant="outline" onClick={close}>
              {t("cancel")}
            </Button>
            <Button disabled={busy || !date} onClick={() => void payoff(plan)}>
              {busy && <Spinner size="sm" />}
              {t("payoffConfirm")}
            </Button>
          </>
        );
      }}
    >
      {(id) => {
        const plan = find(id);
        if (!plan) return null;
        const money = (v: string) => formatMoney(Number(v), plan.currency, locale);
        return (
          <>
            <KeyValues
              rows={[
                [
                  t("payoffPrincipal"),
                  money(plan.outstandingPrincipal),
                  t("payoffPrincipalSub", { count: plan.remainingCount }),
                ],
                [t("payoffMargin"), money(openMargin(plan)), t("payoffMarginSub")],
              ]}
            />
            <div className="grid gap-1.5">
              <Label htmlFor={`payoff-date-${plan.loanId}`}>{t("payoffDate")}</Label>
              <Input
                id={`payoff-date-${plan.loanId}`}
                type="date"
                value={date}
                max={todayKey()}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`payoff-fees-${plan.loanId}`}>
                {t("payoffFees")} ({plan.currency})
              </Label>
              <NumberField
                id={`payoff-fees-${plan.loanId}`}
                placeholder="0"
                value={fees}
                // A fee is never negative (the API refuses a sign).
                onValueChange={(v) => setFees(v.replace(/^-/, ""))}
              />
              <p className="text-body-sm text-muted-foreground">{t("payoffFeesHint")}</p>
            </div>
            <p className={NOTE}>{t("payoffNote")}</p>
          </>
        );
      }}
    </ReportDetailOverlay>
  );
}

/** Undo a payoff (`?undo=<loanId>`), after this confirm: the payoff repayment is removed and the
 *  schedule resumes. Ends with the toast "Payoff undone". */
export function GoldUndoOverlay({ plans }: { plans: GoldPlan[] }) {
  const t = useTranslations("GoldReport");
  const tToast = useTranslations("SaveToast");
  const locale = useLocale();
  const router = useRouter();
  const api = useApiClient();
  const { close } = useReportDetail("undo");
  const title = usePlanTitle();
  const [busy, setBusy] = useState(false);
  const find = (id: string) => plans.find((p) => p.loanId === id && p.closedAt !== null);

  async function reopen(plan: GoldPlan) {
    setBusy(true);
    try {
      await api.reopenLoan(plan.portfolioId, plan.loanId);
      close();
      refreshFromDetail(router);
      showSaveToast({ message: t("reopened") });
    } catch (err) {
      showSaveToast({
        message: goldErrorMessage(err, t),
        tone: "failure",
        action: { label: tToast("retry"), onAction: () => void reopen(plan) },
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <ReportDetailOverlay
      param="undo"
      title={() => t("undoTitle")}
      description={(id) => {
        const plan = find(id);
        return plan?.closedAt
          ? t("undoDescription", {
              plan: title(plan, locale),
              date: formatPlanDate(plan.closedAt, locale),
            })
          : null;
      }}
      footer={(id) => {
        const plan = find(id);
        if (!plan) return null;
        return (
          <>
            <Button variant="outline" onClick={close}>
              {t("cancel")}
            </Button>
            <Button disabled={busy} onClick={() => void reopen(plan)}>
              {busy && <Spinner size="sm" />}
              {t("reopenAction")}
            </Button>
          </>
        );
      }}
    >
      {(id) => {
        const plan = find(id);
        if (!plan) return null;
        const closed = scheduleView(plan.schedule).closed;
        return (
          <>
            <p className="text-body">
              {closed
                ? t("undoBodyRange", { from: closed.from.n, to: closed.to.n })
                : t("undoBody")}
            </p>
            <p className={NOTE}>{t("undoNote")}</p>
          </>
        );
      }}
    </ReportDetailOverlay>
  );
}
