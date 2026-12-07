"use client";

import { useTranslations } from "next-intl";
import type { IdDisposalTax } from "@portfolio/core";
import type { TaxDisposalLot } from "@/lib/server-api";
import { formatMoney } from "@/lib/utils";
import { useTableSort, type ColDef } from "@/lib/table-sort";
import {
  DisposalLinkCell,
  saleRowClass,
  LotsOverlay,
  RowChevron,
  lotsValue,
  type DisposalSummary,
} from "./disposal-cells";
import type { TaxTranslator } from "./tax-cards";
import {
  TaxBody,
  TaxBox,
  TaxCell,
  TaxEmpty,
  TaxFoot,
  TaxHead,
  TaxLeadCell,
  TaxMainCell,
  TaxRow,
  TaxTable,
  TaxTh,
} from "./tax-table";

const ID_SALES_COLS: ColDef<IdDisposalTax>[] = [
  { key: "disposal", get: (r) => `${r.symbol} ${r.when}`, type: "text" },
  { key: "proceeds", get: (r) => Number(r.proceeds), type: "numeric" },
  { key: "tax", get: (r) => Number(r.tax), type: "numeric" },
];

type SaleRow = DisposalSummary & { proceeds: string; tax: string };

const toSale = (r: IdDisposalTax): SaleRow => ({
  symbol: r.symbol,
  when: r.when,
  instrumentId: r.instrumentId ?? null,
  quantity: r.quantity ?? "0",
  avgBuyPrice: r.avgBuyPrice ?? "0",
  sellPrice: r.sellPrice ?? "0",
  lots: (r.lots ?? []) as TaxDisposalLot[],
  proceeds: r.proceeds,
  tax: r.tax,
});

/** "Share sales · 0.1% final" (Indonesian regime): one row per sale with its proceeds and the
 *  API's final tax. A row opens its FIFO lots in the details overlay (`?lots=`). */
export function IdSalesTable({
  rows,
  totalProceeds,
  totalSalesTax,
  currency,
  locale,
  year,
  holderKey,
  holderName,
  tone,
  className,
}: {
  rows: IdDisposalTax[];
  totalProceeds: string;
  totalSalesTax: string;
  currency: string;
  locale: string;
  year: number;
  holderKey: string;
  holderName?: string;
  /** `side`: the quiet secondary box (the Evidence tier). */
  tone?: "main" | "side";
  className?: string;
}) {
  const t = useTranslations("Tax") as unknown as TaxTranslator;
  const money = (n: string | number) => formatMoney(Number(n), currency, locale);
  const sort = useTableSort<IdDisposalTax>(ID_SALES_COLS);
  const sales = rows.map(toSale);
  return (
    <TaxBox title={t("id.sales.title")} className={className} tone={tone}>
      <p className="-mt-1.5 text-body-sm text-muted-foreground">{t("id.sales.subtitle")}</p>
      {rows.length === 0 ? (
        <TaxEmpty>{t("id.sales.empty", { year })}</TaxEmpty>
      ) : (
        <TaxTable caption={t("id.sales.title")} widths={[undefined, "10rem", "9rem"]}>
          <TaxHead>
            <TaxTh colKey="disposal" sort={sort}>
              {t("id.sales.disposal")}
            </TaxTh>
            <TaxTh colKey="proceeds" sort={sort} align="end">
              {t("id.sales.proceeds")}
            </TaxTh>
            <TaxTh colKey="tax" sort={sort} align="end">
              {t("id.sales.tax")}
            </TaxTh>
          </TaxHead>
          <TaxBody>
            {sort.sort(rows).map((raw) => {
              const r = toSale(raw);
              return (
                <TaxRow key={lotsValue(holderKey, r)} className={saleRowClass(r.lots)}>
                  <DisposalLinkCell
                    row={r}
                    value={lotsValue(holderKey, r)}
                    money={money}
                    locale={locale}
                    t={t}
                  />
                  <TaxCell numeric label={t("id.sales.proceeds")}>
                    {money(r.proceeds)}
                  </TaxCell>
                  <TaxMainCell>
                    {money(r.tax)}
                    {r.lots.length > 0 && <RowChevron />}
                  </TaxMainCell>
                </TaxRow>
              );
            })}
          </TaxBody>
          <TaxFoot>
            <TaxRow kind="total">
              <TaxLeadCell>{t("id.sales.total")}</TaxLeadCell>
              <TaxCell numeric label={t("id.sales.proceeds")}>
                {money(totalProceeds)}
              </TaxCell>
              <TaxMainCell>{money(totalSalesTax)}</TaxMainCell>
            </TaxRow>
          </TaxFoot>
        </TaxTable>
      )}
      <LotsOverlay
        holderKey={holderKey}
        rows={sales}
        holderName={holderName}
        money={money}
        locale={locale}
        lead={(r) => ({ label: t("id.sales.tax"), value: money(r.tax) })}
        facts={(r) => [
          { label: t("id.sales.proceeds"), value: money(r.proceeds) },
          { label: t("lots.quantity"), value: r.quantity },
        ]}
      />
    </TaxBox>
  );
}
