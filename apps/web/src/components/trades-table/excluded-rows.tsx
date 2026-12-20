"use client";

import { useTranslations, useLocale } from "next-intl";
import type { ExcludedTrade } from "@portfolio/api-client";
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
import { formatMoney, formatSignedMoney, cn } from "@/lib/utils";
import { pnlToneClass } from "./constants";

/**
 * A trade left out of every total because its currency has no FX rate: it is listed with the
 * amounts in its own currency (never converted) and "—" with "no {currency} rate" where the
 * display currency would go. It has no details overlay: the overlay reads converted figures.
 */
function useExcludedFormat(tr: ExcludedTrade) {
  const t = useTranslations("Trades");
  const locale = useLocale();
  const realized = Number(tr.realizedPnL);
  return {
    t,
    realized,
    realizedLabel: realized === 0 ? "—" : formatSignedMoney(realized, tr.currency, locale),
    investedLabel: formatMoney(Number(tr.invested), tr.currency, locale),
    dividendsLabel:
      Number(tr.dividends) === 0 ? "—" : formatMoney(Number(tr.dividends), tr.currency, locale),
    period: `${tr.entryDate}${tr.exitDate ? ` → ${tr.exitDate}` : ""}`,
    noRate: t("excludedNoRate", { currency: tr.currency }),
  };
}

function StatusBadge({ tr }: { tr: ExcludedTrade }) {
  const t = useTranslations("Trades");
  return (
    <Badge variant={tr.status === "open" ? "default" : "outline"} className="shrink-0">
      {t.has(`status_${tr.status}`) ? t(`status_${tr.status}`) : t("statusOther")}
    </Badge>
  );
}

export function ExcludedDesktopRow({ tr }: { tr: ExcludedTrade }) {
  const f = useExcludedFormat(tr);
  return (
    <TableRow data-testid="excluded-trade-row">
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
              <StatusBadge tr={tr} />
            </div>
            <div className={cn(TABLE_SUBLABEL, "truncate")}>
              {tr.instrument?.displayName ?? tr.instrument?.name ?? tr.instrumentId}
            </div>
          </div>
        </div>
      </TableCell>
      <TableCell className={cn(TABLE_SUBLABEL, "whitespace-nowrap")}>{f.period}</TableCell>
      <TableCell className={cn(TABLE_VALUE, "whitespace-nowrap")}>—</TableCell>
      <TableCell className={cn(TABLE_VALUE, "whitespace-nowrap")}>{f.investedLabel}</TableCell>
      <TableCell className={cn(TABLE_VALUE_STRONG, "whitespace-nowrap", pnlToneClass(f.realized))}>
        {f.realizedLabel}
      </TableCell>
      <TableCell className={cn(TABLE_VALUE, "whitespace-nowrap")}>{f.dividendsLabel}</TableCell>
      <TableCell className={cn(TABLE_VALUE_STRONG, "whitespace-nowrap", pnlToneClass(0))}>
        <span aria-hidden>—</span>
        <div className={TABLE_SUBVALUE}>{f.noRate}</div>
      </TableCell>
      <TableCell className={cn(TABLE_VALUE_STRONG, "whitespace-nowrap", pnlToneClass(0))}>
        <span aria-hidden>—</span>
        <span className="sr-only">{f.noRate}</span>
      </TableCell>
    </TableRow>
  );
}

export function ExcludedMobileRow({ tr }: { tr: ExcludedTrade }) {
  const f = useExcludedFormat(tr);
  return (
    <div
      data-testid="excluded-trade-row"
      className="flex items-start justify-between gap-3 px-3.5 py-3 tab:px-[1.125rem]"
    >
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
            <StatusBadge tr={tr} />
          </div>
          <div className={cn(TABLE_SUBLABEL, "truncate")}>
            {tr.instrument?.displayName ?? tr.instrument?.name ?? tr.instrumentId}
          </div>
          <div className={TABLE_SUBLABEL}>{f.period}</div>
        </div>
      </div>
      <div className="shrink-0 text-right tabular">
        <div className={cn("text-body font-medium", pnlToneClass(f.realized))}>
          {f.realizedLabel}
        </div>
        <div className={TABLE_SUBVALUE}>{f.investedLabel}</div>
        <div className={TABLE_SUBVALUE}>{f.noRate}</div>
      </div>
    </div>
  );
}
