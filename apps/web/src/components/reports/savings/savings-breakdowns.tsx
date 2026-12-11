"use client";

import { useLocale, useTranslations } from "next-intl";
import { DepotName } from "@/components/transactions-table/row-parts";
import { ReportBreakdown } from "@/components/reports/frame/report-slots";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { neutralStepStyle } from "@/lib/reports/report-colour";
import { cn, formatMoney, formatMoneyCompact } from "@/lib/utils";

/**
 * "Contributed per year": `/years`' `netContributed` per calendar year, as neutral columns
 * (contributions are never green or red). A net withdrawal year keeps its signed amount and
 * draws no column.
 */
export function ContributedPerYear({
  rows,
  total,
  currency,
  className,
}: {
  /** Null when the year ledger could not be read. */
  rows: { year: number; ytd: boolean; netContributed: number }[] | null;
  total: number;
  currency: string;
  className?: string;
}) {
  const t = useTranslations("SavingsReport");
  const locale = useLocale();
  const max = Math.max(0, ...(rows ?? []).map((r) => r.netContributed));
  return (
    <ReportBreakdown title={t("perYearTitle")} className={className}>
      <p className="-mt-2 text-body-sm text-muted-foreground">
        {t("perYearDesc", { total: formatMoney(total, currency, locale) })}
      </p>
      {rows === null ? (
        <p className="text-body-sm text-muted-foreground">{t("perYearUnavailable")}</p>
      ) : (
        <ol
          className="flex h-40 items-end gap-1.5 overflow-x-auto"
          aria-label={t("perYearTitle")}
          data-testid="savings-per-year"
        >
          {rows.map((r) => {
            const h = max > 0 && r.netContributed > 0 ? (r.netContributed / max) * 100 : 0;
            return (
              <li
                key={r.year}
                className="flex h-full min-w-10 flex-1 flex-col items-center justify-end gap-1"
              >
                {/* The amounts fit from 760px; on a phone they stay for screen readers only. */}
                <span className="tabular sr-only text-micro text-muted-foreground tab:not-sr-only">
                  {formatMoneyCompact(r.netContributed, currency, locale)}
                </span>
                <span
                  aria-hidden
                  className="w-full max-w-12 rounded-t-sm"
                  style={{ ...neutralStepStyle(1), height: `${Math.max(h, 0)}%` }}
                />
                <span className="tabular text-body-sm">
                  {r.year}
                  {r.ytd && "*"}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {rows?.some((r) => r.ytd) && (
        <p className="text-body-sm text-muted-foreground">{t("perYearYtd")}</p>
      )}
    </ReportBreakdown>
  );
}

export interface DepotContribution {
  id: string;
  name: string;
  code?: DepotCodeValue;
  /** Null when this depot's figures could not be read. */
  netContributed: number | null;
  /** The depot's own currency (`/portfolios/:id/contributions` answers in it). */
  currency: string | null;
  /** Currencies with no rate into the depot's currency: left out of its figure, and said so. */
  fxMissingCurrencies?: string[];
}

/** "By depot": each depot's own net contributed on its own boundary, in the depot's own
 *  currency. Neutral bars scaled to the largest depot are drawn only when every depot shares one
 *  currency: amounts in different currencies are never compared. */
export function ContributedByDepot({
  depots,
  className,
}: {
  depots: DepotContribution[];
  className?: string;
}) {
  const t = useTranslations("SavingsReport");
  const locale = useLocale();
  const currencies = new Set(depots.filter((d) => d.currency).map((d) => d.currency));
  const oneCurrency = currencies.size <= 1;
  const sorted = oneCurrency
    ? [...depots].sort((a, b) => (b.netContributed ?? -Infinity) - (a.netContributed ?? -Infinity))
    : depots;
  const max = oneCurrency ? Math.max(0, ...depots.map((d) => d.netContributed ?? 0)) : 0;
  return (
    <ReportBreakdown title={t("byDepotTitle")} className={className}>
      <p className="-mt-2 text-body-sm text-muted-foreground">
        {oneCurrency ? t("byDepotDesc") : t("byDepotDescMixed")}
      </p>
      <ul className="grid" data-testid="savings-by-depot">
        {sorted.map((d) => (
          <li key={d.id} className="grid gap-1.5 border-t border-line py-2 first:border-t-0">
            <span className="flex min-w-0 items-center justify-between gap-3">
              <DepotName name={d.name} code={d.code} className="text-body" />
              <span
                className={cn(
                  "tabular shrink-0",
                  d.netContributed === null && "text-body-sm text-muted-foreground",
                )}
              >
                {d.netContributed === null || d.currency === null
                  ? t("depotUnavailable")
                  : formatMoney(d.netContributed, d.currency, locale)}
              </span>
            </span>
            {d.fxMissingCurrencies && d.fxMissingCurrencies.length > 0 && (
              <span className="text-body-sm text-muted-foreground" data-testid="depot-fx-missing">
                {t("depotFxMissing", { currencies: d.fxMissingCurrencies.join(", ") })}
              </span>
            )}
            {d.netContributed !== null && d.netContributed > 0 && max > 0 && (
              <span aria-hidden className="h-1.5 overflow-hidden rounded-pill bg-muted">
                <span
                  className="block h-full rounded-pill"
                  style={{ ...neutralStepStyle(1), width: `${(d.netContributed / max) * 100}%` }}
                />
              </span>
            )}
          </li>
        ))}
      </ul>
    </ReportBreakdown>
  );
}
