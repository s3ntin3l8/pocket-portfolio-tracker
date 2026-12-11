"use client";

import { useLocale, useTranslations } from "next-intl";
import { BentoBox } from "@/components/holdings/bento-box";
import { Label } from "@/components/ui/label";
import { jumpPillClass } from "@/components/settings-frame/jump-pills";
import {
  RETURN_MAX,
  RETURN_MIN,
  YEARS_MAX,
  YEARS_MIN,
  clampNumber,
  type Projection,
  type ScenarioKey,
} from "@/lib/reports/savings";
import { cn, formatMoney, formatPercentUnsigned } from "@/lib/utils";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const SCENARIOS: ScenarioKey[] = ["pessimistic", "expected", "optimistic"];

/**
 * "Projection settings" (STRUCTURE-reports round 8): the first box of the side column. The
 * monthly amount, annual return and horizon, a preset for the depot's target age, and under them
 * the three scenarios at the end of the horizon. A what-if: nothing is saved and only the horizon
 * (while the chart shows the projection) is in the URL. "Show in chart" appears while the switch
 * is off.
 */
export function ProjectionSettings({
  monthly,
  ratePct,
  years,
  projection,
  presentValue,
  currency,
  target,
  showing,
  canShow = true,
  onMonthly,
  onRate,
  onYears,
  onShow,
  className,
}: {
  monthly: number;
  ratePct: number;
  years: number;
  projection: Projection;
  presentValue: number;
  currency: string;
  /** The depot's target-age preset (child turns 18, or retirement), when there is one. */
  target: { kind: "child" | "retirement"; years: number } | null;
  /** Whether the chart shows the projection (hides "Show in chart"). */
  showing: boolean;
  /** Whether the chart can draw a projection at all (it needs value history). */
  canShow?: boolean;
  onMonthly: (n: number) => void;
  onRate: (n: number) => void;
  onYears: (n: number) => void;
  onShow: () => void;
  className?: string;
}) {
  const t = useTranslations("SavingsReport");
  const locale = useLocale();
  const whole = (n: number) =>
    formatMoney(n, currency, locale, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const pct = (n: number) => formatPercentUnsigned(n / 100, locale);
  const scenarioLabel: Record<ScenarioKey, string> = {
    pessimistic: t("scenario.pessimistic"),
    expected: t("scenario.expected"),
    optimistic: t("scenario.optimistic"),
  };

  return (
    <BentoBox title={t("settingsTitle")} tone="side" wrapTitle className={className}>
      <p className="-mt-2 text-body-sm text-muted-foreground">{t("settingsDesc")}</p>

      <div className="grid gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="projection-monthly" className="text-body-sm font-normal">
            {t("monthlyAmount")}
          </Label>
          <div className="flex min-h-hit items-center rounded-tile bg-muted pr-3.5">
            <input
              id="projection-monthly"
              type="number"
              min={0}
              inputMode="decimal"
              value={monthly}
              onChange={(e) => onMonthly(clampNumber(Number(e.target.value), 0, 1_000_000))}
              className={cn(
                "tabular min-h-hit w-full min-w-0 rounded-tile bg-transparent px-3.5 text-body",
                FOCUS,
              )}
            />
            <span className="shrink-0 text-body-sm text-muted-foreground">{currency}</span>
          </div>
        </div>

        <div className="grid gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="projection-return" className="text-body-sm font-normal">
              {t("annualReturn")}
            </Label>
            <span className="tabular text-body font-medium">
              {t("perYear", { rate: pct(ratePct) })}
            </span>
          </div>
          <input
            id="projection-return"
            type="range"
            min={RETURN_MIN}
            max={RETURN_MAX}
            step={0.5}
            value={ratePct}
            onChange={(e) => onRate(clampNumber(Number(e.target.value), RETURN_MIN, RETURN_MAX))}
            className="h-hit w-full accent-foreground"
          />
        </div>

        <div className="grid gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="projection-years" className="text-body-sm font-normal">
              {t("horizon")}
            </Label>
            <span className="tabular text-body font-medium">{t("years", { count: years })}</span>
          </div>
          <input
            id="projection-years"
            type="range"
            min={YEARS_MIN}
            max={YEARS_MAX}
            step={1}
            value={years}
            onChange={(e) => onYears(clampNumber(Number(e.target.value), YEARS_MIN, YEARS_MAX))}
            className="h-hit w-full accent-foreground"
          />
        </div>

        {target && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-body-sm text-muted-foreground">{t("presets")}</span>
            <button
              type="button"
              className={jumpPillClass(years === target.years)}
              aria-pressed={years === target.years}
              onClick={() => onYears(target.years)}
            >
              {target.kind === "child" ? t("presetChild") : t("presetRetirement")}
            </button>
          </div>
        )}
      </div>

      <div className="grid gap-2 border-t border-line pt-3" data-testid="projection-scenarios">
        <div className="flex min-h-hit items-center justify-between gap-2">
          <h3 className="text-body-sm font-semibold uppercase tracking-label">
            {t("inYears", { count: years })}
          </h3>
          {canShow && !showing && (
            <button
              type="button"
              onClick={onShow}
              className={cn(
                "inline-flex min-h-hit items-center rounded-sm text-body-sm font-semibold uppercase tracking-label hover:underline",
                FOCUS,
              )}
            >
              {t("showInChart")}
            </button>
          )}
        </div>
        <dl className="grid">
          {SCENARIOS.map((key) => (
            <div
              key={key}
              data-scenario={key}
              className="flex min-h-hit items-center justify-between gap-3 border-t border-line first:border-t-0"
            >
              <dt className="text-body">
                {scenarioLabel[key]}{" "}
                <span className="tabular text-muted-foreground">{pct(projection.rates[key])}</span>
              </dt>
              <dd className={cn("tabular", key === "expected" && "font-medium")}>
                {whole(projection.end[key])}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-body-sm text-muted-foreground">
          {t("contributedBy", {
            contributed: whole(projection.end.contributed),
            today: whole(presentValue),
          })}
        </p>
      </div>
    </BentoBox>
  );
}
