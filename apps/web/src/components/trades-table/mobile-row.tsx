"use client";

import { useTranslations, useLocale } from "next-intl";
import { ChevronRight } from "lucide-react";
import { ReportDetailLink } from "@/components/reports/frame/report-detail";
import { TRADE_PARAM } from "@/components/trade-detail";
import type { Trade } from "@portfolio/api-client";
import { TABLE_LABEL, TABLE_SUBLABEL, TABLE_SUBVALUE } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { InstrumentLogo } from "@/components/instrument-logo";
import { ScopeLink } from "@/components/scope-link";
import { formatSignedMoney, formatPercent, cn } from "@/lib/utils";
import { pnlToneClass } from "./constants";
import { InfoTip } from "@/components/ui/tooltip";

export function MobileRow({
  tr,
  detailKey,
  currency,
}: {
  tr: Trade;
  /** This row's id in `?trade=` (`tradeDetailKeys`). */
  detailKey: string;
  currency: string;
}) {
  const t = useTranslations("Trades");
  const locale = useLocale();
  const atCost = tr.status === "open" && Boolean(tr.valuedAtCost);
  const ret = Number(tr.totalReturn);

  const signed = (n: number) => formatSignedMoney(n, currency, locale);
  const heldLabel = (days: number) =>
    days >= 365 ? `${(days / 365).toFixed(1)}${t("yearsAbbr")}` : `${days}${t("daysAbbr")}`;

  return (
    <div className="flex items-start justify-between gap-3 px-3.5 py-3 tab:px-[1.125rem]">
      <div className="flex min-w-0 items-start gap-2.5">
        <InstrumentLogo
          label={tr.instrument?.symbol ?? tr.instrumentId}
          symbol={tr.instrument?.symbol}
          market={tr.instrument?.market}
          assetClass={tr.instrument?.assetClass}
          className="mt-0.5 size-[42px] rounded-tile"
        />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ScopeLink
              href={`/instruments/${tr.instrumentId}`}
              className={cn(TABLE_LABEL, "truncate hover:underline")}
            >
              {tr.instrument?.symbol ?? "—"}
            </ScopeLink>
            <Badge variant={tr.status === "open" ? "default" : "outline"}>
              {t.has(`status_${tr.status}`) ? t(`status_${tr.status}`) : t("statusOther")}
            </Badge>
            {atCost && (
              <InfoTip label={t("detail.valuedAtCostNote")} focusable>
                <Badge variant="outline" className="shrink-0">
                  {t("valuedAtCostBadge")}
                </Badge>
              </InfoTip>
            )}
          </div>
          <div className={cn(TABLE_SUBLABEL, "truncate")}>
            {tr.instrument?.displayName ?? tr.instrument?.name ?? tr.instrumentId}
          </div>
          <div className={TABLE_SUBLABEL}>
            {tr.entryDate}
            {tr.exitDate ? ` → ${tr.exitDate}` : ""} · {heldLabel(tr.holdingDays)}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <ReportDetailLink
          param={TRADE_PARAM}
          value={detailKey}
          aria-label={t("showTradeDetail")}
          className="-m-1.5 relative inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-pill text-muted-foreground before:absolute before:-inset-1.5 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ChevronRight className="size-4" aria-hidden />
        </ReportDetailLink>
        <div className="text-right tabular">
          {atCost ? (
            <div className={cn("text-body font-medium", pnlToneClass(0))}>
              <span aria-hidden>—</span>
              <span className="sr-only">{t("detail.valuedAtCostNote")}</span>
            </div>
          ) : (
            <>
              <div className={cn("text-body font-medium", pnlToneClass(ret))}>{signed(ret)}</div>
              {tr.totalReturnPct !== null && (
                <div className={cn(TABLE_SUBVALUE, pnlToneClass(ret))}>
                  {formatPercent(tr.totalReturnPct, locale)}
                </div>
              )}
              {tr.annualizedPct !== null && (
                <InfoTip label={t("annualizedTooltip")} focusable>
                  <div className={cn(TABLE_SUBVALUE, pnlToneClass(tr.annualizedPct))}>
                    {formatPercent(tr.annualizedPct, locale)}
                    {t("annualizedAbbr")}
                  </div>
                </InfoTip>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
