"use client";

import { useTranslations } from "next-intl";
import { useTableSort, type ColDef } from "@/lib/table-sort";
import { formatMoney } from "@/lib/utils";
import type { TaxCurrencyTotal, TaxDividendRow } from "@/lib/server-api";
import {
  TaxBody,
  TaxBox,
  TaxCell,
  TaxEmpty,
  TaxFoot,
  TaxHead,
  TaxLeadCell,
  TaxMainCell,
  TaxNote,
  TaxRow,
  TaxTable,
  TaxTh,
} from "./tax-table";

const dividendCols = (label: (r: TaxDividendRow) => string): ColDef<TaxDividendRow>[] => [
  { key: "source", get: label, type: "text" },
  { key: "gross", get: (r) => Number(r.gross), type: "numeric" },
  { key: "tax", get: (r) => Number(r.tax), type: "numeric" },
  { key: "net", get: (r) => Number(r.net), type: "numeric" },
];

/** "Investment income · tax withheld" table — per-instrument gross/tax/net for the tax year,
 *  aggregated from raw dividend/coupon/interest transactions (their `tax` field).
 *
 *  Unlike every other number on this screen, these amounts are NOT FX-converted (no rate
 *  lookup is available from the web tier) — each row renders in its OWN currency
 *  (`r.currency`), and the total row joins one amount per currency present rather than
 *  summing across currencies or mislabeling everything with the holder's display currency. */
export function DividendsTable({
  rows,
  totalsByCurrency,
  locale,
  year,
  className,
}: {
  rows: TaxDividendRow[];
  totalsByCurrency: TaxCurrencyTotal[];
  locale: string;
  year: number;
  className?: string;
}) {
  const t = useTranslations("Tax");
  const fmt = (n: string | number, currency: string) => formatMoney(Number(n), currency, locale);
  // One amount per currency, never summed across currencies: a line each from 760px, joined
  // with " · " on a phone.
  const joinTotals = (field: "gross" | "tax" | "net") =>
    totalsByCurrency.map((tc) => (
      <span
        key={tc.currency}
        className="whitespace-nowrap tab:block max-tab:not-last:after:content-['_·_']"
      >
        {fmt(tc[field], tc.currency)}
      </span>
    ));
  // Cash income with nothing to name it by reads "Cash interest · EUR", not the type key.
  const sourceLabel = (r: TaxDividendRow) => {
    if (!r.cashType) return r.symbol;
    const key = `cashSource.${r.cashType}`;
    const values = { currency: r.currency.toUpperCase() };
    // The cash-source type is dynamic: an unknown one falls back to a catalogue key, never
    // to the key path.
    return t.has(key) ? t(key, values) : t("cashSourceOther", values);
  };
  const sort = useTableSort<TaxDividendRow>(dividendCols(sourceLabel));
  const multiCurrency = totalsByCurrency.length > 1;

  return (
    <TaxBox title={t("dividendsTable.title")} className={className}>
      {rows.length === 0 ? (
        <TaxEmpty>{t("dividendsTable.empty", { year })}</TaxEmpty>
      ) : (
        <>
          <TaxTable
            caption={t("dividendsTable.title")}
            widths={[undefined, "7.5rem", "6.5rem", "7.5rem"]}
          >
            <TaxHead>
              <TaxTh colKey="source" sort={sort}>
                {t("dividendsTable.source")}
              </TaxTh>
              <TaxTh colKey="gross" sort={sort} align="end">
                {t("dividendsTable.gross")}
              </TaxTh>
              <TaxTh colKey="tax" sort={sort} align="end">
                {t("dividendsTable.tax")}
              </TaxTh>
              <TaxTh colKey="net" sort={sort} align="end">
                {t("dividendsTable.net")}
              </TaxTh>
            </TaxHead>
            <TaxBody>
              {sort.sort(rows).map((r, i) => (
                <TaxRow key={`${r.symbol}:${r.currency}:${i}`}>
                  <TaxLeadCell className="truncate font-semibold">{sourceLabel(r)}</TaxLeadCell>
                  <TaxCell numeric label={t("dividendsTable.gross")}>
                    {fmt(r.gross, r.currency)}
                  </TaxCell>
                  <TaxCell numeric label={t("dividendsTable.tax")}>
                    {Number(r.tax) !== 0 ? fmt(r.tax, r.currency) : "—"}
                  </TaxCell>
                  <TaxMainCell>{fmt(r.net, r.currency)}</TaxMainCell>
                </TaxRow>
              ))}
            </TaxBody>
            <TaxFoot>
              <TaxRow kind="total">
                <TaxLeadCell>{t("dividendsTable.total")}</TaxLeadCell>
                <TaxCell numeric label={t("dividendsTable.gross")}>
                  {joinTotals("gross")}
                </TaxCell>
                <TaxCell numeric label={t("dividendsTable.tax")}>
                  {joinTotals("tax")}
                </TaxCell>
                <TaxMainCell>{joinTotals("net")}</TaxMainCell>
              </TaxRow>
            </TaxFoot>
          </TaxTable>
          {multiCurrency && <TaxNote>{t("dividendsTable.perCurrency")}</TaxNote>}
        </>
      )}
    </TaxBox>
  );
}
