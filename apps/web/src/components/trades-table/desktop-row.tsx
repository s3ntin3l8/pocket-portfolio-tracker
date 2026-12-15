"use client";

import { useTranslations, useLocale } from "next-intl";
import { ChevronRight } from "lucide-react";
import { ReportDetailLink } from "@/components/reports/frame/report-detail";
import { TRADE_PARAM } from "@/components/trade-detail";
import type { Trade } from "@portfolio/api-client";
import {
  TableCell,
  TableRow,
  TABLE_LABEL,
  TABLE_SUBLABEL,
  TABLE_VALUE,
  TABLE_VALUE_STRONG,
  TABLE_SUBVALUE,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { InstrumentLogo } from "@/components/instrument-logo";
import { ScopeLink } from "@/components/scope-link";
import { formatMoney, formatSignedMoney, formatPercent, cn } from "@/lib/utils";
import { pnlToneClass } from "./constants";
import { InfoTip } from "@/components/ui/tooltip";

export function DesktopRow({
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
  const realized = Number(tr.realizedPnL);

  const money = (n: number, ccy = currency) => formatMoney(n, ccy, locale);
  const signed = (n: number) => formatSignedMoney(n, currency, locale);
  const heldLabel = (days: number) =>
    days >= 365 ? `${(days / 365).toFixed(1)}${t("yearsAbbr")}` : `${days}${t("daysAbbr")}`;

  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-2">
          <InstrumentLogo
            label={tr.instrument?.symbol ?? tr.instrumentId}
            symbol={tr.instrument?.symbol}
            market={tr.instrument?.market}
            assetClass={tr.instrument?.assetClass}
            className="shrink-0"
          />
          <div className="min-w-0 max-w-[180px]">
            <div className="flex min-w-0 items-center gap-1.5">
              <ScopeLink
                href={`/instruments/${tr.instrumentId}`}
                className={cn(TABLE_LABEL, "min-w-0 truncate hover:underline")}
              >
                {tr.instrument?.symbol ?? "—"}
              </ScopeLink>
              <Badge variant={tr.status === "open" ? "default" : "outline"} className="shrink-0">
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
          </div>
          <ReportDetailLink
            param={TRADE_PARAM}
            value={detailKey}
            aria-label={t("showTradeDetail")}
            className="ml-auto relative inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-pill text-muted-foreground before:absolute before:-inset-1.5 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ChevronRight className="size-4" aria-hidden />
          </ReportDetailLink>
        </div>
      </TableCell>
      <TableCell className={cn(TABLE_SUBLABEL, "whitespace-nowrap")}>
        {tr.entryDate}
        {tr.exitDate ? ` → ${tr.exitDate}` : ""}
      </TableCell>
      <TableCell className={cn(TABLE_VALUE, "whitespace-nowrap")}>
        {heldLabel(tr.holdingDays)}
        {Math.abs(tr.holdingDays - tr.avgHoldingDays) > 7 && (
          <InfoTip label={t("avgHeldTooltip")} focusable>
            <div className={cn(TABLE_SUBVALUE, "text-muted-foreground")}>
              ~{heldLabel(tr.avgHoldingDays)} {t("avgHeld")}
            </div>
          </InfoTip>
        )}
        {tr.longTerm && (
          <div className={cn(TABLE_SUBVALUE, "text-muted-foreground")}>{t("longTerm")}</div>
        )}
      </TableCell>
      <TableCell className={cn(TABLE_VALUE, "whitespace-nowrap")}>
        {money(Number(tr.invested))}
      </TableCell>
      <TableCell className={cn(TABLE_VALUE_STRONG, "whitespace-nowrap", pnlToneClass(realized))}>
        {realized === 0 ? "—" : signed(realized)}
      </TableCell>
      <TableCell className={cn(TABLE_VALUE, "whitespace-nowrap")}>
        {Number(tr.dividends) === 0 ? "—" : money(Number(tr.dividends))}
      </TableCell>
      <TableCell
        className={cn(TABLE_VALUE_STRONG, "whitespace-nowrap", pnlToneClass(atCost ? 0 : ret))}
      >
        {atCost ? (
          <>
            <span aria-hidden>—</span>
            <span className="sr-only">{t("detail.valuedAtCostNote")}</span>
          </>
        ) : (
          <>
            {signed(ret)}
            {tr.totalReturnPct !== null && (
              <div className={TABLE_SUBVALUE}>{formatPercent(tr.totalReturnPct, locale)}</div>
            )}
          </>
        )}
      </TableCell>
      <TableCell
        className={cn(
          TABLE_VALUE_STRONG,
          "whitespace-nowrap",
          pnlToneClass(atCost ? 0 : (tr.annualizedPct ?? 0)),
        )}
      >
        {atCost || tr.annualizedPct === null ? (
          <>
            <span aria-hidden>—</span>
            {atCost && <span className="sr-only">{t("detail.valuedAtCostNote")}</span>}
          </>
        ) : (
          formatPercent(tr.annualizedPct, locale)
        )}
      </TableCell>
    </TableRow>
  );
}
