"use client";

import { useLocale, useTranslations } from "next-intl";
import type { PortfolioRealized } from "@portfolio/api-client";
import { ReportBreakdown } from "@/components/reports/frame/report-slots";
import { DepotName } from "@/components/transactions-table/row-parts";
import type { DepotCode } from "@/lib/holdings-map/depot-code";
import { gainLossBarClass, gainLossTextClass } from "@/lib/reports/report-colour";
import { cn, formatSignedMoney } from "@/lib/utils";

export interface RealizedDepotMeta {
  name: string;
  code?: DepotCode;
}

/**
 * "By depot" breakdown on Reports › Realized P&L: realized P&L all time per depot, with
 * green/red bars scaled to the largest magnitude, closed trade count, and "—" with a reason
 * when a depot's trades are all excluded for a missing FX rate.
 */
export function RealizedByDepot({
  rows,
  depots,
  includedPortfolioIds,
  currency,
  className,
}: {
  rows: PortfolioRealized[];
  depots: Record<string, RealizedDepotMeta>;
  /** Portfolio ids that have at least one convertible trade in `log.trades`. Used to
   *  distinguish a depot whose trades are ALL FX-excluded from one that happens to have
   *  open/zero-realized trades plus some excluded trades. */
  includedPortfolioIds: readonly string[];
  currency: string;
  className?: string;
}) {
  const t = useTranslations("Trades");
  const locale = useLocale();

  if (rows.length === 0) return null;

  const includedSet = new Set(includedPortfolioIds);
  const isAllExcluded = (r: PortfolioRealized) => r.excluded > 0 && !includedSet.has(r.portfolioId);

  const sorted = [...rows].sort((a, b) => {
    const aExcl = isAllExcluded(a);
    const bExcl = isAllExcluded(b);
    if (aExcl !== bExcl) return aExcl ? 1 : -1;
    return Number(b.amount) - Number(a.amount);
  });

  const maxAbs = Math.max(
    0,
    ...sorted.filter((r) => !isAllExcluded(r)).map((r) => Math.abs(Number(r.amount))),
  );

  return (
    <ReportBreakdown title={t("byDepot.title")} className={className}>
      <p className="-mt-2 text-body-sm text-muted-foreground">{t("byDepot.description")}</p>
      <ul className="grid" data-testid="trades-by-depot">
        {sorted.map((r) => {
          const allExcluded = isAllExcluded(r);
          const amt = Number(r.amount);
          const depot = depots[r.portfolioId];
          const name = depot?.name ?? "—";
          return (
            <li
              key={r.portfolioId}
              className="grid gap-1.5 border-t border-line py-2 first:border-t-0"
            >
              <span className="flex min-w-0 items-center justify-between gap-3">
                <DepotName name={name} code={depot?.code} className="text-body" />
                <span
                  className={cn(
                    "tabular shrink-0 font-medium",
                    allExcluded ? "text-body-sm text-muted-foreground" : gainLossTextClass(amt),
                  )}
                >
                  {allExcluded ? "—" : formatSignedMoney(amt, currency, locale)}
                </span>
              </span>
              <span className="text-body-sm text-muted-foreground">
                {allExcluded
                  ? t("byDepot.allExcluded", { count: r.excluded })
                  : r.excluded > 0
                    ? `${t("byDepot.closedCount", { count: r.closed })} · ${t("byDepot.excludedSuffix", { count: r.excluded })}`
                    : t("byDepot.closedCount", { count: r.closed })}
              </span>
              {!allExcluded && amt !== 0 && maxAbs > 0 && (
                <span aria-hidden className="h-1.5 overflow-hidden rounded-pill bg-muted">
                  <span
                    className={cn("block h-full rounded-pill", gainLossBarClass(amt))}
                    style={{ width: `${(Math.abs(amt) / maxAbs) * 100}%` }}
                  />
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </ReportBreakdown>
  );
}
