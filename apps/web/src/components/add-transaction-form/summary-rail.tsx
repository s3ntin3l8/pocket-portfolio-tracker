"use client";

import { BrokerageIcon } from "@/components/brokerage-icon";
import { DepotCode } from "@/components/depot-code";
import type { PickablePortfolio } from "@/components/portfolio-picker";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { useLocale } from "next-intl";
import { computeTxTotal, formatMoney, totalLabelKey } from "./totals";

/** A portfolio as the rail shows it: the add dialog attaches its depot code and country. */
export type SummaryRailPortfolio = PickablePortfolio & {
  depotCode?: DepotCodeValue;
  country?: string | null;
};

/** A country code's name in `locale`, or the code itself when the runtime cannot name it. */
function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * Desktop-only sticky rail beside the manual transaction form (`add-transaction-form.tsx`),
 * mirroring the mockup's live total — the same figure the mobile inline total card shows,
 * plus the portfolio/type context a modal has room for. See `pricing-fields.tsx`'s inline
 * card, which this replaces on desktop (never both at once). The depot is named with its code,
 * then owner and country (DESIGN.md "The Blocks Only Rule").
 */
export function SummaryRail({
  portfolio,
  type,
  quantity,
  price,
  fees,
  tax,
  currency,
  t,
  tt,
}: {
  portfolio?: SummaryRailPortfolio;
  type: string;
  quantity: string;
  price: string;
  fees: string;
  tax: string;
  currency: string;
  t: (key: string) => string;
  tt: (key: string) => string;
}) {
  const total = computeTxTotal(type, quantity, price, fees, tax);
  const showBreakdown = total?.kind === "trade-buy" || total?.kind === "trade-sell";
  const sign = total?.kind === "trade-sell" ? "− " : "+ ";
  const locale = useLocale();
  const owner = [
    portfolio?.accountHolder,
    portfolio?.country ? countryName(portfolio.country, locale) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <aside className="sticky top-0 flex flex-col gap-3 self-start">
      <div className="flex flex-col gap-3 rounded-box bg-card-2 p-[1.15rem]">
        <div className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
          {t("summary")}
        </div>

        {portfolio && (
          <div className="min-w-0">
            <span className="flex min-w-0 items-center gap-2">
              {portfolio.depotCode ? (
                <DepotCode code={portfolio.depotCode} />
              ) : (
                <BrokerageIcon
                  brokerage={portfolio.brokerage}
                  className="size-6 shrink-0 rounded-tile"
                />
              )}
              <span className="truncate text-body font-medium text-foreground">
                {portfolio.name}
              </span>
            </span>
            {(owner || portfolio.brokerage) && (
              <span className="mt-0.5 block truncate text-body-sm text-muted-foreground">
                {owner || portfolio.brokerage}
              </span>
            )}
          </div>
        )}

        <div className="flex items-center justify-between border-t border-line pt-3 text-body-sm">
          <span className="text-muted-foreground">{t("type")}</span>
          <span className="font-medium text-foreground">{tt(type)}</span>
        </div>

        {showBreakdown && (
          <div className="flex items-center justify-between text-body-sm">
            <span className="text-muted-foreground">{t("subtotal")}</span>
            <span className="tabular font-medium text-foreground">
              {formatMoney(total.subtotal, currency, locale)}
            </span>
          </div>
        )}
        {showBreakdown && total.fees !== 0 && (
          <div className="flex items-center justify-between text-body-sm">
            <span className="text-muted-foreground">{t("fees")}</span>
            <span className="tabular font-medium text-foreground">
              {sign + formatMoney(total.fees, currency, locale)}
            </span>
          </div>
        )}
        {showBreakdown && total.tax !== 0 && (
          <div className="flex items-center justify-between text-body-sm">
            <span className="text-muted-foreground">{t("tax")}</span>
            <span className="tabular font-medium text-foreground">
              {sign + formatMoney(total.tax, currency, locale)}
            </span>
          </div>
        )}

        <div className="flex flex-col gap-1 border-t border-line pt-3">
          <span className="text-body-sm text-muted-foreground">
            {t(total ? totalLabelKey(total.kind) : "totalEstimated")}
          </span>
          <span className="tabular text-display font-light text-foreground">
            {total ? formatMoney(total.total, currency, locale) : "—"}
          </span>
        </div>
      </div>
    </aside>
  );
}
