"use client";

import { useTranslations } from "next-intl";
import type { TaxDisposalRow } from "@/lib/server-api";
import { gainLossTextClass } from "@/lib/reports/report-colour";
import { cn, formatMoney } from "@/lib/utils";
import { useTableSort, type ColDef } from "@/lib/table-sort";
import {
  DisposalLinkCell,
  saleRowClass,
  LotsOverlay,
  RowChevron,
  lotsValue,
} from "./disposal-cells";
import { signedMoney, type TaxTranslator } from "./tax-cards";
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

const DISPOSAL_COLS: ColDef<TaxDisposalRow>[] = [
  { key: "disposal", get: (r) => `${r.symbol} ${r.when}`, type: "text" },
  { key: "proceeds", get: (r) => Number(r.proceeds), type: "numeric" },
  { key: "gain", get: (r) => Number(r.gain), type: "numeric" },
];

/** "Realized gains" (German regime): one row per sale (an ETF bought in several tranches and
 *  sold in one order is one row), gross gain with the Teilfreistellung amount that counts under
 *  it. A row opens its FIFO lots in the details overlay (`?lots=`). Reuses the trade log's
 *  per-leg proceeds/gain (no recomputation); `rows` is already scoped to the selected tax year. */
export function DisposalTable({
  rows,
  totalProceeds,
  totalGain,
  currency,
  locale,
  year,
  holderKey,
  holderName,
  tone,
  className,
}: {
  rows: TaxDisposalRow[];
  totalProceeds: string;
  totalGain: string;
  currency: string;
  locale: string;
  year: number;
  /** The holder these sales belong to (keys the overlay: the page may show several). */
  holderKey: string;
  holderName?: string;
  /** `side`: the quiet secondary box (the Evidence tier). */
  tone?: "main" | "side";
  className?: string;
}) {
  const t = useTranslations("Tax") as unknown as TaxTranslator;
  const money = (n: string | number) => formatMoney(Number(n), currency, locale);
  const sort = useTableSort<TaxDisposalRow>(DISPOSAL_COLS);
  return (
    <TaxBox title={t("disposals.title")} className={className} tone={tone}>
      <p className="-mt-1.5 text-body-sm text-muted-foreground">{t("disposals.subtitle")}</p>
      {rows.length === 0 ? (
        <TaxEmpty>{t("disposals.empty", { year })}</TaxEmpty>
      ) : (
        <TaxTable caption={t("disposals.title")} widths={[undefined, "9rem", "13rem"]}>
          <TaxHead>
            <TaxTh colKey="disposal" sort={sort}>
              {t("disposals.disposal")}
            </TaxTh>
            <TaxTh colKey="proceeds" sort={sort} align="end">
              {t("disposals.proceeds")}
            </TaxTh>
            <TaxTh colKey="gain" sort={sort} align="end">
              {t("disposals.gain")}
            </TaxTh>
          </TaxHead>
          <TaxBody>
            {sort.sort(rows).map((r) => (
              <TaxRow key={lotsValue(holderKey, r)} className={saleRowClass(r.lots)}>
                <DisposalLinkCell
                  row={r}
                  value={lotsValue(holderKey, r)}
                  money={money}
                  locale={locale}
                  t={t}
                />
                <TaxCell numeric label={t("disposals.proceeds")}>
                  {money(r.proceeds)}
                </TaxCell>
                <TaxMainCell>
                  <span className={cn("font-medium", gainLossTextClass(Number(r.gain)))}>
                    {signedMoney(r.gain, money)}
                  </span>
                  {r.lots.length > 0 && <RowChevron />}
                  {Number(r.tfRate) > 0 && (
                    <span className="block whitespace-normal text-body-sm text-muted-foreground">
                      {t("disposals.tfAdjusted", {
                        adjusted: signedMoney(r.gainAdjusted, money),
                        pct: Math.round(Number(r.tfRate) * 100),
                      })}
                    </span>
                  )}
                </TaxMainCell>
              </TaxRow>
            ))}
          </TaxBody>
          <TaxFoot>
            <TaxRow kind="total">
              <TaxLeadCell>{t("disposals.total")}</TaxLeadCell>
              <TaxCell numeric label={t("disposals.proceeds")}>
                {money(totalProceeds)}
              </TaxCell>
              <TaxMainCell className={gainLossTextClass(Number(totalGain))}>
                {signedMoney(totalGain, money)}
              </TaxMainCell>
            </TaxRow>
          </TaxFoot>
        </TaxTable>
      )}
      <LotsOverlay
        holderKey={holderKey}
        rows={rows}
        holderName={holderName}
        money={money}
        locale={locale}
        lead={(r) => ({
          label: t("lots.realized"),
          value: (
            <span className={gainLossTextClass(Number(r.gain))}>{signedMoney(r.gain, money)}</span>
          ),
          sub:
            Number(r.tfRate) > 0
              ? t("lots.afterTf", {
                  adjusted: signedMoney(r.gainAdjusted, money),
                  pct: Math.round(Number(r.tfRate) * 100),
                })
              : undefined,
        })}
        facts={(r) => [
          { label: t("disposals.proceeds"), value: money(r.proceeds) },
          { label: t("lots.cost"), value: money(r.cost) },
          {
            label: t("lots.gainGross"),
            value: signedMoney(r.gain, money),
            valueClassName: gainLossTextClass(Number(r.gain)),
          },
          ...(Number(r.tfRate) > 0
            ? [
                {
                  label: t("lots.tf"),
                  value: `${Math.round(Number(r.tfRate) * 100)}%`,
                },
              ]
            : []),
        ]}
      />
    </TaxBox>
  );
}
