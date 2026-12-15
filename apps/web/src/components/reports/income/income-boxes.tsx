"use client";

import { useLocale, useTranslations } from "next-intl";
import type { IncomeStats } from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { KvRows } from "@/components/insights/kv-rows";
import { INCOME_BAR_CLASS, neutralStepStyle } from "@/lib/reports/report-colour";
import { cn, formatMoney, formatPercentPoints, formatPercentUnsigned } from "@/lib/utils";

/*
 * The Income report's smaller boxes (STRUCTURE-reports round 8): top contributors in the main
 * column, and by class, by currency, cash interest and "what counts here" in the side column.
 * Every figure is `/income`'s own; only a currency's share of the trailing-12-month total
 * is worked out here, as the page did before (the API gives the converted amount, not the share).
 */

/** One row with a bar under it: label (and a muted second name), amount, share. */
function ShareRow({
  label,
  sublabel,
  amount,
  share,
  pct,
  barClassName,
  barStyle,
}: {
  label: string;
  sublabel?: string | null;
  amount: string;
  share: string;
  pct: number;
  barClassName?: string;
  barStyle?: React.CSSProperties;
}) {
  return (
    <li className="grid gap-1 border-t border-line py-2 first:border-t-0 first:pt-0">
      <div className="flex min-w-0 items-baseline gap-3">
        <div className="min-w-0 flex-1 truncate">
          <span className="text-body-sm font-medium">{label}</span>
          {sublabel && <span className="ml-2 text-body-sm text-muted-foreground">{sublabel}</span>}
        </div>
        <span className="tabular shrink-0 text-body-sm font-medium">{amount}</span>
        <span className="tabular w-12 shrink-0 text-right text-body-sm text-muted-foreground">
          {share}
        </span>
      </div>
      <div aria-hidden className="h-1.5 w-full overflow-hidden rounded-pill bg-muted">
        <div
          className={cn("h-full rounded-pill", barClassName)}
          style={{ width: `${Math.max(2, Math.min(100, pct * 100))}%`, ...barStyle }}
        />
      </div>
    </li>
  );
}

/** Top contributors: the eight largest payers over the lifetime, green bars (money earned). */
export function TopContributorsBox({ stats }: { stats: IncomeStats }) {
  const t = useTranslations("Income");
  const locale = useLocale();
  const m = (n: number | string) => formatMoney(Number(n), stats.displayCurrency, locale);
  return (
    <BentoBox title={t("topContributorsTitle")} tone="side" wrapTitle>
      <p className="-mt-2 text-body-sm text-muted-foreground">{t("topContributorsSubtitle")}</p>
      <ul className="grid">
        {stats.byInstrument.slice(0, 8).map((c) => (
          <ShareRow
            key={c.instrumentId ?? c.symbol ?? "—"}
            label={c.symbol ?? "—"}
            sublabel={c.displayName ?? c.name}
            amount={m(c.total)}
            share={formatPercentUnsigned(c.pct, locale)}
            pct={c.pct}
            barClassName={INCOME_BAR_CLASS}
          />
        ))}
      </ul>
    </BentoBox>
  );
}

/** A stacked bar of neutral steps, one segment per kind, then the rows. */
function StackedShares({
  rows,
}: {
  rows: { key: string; label: string; amount: string; pct: number }[];
}) {
  const locale = useLocale();
  return (
    <>
      <div aria-hidden className="flex h-2 w-full gap-0.5 overflow-hidden rounded-pill">
        {rows.map((r, i) =>
          r.pct > 0 ? (
            <span
              key={r.key}
              className="h-full"
              style={{ width: `${r.pct * 100}%`, ...neutralStepStyle(i) }}
            />
          ) : null,
        )}
      </div>
      <ul className="grid gap-1.5">
        {rows.map((r, i) => (
          <li key={r.key} className="flex min-w-0 items-center gap-2 text-body-sm">
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-cell"
              style={neutralStepStyle(i)}
            />
            <span className="min-w-0 flex-1 truncate">{r.label}</span>
            <span className="tabular shrink-0 font-medium">{r.amount}</span>
            <span className="tabular w-12 shrink-0 text-right text-muted-foreground">
              {formatPercentPoints(r.pct * 100, locale, 1)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** By asset class: trailing-12-month income per class (cash interest is its own class), neutral steps. */
export function ByClassBox({ stats }: { stats: IncomeStats }) {
  const t = useTranslations("Income");
  const tc = useTranslations("AssetClass");
  const locale = useLocale();
  const rows = stats.byAssetClassTtm ?? [];
  if (rows.length === 0) return null;
  return (
    <BentoBox title={t("byClassTitle")} tone="side" wrapTitle>
      <StackedShares
        rows={rows.map((c) => ({
          key: c.assetClass,
          label: tc.has(c.assetClass) ? tc(c.assetClass) : c.assetClass,
          amount: formatMoney(Number(c.total), stats.displayCurrency, locale),
          pct: c.pct,
        }))}
      />
      <p className="text-body-sm text-muted-foreground">{t("ttm")}</p>
    </BentoBox>
  );
}

/** By currency: trailing-12-month income per payment currency, converted, neutral steps. Shown
 *  when the portfolio has more than one currency and at least one TTM row. */
export function ByCurrencyBox({ stats }: { stats: IncomeStats }) {
  const t = useTranslations("Income");
  const locale = useLocale();
  const rows = stats.byCurrencyTtm ?? [];
  const ttm = Number(stats.ttm);
  if (stats.byCurrency.length <= 1 || rows.length === 0) return null;
  return (
    <BentoBox title={t("currencyTitle")} tone="side" wrapTitle>
      <StackedShares
        rows={rows.map((c) => ({
          key: c.currency,
          label: c.currency,
          amount: formatMoney(Number(c.totalNormalized), stats.displayCurrency, locale),
          pct: ttm > 0 ? Number(c.totalNormalized) / ttm : 0,
        }))}
      />
      <p className="text-body-sm text-muted-foreground">
        {t("currencyCaption", { currency: stats.displayCurrency })}
      </p>
    </BentoBox>
  );
}

/** Cash interest: account interest with no paying instrument. It is part of this page's totals
 *  (`docs/years.md` "What income contains"); the per-instrument views leave it out. */
export function CashInterestBox({ stats }: { stats: IncomeStats }) {
  const t = useTranslations("Income");
  const locale = useLocale();
  const interest = stats.interest;
  // Response validation is off in production: an API without `interest` hides the box.
  if (!interest || !(Number(interest.lifetime) > 0)) return null;
  const m = (n: string) => formatMoney(Number(n), stats.displayCurrency, locale);
  return (
    <BentoBox title={t("cashInterest")} tone="side" wrapTitle>
      <p className="-mt-2 text-body-sm text-muted-foreground">{t("cashInterestNote")}</p>
      <KvRows
        rows={[
          { key: "ytd", label: t("thisYear"), value: m(interest.ytd) },
          { key: "ttm", label: t("ttm"), value: m(interest.ttm) },
          { key: "lifetime", label: t("lifetime"), value: m(interest.lifetime) },
        ]}
      />
    </BentoBox>
  );
}

/** What counts here: fixed text on what the page counts and in which currency. */
export function WhatCountsBox({ currency }: { currency: string }) {
  const t = useTranslations("Income");
  return (
    <BentoBox title={t("whatCountsTitle")} tone="side" wrapTitle>
      <p className="text-body-sm text-muted-foreground">{t("whatCountsBody")}</p>
      <p className="text-body-sm text-muted-foreground">{t("whatCountsCurrency", { currency })}</p>
    </BentoBox>
  );
}
