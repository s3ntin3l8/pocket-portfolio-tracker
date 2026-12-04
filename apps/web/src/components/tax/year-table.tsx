"use client";

import { useTranslations } from "next-intl";
import { useTableSort, type ColDef } from "@/lib/table-sort";
import { signToneClass } from "@/lib/tone";
import { formatMoney } from "@/lib/utils";
import type { TaxYearRow } from "@/lib/server-api";
import type { IdYearTax } from "@portfolio/core";
import { signedMoney } from "./tax-cards";
import {
  TaxBody,
  TaxBox,
  TaxCell,
  TaxHead,
  TaxLeadCell,
  TaxMainCell,
  TaxNote,
  TaxRow,
  TaxTable,
  TaxTh,
} from "./tax-table";

const BY_YEAR_COLS: ColDef<TaxYearRow>[] = [
  { key: "year", get: (r) => r.year, type: "numeric" },
  { key: "realized", get: (r) => Number(r.realized), type: "numeric" },
  { key: "dividends", get: (r) => Number(r.dividends), type: "numeric" },
  { key: "fsaUsed", get: (r) => Number(r.fsaUsed), type: "numeric" },
  { key: "tax", get: (r) => Number(r.tax), type: "numeric" },
];

/** A realized-gains cell: signed and toned, "—" for a year without any. */
function realizedCell(n: string, money: (n: string | number) => string) {
  return Number(n) === 0 ? "—" : signedMoney(n, money);
}

/** "By year" table — union of years with realized gains or dividend/interest income,
 *  newest first, plus a per-year estimated tax figure. See `loadTaxYearDetail`'s doc
 *  comment for the estimate's known limits (not TF-adjusted, current allowance applied
 *  uniformly to history). */
export function ByYearTable({
  rows,
  currency,
  locale,
  className,
}: {
  rows: TaxYearRow[];
  currency: string;
  locale: string;
  className?: string;
}) {
  const t = useTranslations("Tax");
  const fmt = (n: string | number) => formatMoney(Number(n), currency, locale);
  const sort = useTableSort<TaxYearRow>(BY_YEAR_COLS);
  if (rows.length === 0) return null;

  return (
    <TaxBox title={t("byYear.title")} className={className}>
      <TaxTable
        caption={t("byYear.title")}
        widths={["5rem", undefined, undefined, undefined, undefined]}
      >
        <TaxHead>
          <TaxTh colKey="year" sort={sort}>
            {t("byYear.year")}
          </TaxTh>
          <TaxTh colKey="realized" sort={sort} align="end">
            {t("byYear.realized")}
          </TaxTh>
          <TaxTh colKey="dividends" sort={sort} align="end">
            {t("byYear.dividends")}
          </TaxTh>
          <TaxTh colKey="fsaUsed" sort={sort} align="end">
            {t("byYear.fsaUsed")}
          </TaxTh>
          <TaxTh colKey="tax" sort={sort} align="end">
            {t("byYear.tax")}
          </TaxTh>
        </TaxHead>
        <TaxBody>
          {sort.sort(rows).map((y) => (
            <TaxRow key={y.year}>
              <TaxLeadCell className="font-semibold">{y.year}</TaxLeadCell>
              <TaxCell numeric label={t("byYear.realized")}>
                <span className={signToneClass(Number(y.realized))}>
                  {realizedCell(y.realized, fmt)}
                </span>
              </TaxCell>
              <TaxCell numeric label={t("byYear.dividends")}>
                {fmt(y.dividends)}
              </TaxCell>
              <TaxCell numeric label={t("byYear.fsaUsed")}>
                {fmt(y.fsaUsed)}
              </TaxCell>
              <TaxMainCell>{fmt(y.tax)}</TaxMainCell>
            </TaxRow>
          ))}
        </TaxBody>
      </TaxTable>
      {/* The selected year's row comes from the allowance calculation: income and
          realized gains are Tf-adjusted, and loss netting lands in FSA used / the tax.
          Earlier rows are gross estimates (see loadTaxYearDetail). Two bases in one
          table — so say so rather than let the rows read as comparable. */}
      <TaxNote>{t("byYear.note")}</TaxNote>
    </TaxBox>
  );
}

const ID_BY_YEAR_COLS: ColDef<IdYearTax>[] = [
  { key: "year", get: (r) => r.year, type: "numeric" },
  { key: "realized", get: (r) => Number(r.realized), type: "numeric" },
  { key: "income", get: (r) => Number(r.income), type: "numeric" },
  { key: "foreignIncome", get: (r) => Number(r.foreignIncome), type: "numeric" },
  { key: "tax", get: (r) => Number(r.tax), type: "numeric" },
];

/** "By year" table for the Indonesian view — Est. tax is real for every year (proceeds
 *  × 0.1% + each year's Indonesian income at its category's final rate, at today's rates),
 *  unlike the German table which only has a precise figure for the selected year. Foreign
 *  income is shown in its own column and is not in Est. tax. */
export function IdByYearTable({
  rows,
  currency,
  locale,
  className,
}: {
  rows: IdYearTax[];
  currency: string;
  locale: string;
  className?: string;
}) {
  const t = useTranslations("Tax");
  const fmt = (n: string | number) => formatMoney(Number(n), currency, locale);
  const sort = useTableSort<IdYearTax>(ID_BY_YEAR_COLS);
  if (rows.length === 0) return null;

  return (
    <TaxBox title={t("id.byYear.title")} className={className}>
      <TaxTable
        caption={t("id.byYear.title")}
        widths={["4rem", undefined, undefined, undefined, undefined]}
      >
        <TaxHead>
          <TaxTh colKey="year" sort={sort}>
            {t("id.byYear.year")}
          </TaxTh>
          <TaxTh colKey="realized" sort={sort} align="end">
            {t("id.byYear.realized")}
          </TaxTh>
          <TaxTh colKey="income" sort={sort} align="end">
            {t("id.byYear.income")}
          </TaxTh>
          <TaxTh colKey="foreignIncome" sort={sort} align="end">
            {t("id.byYear.foreignIncome")}
          </TaxTh>
          <TaxTh colKey="tax" sort={sort} align="end">
            {t("id.byYear.tax")}
          </TaxTh>
        </TaxHead>
        <TaxBody>
          {sort.sort(rows).map((y) => (
            <TaxRow key={y.year}>
              <TaxLeadCell className="font-semibold">{y.year}</TaxLeadCell>
              <TaxCell numeric label={t("id.byYear.realized")}>
                <span className={signToneClass(Number(y.realized))}>
                  {realizedCell(y.realized, fmt)}
                </span>
              </TaxCell>
              <TaxCell numeric label={t("id.byYear.income")}>
                {fmt(y.income)}
              </TaxCell>
              <TaxCell numeric label={t("id.byYear.foreignIncome")}>
                {fmt(y.foreignIncome)}
              </TaxCell>
              <TaxMainCell>{fmt(y.tax)}</TaxMainCell>
            </TaxRow>
          ))}
        </TaxBody>
      </TaxTable>
    </TaxBox>
  );
}
