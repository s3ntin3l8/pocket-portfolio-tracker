"use client";

import { useLocale, useTranslations } from "next-intl";
import type { YearLedger } from "@portfolio/api-client";
import { ReportBreakdown } from "@/components/reports/frame/report-slots";
import { signedMoney } from "@/components/tax/tax-cards";
import {
  TaxBody,
  TaxCell,
  TaxHead,
  TaxLeadCell,
  TaxMainCell,
  TaxNote,
  TaxRow,
  TaxTable,
  TaxTh,
} from "@/components/tax/tax-table";
import { ScopeLink } from "@/components/scope-link";
import { RowChevron } from "@/components/tax/disposal-cells";
import { gainLossTextClass } from "@/lib/reports/report-colour";
import { taxReturnHref } from "@/lib/reports/tax-return";
import { cn, formatMoney } from "@/lib/utils";

/**
 * "By year" (German regime): the person's year ledger (`/networth/years?holderId=`,
 * docs/years.md), newest first. Realized gains, income received (gross, cash interest
 * included), the allowance used and the estimated tax are each the ledger's own figure for that
 * year; a year without an estimate shows "—" and the reason under the table. Every year is
 * computed with the year's holder settings where set, else today's (`basis.currentSettings`),
 * which the footnote says. With `returnFor`, each finished year opens that person's figures for
 * the tax return.
 */
export function TaxByYear({
  ledger,
  holderName,
  returnFor,
  className,
}: {
  ledger: YearLedger;
  /** Whose tax-return figures a finished year opens (a person: the figures are per person). */
  returnFor?: { holderId: string; currentYear: number };
  /** Whose ledger it is ("Sample Investor, every depot"), when the page has several people. */
  holderName?: string;
  className?: string;
}) {
  const t = useTranslations("Tax.ledger");
  const locale = useLocale();
  const money = (n: string | number) => formatMoney(Number(n), ledger.currency, locale);
  const rows = [...ledger.years].sort((a, b) => b.year - a.year);
  if (rows.length === 0) return null;
  const reasons = new Set(rows.flatMap((r) => (r.tax.unavailable ? [r.tax.unavailable] : [])));
  const partial = rows.some((r) => r.tax.partial);
  const dash = <span className="text-muted-foreground">—</span>;

  return (
    <ReportBreakdown title={t("title")} className={className}>
      <p className="-mt-1.5 text-body-sm text-muted-foreground">
        {holderName
          ? t("whoHolder", { name: holderName })
          : reasons.has("holder_level")
            ? t("whoDepot")
            : t("whoAll")}
      </p>
      <TaxTable caption={t("title")} widths={["6rem", undefined, undefined, undefined, undefined]}>
        <TaxHead>
          <TaxTh colKey="year">{t("year")}</TaxTh>
          <TaxTh colKey="realized" align="end">
            {t("realized")}
          </TaxTh>
          <TaxTh colKey="income" align="end">
            {t("income")}
          </TaxTh>
          <TaxTh colKey="allowance" align="end">
            {t("allowanceUsed")}
          </TaxTh>
          <TaxTh colKey="tax" align="end">
            {t("tax")}
          </TaxTh>
        </TaxHead>
        <TaxBody>
          {rows.map((y) => {
            const realized = Number(y.realizedGains);
            return (
              <TaxRow key={y.year}>
                <TaxLeadCell>
                  {returnFor && !y.ytd ? (
                    <ScopeLink
                      href={taxReturnHref(returnFor.holderId, y.year, returnFor.currentYear)}
                      aria-label={t("openReturn", { year: y.year })}
                      className="inline-flex min-h-hit items-center gap-1 rounded-sm font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {y.year}
                      <RowChevron />
                    </ScopeLink>
                  ) : (
                    <span className="font-semibold">{y.year}</span>
                  )}
                  {y.ytd && (
                    <span className="ml-2 inline-block rounded-pill px-2 text-body-sm text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
                      {t("ytd")}
                    </span>
                  )}
                </TaxLeadCell>
                <TaxCell numeric label={t("realized")}>
                  {realized === 0 ? (
                    dash
                  ) : (
                    <span className={gainLossTextClass(realized)}>
                      {signedMoney(y.realizedGains, money)}
                    </span>
                  )}
                </TaxCell>
                <TaxCell numeric label={t("income")}>
                  {Number(y.income.gross) === 0 ? dash : money(y.income.gross)}
                </TaxCell>
                <TaxCell numeric label={t("allowanceUsed")}>
                  {y.tax.allowanceUsed == null ? dash : money(y.tax.allowanceUsed)}
                </TaxCell>
                <TaxMainCell className={cn(y.tax.estimated == null && "text-muted-foreground")}>
                  {y.tax.estimated == null ? "—" : money(y.tax.estimated)}
                </TaxMainCell>
              </TaxRow>
            );
          })}
        </TaxBody>
      </TaxTable>
      {reasons.has("holder_level") && <TaxNote>{t("unavailable.holder_level")}</TaxNote>}
      {reasons.has("no_tax_allowance") && <TaxNote>{t("unavailable.no_tax_allowance")}</TaxNote>}
      {partial && <TaxNote>{t("partial")}</TaxNote>}
      <TaxNote>{t("basis")}</TaxNote>
    </ReportBreakdown>
  );
}
