"use client";

import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { DetectedPlan, SparplanStats } from "@portfolio/api-client";
import { DepotName } from "@/components/transactions-table/row-parts";
import {
  ReportDetailLink,
  ReportDetailOverlay,
  useReportDetail,
} from "@/components/reports/frame/report-detail";
import { AllocationSection, SEG_COLORS } from "@/components/savings/allocation-section";
import { PlanRow } from "@/components/savings/plan-row";
import {
  SparplanTargetEditor,
  type TargetSleeve,
} from "@/components/savings/sparplan-target-editor";
import { cadenceLabel, nextExecution, shortDate } from "@/components/savings/sparplan-utils";
import { jumpPillClass } from "@/components/settings-frame/jump-pills";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { cn, formatMoney, formatPercentPoints } from "@/lib/utils";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export interface PlanGroup {
  depotId: string;
  name: string;
  code?: DepotCodeValue;
  /** Null when this depot's plans could not be read. */
  data: SparplanStats | null;
}

/** The `?plan=` value of one plan: depot and instrument ids. */
export function planKey(depotId: string, instrumentId: string): string {
  return `${depotId}_${instrumentId}`;
}

function sleevesOf(data: SparplanStats) {
  const active = data.plans.filter((p) => p.status === "active");
  const keys = [
    ...active.map((p) => p.instrumentId),
    ...(data.drift ?? [])
      .map((d) => d.key)
      .filter((k) => !active.some((p) => p.instrumentId === k)),
  ];
  const colorByKey = new Map(keys.map((k, i) => [k, SEG_COLORS[i % SEG_COLORS.length]!]));
  const nameByKey = new Map(
    data.plans.map((p) => [p.instrumentId, p.name ?? p.symbol ?? p.instrumentId]),
  );
  const sleeves: TargetSleeve[] = (active.length > 0 ? active : data.plans).map((p) => ({
    key: p.instrumentId,
    name: p.symbol ?? p.name ?? p.instrumentId,
    color: colorByKey.get(p.instrumentId) ?? SEG_COLORS[0]!,
  }));
  return { active, colorByKey, nameByKey, sleeves };
}

/**
 * The Savings report's ledger: savings plans grouped by depot (one depot: not grouped). Each
 * group has its own "Set targets" (`?targets=<depot>`, the editor in the side overlay) and its own
 * target vs actual with the recommended next top-up. A plan row opens `?plan=<depot>_<instrument>`.
 * Stopped plans fold under each group.
 */
export function SavingsPlans({ groups, single }: { groups: PlanGroup[]; single: boolean }) {
  const t = useTranslations("Savings");
  const tr = useTranslations("SavingsReport");
  const td = useTranslations("DriftBadge");
  const locale = useLocale();
  const targets = useReportDetail("targets");

  const withPlans = groups.filter((g) => g.data && g.data.plans.length > 0);
  const failed = groups.filter((g) => g.data === null);
  const planById = useMemo(() => {
    const m = new Map<string, { plan: DetectedPlan; group: PlanGroup }>();
    for (const g of groups) {
      for (const p of g.data?.plans ?? [])
        m.set(planKey(g.depotId, p.instrumentId), { plan: p, group: g });
    }
    return m;
  }, [groups]);

  const row = (g: PlanGroup, plan: DetectedPlan, drift: SparplanStats["drift"]) => (
    <li key={`${plan.instrumentId}-${plan.firstExecution}`}>
      <ReportDetailLink
        param="plan"
        value={planKey(g.depotId, plan.instrumentId)}
        className={cn("-mx-2 block rounded-tile px-2 py-2 hover:bg-muted", FOCUS)}
      >
        <PlanRow
          plan={plan}
          driftRow={drift?.find((d) => d.key === plan.instrumentId)}
          locale={locale}
          t={t}
          td={td}
        />
      </ReportDetailLink>
    </li>
  );

  return (
    <>
      {withPlans.length === 0 && (
        <p className="text-body-sm text-muted-foreground">{tr("plansEmpty")}</p>
      )}
      <div className="grid gap-4" data-testid="savings-plan-groups">
        {withPlans.map((g) => {
          const data = g.data!;
          // In multi-depot scopes, plans answer in the display currency; single-depot uses the depot's.
          const currency = data.displayCurrency;
          const { active, colorByKey, nameByKey } = sleevesOf(data);
          const stopped = data.plans.filter((p) => p.status === "stopped");
          return (
            <section
              key={g.depotId}
              aria-label={single ? undefined : g.name}
              className={cn(
                "grid gap-2",
                !single && "border-t border-line pt-3 first:border-t-0 first:pt-0",
              )}
            >
              <div className="flex min-h-hit flex-wrap items-center justify-between gap-2">
                {single ? (
                  <span className="text-body-sm text-muted-foreground">
                    {tr("groupMonthly", {
                      amount: formatMoney(Number(data.activeMonthlyTotalDisplay), currency, locale),
                      count: data.activePlanCount,
                    })}
                  </span>
                ) : (
                  <span className="flex min-w-0 items-center gap-2">
                    <DepotName name={g.name} code={g.code} className="font-medium" />
                    <span className="shrink-0 text-body-sm text-muted-foreground">
                      {tr("groupMonthly", {
                        amount: formatMoney(
                          Number(data.activeMonthlyTotalDisplay),
                          currency,
                          locale,
                        ),
                        count: data.activePlanCount,
                      })}
                    </span>
                  </span>
                )}
                {active.length > 0 && (
                  <ReportDetailLink param="targets" value={g.depotId} className={jumpPillClass()}>
                    {t("setTargets")}
                  </ReportDetailLink>
                )}
              </div>
              {active.length > 0 && (
                <ul className="grid">{active.map((p) => row(g, p, data.drift))}</ul>
              )}
              {data.drift && data.drift.length > 0 && (
                <AllocationSection
                  drift={data.drift}
                  contributionSplit={data.contributionSplit}
                  nameByKey={nameByKey}
                  colorByKey={colorByKey}
                  monthlyTotalLabel={formatMoney(
                    Number(data.activeMonthlyTotalDisplay),
                    currency,
                    locale,
                  )}
                  currency={currency}
                  locale={locale}
                  t={t}
                />
              )}
              {stopped.length > 0 && (
                <details className="collapsible group">
                  <summary className="flex min-h-hit cursor-pointer select-none items-center gap-1 text-body-sm text-muted-foreground hover:text-foreground">
                    <ChevronRight
                      aria-hidden
                      className="size-4 transition-transform group-open:rotate-90"
                    />
                    {t("stoppedPlans", { count: stopped.length })}
                  </summary>
                  <ul className="mt-1 grid">{stopped.map((p) => row(g, p, data.drift))}</ul>
                </details>
              )}
            </section>
          );
        })}
      </div>
      {failed.length > 0 && (
        <p className="text-body-sm text-muted-foreground" data-testid="savings-plans-failed">
          {tr("plansFailed", { depots: failed.map((g) => g.name).join(", ") })}
        </p>
      )}

      <ReportDetailOverlay
        param="plan"
        title={(id) => {
          const p = planById.get(id)?.plan;
          return p ? (p.name ?? p.symbol ?? p.instrumentId) : "";
        }}
        description={(id) => {
          const hit = planById.get(id);
          return hit ? tr("planOverlayDesc", { depot: hit.group.name }) : null;
        }}
      >
        {(id) => {
          const hit = planById.get(id);
          return hit ? (
            <PlanDetail
              plan={hit.plan}
              group={hit.group}
              currency={hit.group.data?.displayCurrency ?? hit.plan.currency}
            />
          ) : null;
        }}
      </ReportDetailOverlay>

      <ReportDetailOverlay
        param="targets"
        title={(id) =>
          tr("targetsTitle", { depot: groups.find((g) => g.depotId === id)?.name ?? "" })
        }
        description={() => tr("targetsDesc")}
      >
        {(id) => {
          const g = groups.find((x) => x.depotId === id && x.data && x.data.plans.length > 0);
          if (!g) return null;
          return (
            <SparplanTargetEditor
              portfolioId={g.depotId}
              sleeves={sleevesOf(g.data!).sleeves}
              onClose={targets.close}
            />
          );
        }}
      </ReportDetailOverlay>
    </>
  );
}

function PlanDetail({
  plan,
  group,
  currency,
}: {
  plan: DetectedPlan;
  group: PlanGroup;
  currency: string;
}) {
  const t = useTranslations("Savings");
  const tr = useTranslations("SavingsReport");
  const locale = useLocale();
  const drift = group.data?.drift?.find((d) => d.key === plan.instrumentId);
  const date = (s: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
      new Date(`${s}T00:00:00Z`),
    );
  const facts: { key: string; label: string; value: React.ReactNode; sub?: string }[] = [
    {
      key: "depot",
      label: tr("factDepot"),
      value: <DepotName name={group.name} code={group.code} className="justify-end" />,
    },
    { key: "since", label: tr("factSince"), value: date(plan.firstExecution) },
    { key: "last", label: tr("factLast"), value: date(plan.lastExecution) },
    { key: "count", label: tr("factExecutions"), value: String(plan.executionCount) },
    ...(drift
      ? [
          {
            key: "target",
            label: tr("factTarget"),
            value: formatPercentPoints(drift.targetPct, locale, 0),
            sub: tr("factTargetSub", { pct: formatPercentPoints(drift.actualPct, locale, 1) }),
          },
        ]
      : []),
    {
      key: "source",
      label: tr("factSource"),
      value: plan.source === "heuristic" ? tr("sourceDetected") : tr("sourceTagged"),
      sub: plan.source === "heuristic" ? tr("sourceDetectedSub") : undefined,
    },
  ];
  return (
    <div className="grid gap-4" data-testid="savings-plan-detail">
      <div className="grid gap-0.5">
        <span className="text-body-sm text-muted-foreground">
          {tr("planAmount", { cadence: cadenceLabel(plan.cadenceMonths, t) })}
        </span>
        <span className="tabular text-display font-light">
          {formatMoney(Number(plan.currentAmount), plan.currency, locale)}
        </span>
        {plan.currency !== currency && (
          <span className="tabular text-body-sm text-muted-foreground">
            {formatMoney(Number(plan.currentAmountDisplay), currency, locale)}
          </span>
        )}
        <span className="text-body-sm text-muted-foreground">
          {plan.status === "active"
            ? t("planNext", { date: shortDate(nextExecution(plan), locale) })
            : t("statusStopped")}
        </span>
      </div>
      <dl className="grid">
        {facts.map((f) => (
          <div
            key={f.key}
            className="flex min-h-hit items-center justify-between gap-3 border-t border-line py-1.5 first:border-t-0"
          >
            <dt className="text-body-sm text-muted-foreground">{f.label}</dt>
            <dd className="grid min-w-0 justify-items-end text-right">
              <span className="tabular">{f.value}</span>
              {f.sub && <span className="text-body-sm text-muted-foreground">{f.sub}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {plan.levels.length > 1 && (
        <div className="grid gap-1">
          <h3 className="text-body-sm font-semibold uppercase tracking-label">
            {tr("levelsTitle")}
          </h3>
          <ul className="grid">
            {plan.levels.map((l) => (
              <li
                key={l.since}
                className="flex min-h-hit items-center justify-between gap-3 border-t border-line first:border-t-0"
              >
                <span className="text-body-sm">
                  {l.until
                    ? tr("levelRange", { from: date(l.since), to: date(l.until) })
                    : tr("levelSince", { from: date(l.since) })}
                </span>
                <span className="tabular">{formatMoney(Number(l.amount), l.currency, locale)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-body-sm text-muted-foreground">{tr("planNote")}</p>
    </div>
  );
}
