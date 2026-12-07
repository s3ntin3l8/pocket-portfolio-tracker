"use client";

import { useLocale, useTranslations } from "next-intl";
import type { FeesReport } from "@portfolio/api-client";
import { amount, kindSegments } from "@/lib/reports/costs";
import { neutralStepStyle } from "@/lib/reports/report-colour";
import { formatMoney, formatPercentUnsigned } from "@/lib/utils";
import { KindBar } from "./kind-bar";

/** The tallest column's height (rem): the column box is 13rem, the rest holds its label. */
const BAR_REM = 11;

/**
 * Costs per year, stacked by kind in the five neutral steps (never red: a cost is neither gain
 * nor loss). From 760px one column per year, its total on top, the year and its cost share under
 * it ("—" when nothing was traded, `*` on the year in progress); on phones one row per year,
 * newest first. A screen reader gets the same figures as a table; the drawing is decorative.
 */
export function CostsPerYearChart({
  report,
  currentYear,
}: {
  report: FeesReport;
  currentYear: number;
}) {
  const t = useTranslations("CostsReport");
  const locale = useLocale();
  const years = report.byYear;
  const max = Math.max(0, ...years.map((y) => amount(y.total)));
  const whole = (n: number) =>
    formatMoney(n, report.currency, locale, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const exact = (n: number) => formatMoney(n, report.currency, locale);
  const share = (s: string | null) => (s == null ? "—" : formatPercentUnsigned(Number(s), locale));
  const yearLabel = (y: number) => (y === currentYear ? `${y}*` : String(y));

  return (
    <div className="grid min-w-0 gap-3">
      <div
        aria-hidden
        data-testid="costs-per-year-chart"
        className="hidden min-w-0 auto-cols-[minmax(4.5rem,1fr)] grid-flow-col gap-4 overflow-x-auto tab:grid"
      >
        {years.map((y) => {
          const total = amount(y.total);
          const height = max > 0 ? (total / max) * BAR_REM : 0;
          return (
            <div key={y.year} className="grid min-w-0 justify-items-center gap-1">
              <div className="flex h-52 w-full flex-col items-center justify-end gap-1 border-b border-line-strong">
                <span className="tabular text-body-sm">{whole(total)}</span>
                <div
                  className="flex w-full max-w-16 flex-col-reverse gap-px overflow-hidden rounded-t-xs"
                  style={{ height: `${height}rem` }}
                >
                  {kindSegments(y).map((s) => (
                    <span
                      key={s.kind}
                      data-kind={s.kind}
                      style={{ flex: `${s.value} 0 0`, ...neutralStepStyle(s.index) }}
                    />
                  ))}
                </div>
              </div>
              <span className="tabular text-body-sm">{yearLabel(y.year)}</span>
              <span className="tabular text-body-sm text-muted-foreground">
                {share(y.tradingCostShare)}
              </span>
            </div>
          );
        })}
      </div>
      {/* Phones: one row per year (columns would not fit their amounts). */}
      <ul aria-hidden data-testid="costs-per-year-rows" className="grid min-w-0 tab:hidden">
        {[...years].reverse().map((y) => {
          const total = amount(y.total);
          return (
            <li
              key={y.year}
              className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-x-3 border-t border-line py-2 first:border-t-0"
            >
              <span className="grid">
                <span className="tabular text-body-sm font-medium">{yearLabel(y.year)}</span>
                <span className="tabular text-body-sm text-muted-foreground">
                  {share(y.tradingCostShare)}
                </span>
              </span>
              <KindBar totals={y} scale={max > 0 ? total / max : 0} />
              <span className="tabular text-body-sm">{whole(total)}</span>
            </li>
          );
        })}
      </ul>
      <table className="sr-only">
        <caption>{t("perYearTitle")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("colYear")}</th>
            <th scope="col">{t("kinds.order")}</th>
            <th scope="col">{t("kinds.savingsPlan")}</th>
            <th scope="col">{t("kinds.account")}</th>
            <th scope="col">{t("kinds.financing")}</th>
            <th scope="col">{t("kinds.other")}</th>
            <th scope="col">{t("colTotal")}</th>
            <th scope="col">{t("colShare")}</th>
          </tr>
        </thead>
        <tbody>
          {years.map((y) => (
            <tr key={y.year}>
              <th scope="row">{yearLabel(y.year)}</th>
              <td>{exact(amount(y.order))}</td>
              <td>{exact(amount(y.savingsPlan))}</td>
              <td>{exact(amount(y.account))}</td>
              <td>{exact(amount(y.financing))}</td>
              <td>{exact(amount(y.other))}</td>
              <td>{exact(amount(y.total))}</td>
              <td>{share(y.tradingCostShare)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
