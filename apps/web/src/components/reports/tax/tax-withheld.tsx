"use client";

import { TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { TaxYearSummary } from "@portfolio/api-client";
import { ReportBreakdown } from "@/components/reports/frame/report-slots";
import { ReportDetailLink, ReportDetailOverlay } from "@/components/reports/frame/report-detail";
import { KvRows } from "@/components/tax/tax-cards";
import { RowChevron } from "@/components/tax/disposal-cells";
import { cn, formatMoney } from "@/lib/utils";
import { TaxTransactionsList } from "./tax-transactions-list";

/** The search params of the two drill-downs (STRUCTURE-reports round 7, "Tier: Tax withheld"). */
export const WITHHELD_PARAM = "wh";
export const COUNTRY_PARAM = "cty";

export const WITHHELD_KINDS = [
  "kapitalertragsteuer",
  "solidaritaetszuschlag",
  "kirchensteuer",
  "quellensteuer",
  "notItemised",
] as const;
export type WithheldKind = (typeof WITHHELD_KINDS)[number];

/** The value of the unknown-country bucket in `?cty=` (the API's `country: null`). */
export const UNKNOWN_COUNTRY = "unknown";

/** `holderKey~rest` → `rest` when it belongs to this holder (the page may show several). */
export function ownValue(value: string, holderKey: string): string | null {
  const prefix = `${holderKey}~`;
  return value.startsWith(prefix) ? value.slice(prefix.length) : null;
}

/** A country's name in the page's language ("US" → "United States"); the code if unknown. */
export function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** A linked row of a drill-down list: the label (and a line under it), the amount, a chevron. */
function LinkRow({
  param,
  value,
  label,
  sub,
  amount,
}: {
  param: string;
  value: string | null;
  label: string;
  sub?: string;
  amount: string;
}) {
  const body = (
    <>
      <span className="grid min-w-0">
        <span className="font-medium">{label}</span>
        {sub && <span className="text-body-sm text-muted-foreground">{sub}</span>}
      </span>
      <span className="tabular whitespace-nowrap font-medium">
        {amount}
        {value && <RowChevron />}
      </span>
    </>
  );
  const row = "flex min-h-hit min-w-0 items-center justify-between gap-3 border-t border-line py-2";
  return (
    <li>
      {value ? (
        <ReportDetailLink
          param={param}
          value={value}
          className={cn(
            row,
            "-mx-1 rounded-sm px-1 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          )}
        >
          {body}
        </ReportDetailLink>
      ) : (
        <div className={row}>{body}</div>
      )}
    </li>
  );
}

/**
 * "Tax withheld by kind" (German regime, the year summary's `withheld`): Kapitalertragsteuer,
 * Solidaritätszuschlag, Kirchensteuer, foreign withholding and the amounts without a breakdown,
 * each opening the payments it was taken from (`?wh=`, the API's `withheld.transactionIds`).
 */
export function WithheldByKind({
  withheld,
  currency,
  year,
  holderKey,
  holderName,
  className,
}: {
  withheld: TaxYearSummary["withheld"];
  currency: string;
  year: number;
  holderKey: string;
  holderName?: string;
  className?: string;
}) {
  const t = useTranslations("Tax.drill");
  const locale = useLocale();
  const money = (n: string) => formatMoney(Number(n), currency, locale);
  // A closed map, not a template-literal key, so every label is checked at build time.
  const labels: Record<WithheldKind, string> = {
    kapitalertragsteuer: t("kinds.kapitalertragsteuer"),
    solidaritaetszuschlag: t("kinds.solidaritaetszuschlag"),
    kirchensteuer: t("kinds.kirchensteuer"),
    quellensteuer: t("kinds.quellensteuer"),
    notItemised: t("kinds.notItemised"),
  };
  const label = (k: WithheldKind) => labels[k];
  const sub = (k: WithheldKind) =>
    k === "quellensteuer"
      ? t("kinds.quellensteuerSub")
      : k === "notItemised"
        ? t("kinds.notItemisedSub")
        : undefined;
  const { itemised, notItemised } = withheld.transactions;
  const findKind = (v: string): WithheldKind | null => {
    const own = ownValue(v, holderKey);
    return own && (WITHHELD_KINDS as readonly string[]).includes(own)
      ? (own as WithheldKind)
      : null;
  };

  return (
    <ReportBreakdown title={t("withheldTitle")} className={className}>
      <p className="-mt-1.5 text-body-sm text-muted-foreground">{t("withheldDesc", { year })}</p>
      <ul className="grid">
        {WITHHELD_KINDS.map((k) => (
          <LinkRow
            key={k}
            param={WITHHELD_PARAM}
            value={withheld.transactionIds[k].length > 0 ? `${holderKey}~${k}` : null}
            label={label(k)}
            sub={sub(k)}
            amount={money(withheld[k])}
          />
        ))}
      </ul>
      <div className="flex items-baseline justify-between gap-3 border-t border-line-strong pt-2.5 font-medium">
        <span>{t("withheldTotal")}</span>
        <span className="tabular">{money(withheld.total)}</span>
      </div>
      {notItemised > 0 ? (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-strip px-3.5 py-3 text-body-sm shadow-[inset_0_0_0_1px_var(--line-strong)]"
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{t("notItemisedNote", { count: notItemised, itemised })}</span>
        </div>
      ) : itemised > 0 ? (
        <p className="text-body-sm text-muted-foreground">
          {t("allItemised", { count: itemised })}
        </p>
      ) : null}

      <ReportDetailOverlay
        param={WITHHELD_PARAM}
        title={(v) => {
          const k = findKind(v);
          return k ? label(k) : "";
        }}
        description={(v) => {
          const k = findKind(v);
          if (!k) return null;
          const line = t("overlayDesc", { amount: money(withheld[k]), year });
          return holderName ? `${holderName} · ${line}` : line;
        }}
      >
        {(v) => {
          const k = findKind(v);
          const ids = k ? withheld.transactionIds[k] : [];
          if (!k || ids.length === 0) return null;
          return (
            <>
              <KvRows rows={[{ label: label(k), value: money(withheld[k]), sub: sub(k) }]} />
              {k === "notItemised" && (
                <p className="text-body-sm text-muted-foreground">{t("notItemisedExplain")}</p>
              )}
              <TaxTransactionsList key={v} ids={ids} label={label(k)} />
            </>
          );
        }}
      </ReportDetailOverlay>
    </ReportBreakdown>
  );
}

/**
 * "Foreign tax by country" (German regime, the year summary's `foreignTax`): withheld abroad, what
 * can be credited and what this estimate credits, per source country (unknown last, as the API
 * sorts it); each country opens its payments (`?cty=`). Under it, the foreign tax the bank already
 * credited, which no source document carries: said in plain words, never guessed.
 */
export function ForeignTaxByCountry({
  foreignTax,
  currency,
  year,
  holderKey,
  holderName,
  showBankCredited = true,
  note,
  className,
}: {
  foreignTax: TaxYearSummary["foreignTax"];
  currency: string;
  year: number;
  holderKey: string;
  holderName?: string;
  /** The "already credited by the bank" row; off where the page shows it elsewhere (the
   *  tax-return figures carry it in their lead list). */
  showBankCredited?: boolean;
  /** A line under the countries (the tax-return figures say how the credit was shared out). */
  note?: React.ReactNode;
  className?: string;
}) {
  const t = useTranslations("Tax.drill");
  const locale = useLocale();
  const money = (n: string) => formatMoney(Number(n), currency, locale);
  const keyOf = (c: string | null) => c ?? UNKNOWN_COUNTRY;
  const nameOf = (c: string | null) => (c ? countryName(c, locale) : t("countryUnknown"));
  const findCountry = (v: string) => {
    const own = ownValue(v, holderKey);
    return own === null ? undefined : foreignTax.byCountry.find((c) => keyOf(c.country) === own);
  };
  const facts = (c: Omit<TaxYearSummary["foreignTax"], "byCountry" | "bankCredited">) => [
    { label: t("foreignWithheld"), value: money(c.withheld) },
    { label: t("creditable"), value: money(c.creditableBeforeCap) },
    { label: t("credited"), value: money(c.credited), sub: t("creditedSub") },
    { label: t("notCredited"), value: money(c.notCreditable) },
  ];

  return (
    <ReportBreakdown title={t("foreignTitle")} className={className}>
      <p className="-mt-1.5 text-body-sm text-muted-foreground">{t("foreignDesc")}</p>
      {foreignTax.byCountry.length === 0 ? (
        <p className="rounded-strip bg-muted px-4 py-4 text-center text-body-sm text-muted-foreground">
          {t("foreignEmpty", { year })}
        </p>
      ) : (
        <>
          <ul className="grid">
            {foreignTax.byCountry.map((c) => (
              <LinkRow
                key={keyOf(c.country)}
                param={COUNTRY_PARAM}
                value={c.transactionIds.length > 0 ? `${holderKey}~${keyOf(c.country)}` : null}
                label={nameOf(c.country)}
                sub={t("countryLine", {
                  creditable: money(c.creditableBeforeCap),
                  credited: money(c.credited),
                })}
                amount={money(c.withheld)}
              />
            ))}
          </ul>
          <KvRows
            className="[&>div:first-child]:border-line-strong"
            rows={[
              {
                label: t("foreignTotal"),
                value: money(foreignTax.withheld),
                sub: t("countryLine", {
                  creditable: money(foreignTax.creditableBeforeCap),
                  credited: money(foreignTax.credited),
                }),
              },
            ]}
          />
        </>
      )}
      {note && foreignTax.byCountry.length > 0 && (
        <p className="text-body-sm text-muted-foreground">{note}</p>
      )}
      {/* `bankCredited` is always unavailable: no broker's tax components carry it. */}
      {showBankCredited && (
        <div className="grid gap-0.5 border-t border-line pt-2.5" data-testid="bank-credited">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-body-sm">{t("bankCredited")}</span>
            <span className="font-medium">{t("notKnown")}</span>
          </div>
          <p className="text-body-sm text-muted-foreground">{t("bankCreditedWhy")}</p>
        </div>
      )}

      <ReportDetailOverlay
        param={COUNTRY_PARAM}
        title={(v) => {
          const c = findCountry(v);
          return c ? nameOf(c.country) : "";
        }}
        description={(v) => {
          const c = findCountry(v);
          if (!c) return null;
          const line = t("countryOverlayDesc", { year });
          return holderName ? `${holderName} · ${line}` : line;
        }}
      >
        {(v) => {
          const c = findCountry(v);
          if (!c || c.transactionIds.length === 0) return null;
          return (
            <>
              <KvRows rows={facts(c)} />
              {c.country === null && (
                <p className="text-body-sm text-muted-foreground">{t("countryUnknownWhy")}</p>
              )}
              <TaxTransactionsList key={v} ids={c.transactionIds} label={nameOf(c.country)} />
            </>
          );
        }}
      </ReportDetailOverlay>
    </ReportBreakdown>
  );
}
