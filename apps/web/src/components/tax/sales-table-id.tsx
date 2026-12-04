"use client";

import { Fragment } from "react";
import { useTranslations } from "next-intl";
import { ID_SALES_TAX_RATE } from "@portfolio/core";
import type { IdDisposalTax } from "@portfolio/core";
import type { TaxDisposalLot } from "@/lib/server-api";
import { formatMoney } from "@/lib/utils";
import { useTableSort, type ColDef } from "@/lib/table-sort";
import { onActivateKey } from "@/lib/a11y";
import { useExpandedRows } from "./use-expanded-rows";
import { DisposalCell, LotRow } from "./disposal-cells";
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

/** "Share sales · 0.1% final" disposal table — the Indonesian counterpart to
 *  `DisposalTable`, same aggregate-row + collapsible-lot-detail treatment. Each
 *  lot's tax share is computed client-side (proceeds × 0.1%, the same flat rate
 *  `indonesianFinalTax` applies to the aggregate) since the core computation only
 *  prices the aggregate row, not individual lots. */
export function IdSalesTable({
  rows,
  totalProceeds,
  totalSalesTax,
  currency,
  locale,
  year,
  className,
}: {
  rows: IdDisposalTax[];
  totalProceeds: string;
  totalSalesTax: string;
  currency: string;
  locale: string;
  year: number;
  className?: string;
}) {
  const t = useTranslations("Tax") as unknown as TaxTranslator;
  const money = (n: string | number) => formatMoney(Number(n), currency, locale);
  const { expanded, toggle } = useExpandedRows();
  const sort = useTableSort<IdDisposalTax>(ID_SALES_COLS);
  const salesRate = Number(ID_SALES_TAX_RATE);
  return (
    <TaxBox title={t("id.sales.title")} className={className}>
      {rows.length === 0 ? (
        <TaxEmpty>{t("id.sales.empty", { year })}</TaxEmpty>
      ) : (
        <TaxTable caption={t("id.sales.title")} widths={[undefined, "10rem", "8rem"]}>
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
            {sort.sort(rows).map((r) => {
              const key = `${r.instrumentId ?? r.symbol}:${r.when}`;
              const lots = r.lots ?? [];
              const hasLots = lots.length > 1;
              const isOpen = expanded.has(key);
              return (
                <Fragment key={key}>
                  <TaxRow
                    className={hasLots ? "cursor-pointer hover:bg-muted/50" : undefined}
                    tabIndex={hasLots ? 0 : undefined}
                    aria-expanded={hasLots ? isOpen : undefined}
                    onClick={hasLots ? () => toggle(key) : undefined}
                    onKeyDown={hasLots ? onActivateKey(() => toggle(key)) : undefined}
                  >
                    <DisposalCell
                      row={{
                        symbol: r.symbol,
                        when: r.when,
                        instrumentId: r.instrumentId ?? null,
                        proceeds: r.proceeds,
                        gain: "0",
                        tfRate: "0",
                        gainAdjusted: "0",
                        quantity: r.quantity ?? "0",
                        avgBuyPrice: r.avgBuyPrice ?? "0",
                        sellPrice: r.sellPrice ?? "0",
                        lots: lots as TaxDisposalLot[],
                      }}
                      money={money}
                      t={t}
                      isOpen={isOpen}
                    />
                    <TaxCell numeric label={t("id.sales.proceeds")}>
                      {money(r.proceeds)}
                    </TaxCell>
                    <TaxMainCell>{money(r.tax)}</TaxMainCell>
                  </TaxRow>
                  {isOpen &&
                    lots.map((lot, li) => (
                      <LotRow
                        key={`${key}:lot:${li}`}
                        lot={lot as TaxDisposalLot}
                        money={money}
                        proceedsLabel={t("id.sales.proceeds")}
                        secondaryValue={money((Number(lot.proceeds) * salesRate).toFixed(2))}
                      />
                    ))}
                </Fragment>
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
    </TaxBox>
  );
}
