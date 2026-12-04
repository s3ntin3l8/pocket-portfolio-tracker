"use client";

import { Fragment } from "react";
import { useTranslations } from "next-intl";
import type { TaxDisposalRow } from "@/lib/server-api";
import { signToneClass } from "@/lib/tone";
import { cn, formatMoney } from "@/lib/utils";
import { useTableSort, type ColDef } from "@/lib/table-sort";
import { onActivateKey } from "@/lib/a11y";
import { useExpandedRows } from "./use-expanded-rows";
import { DisposalCell, LotRow } from "./disposal-cells";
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

/** "Realized gains · Abgeltungsteuer" disposal table — one row per aggregate disposal
 *  (an ETF bought in several tranches, sold in one order collapses to a single row
 *  with an avg buy → sell summary); expand to see the individual FIFO lots. Reuses the
 *  trade log's per-leg proceeds/gain (no recomputation); `rows` is already scoped to
 *  the selected tax year. */
export function DisposalTable({
  rows,
  totalProceeds,
  totalGain,
  currency,
  locale,
  year,
  className,
}: {
  rows: TaxDisposalRow[];
  totalProceeds: string;
  totalGain: string;
  currency: string;
  locale: string;
  year: number;
  className?: string;
}) {
  const t = useTranslations("Tax") as unknown as TaxTranslator;
  const money = (n: string | number) => formatMoney(Number(n), currency, locale);
  const { expanded, toggle } = useExpandedRows();
  const sort = useTableSort<TaxDisposalRow>(DISPOSAL_COLS);
  return (
    <TaxBox title={t("disposals.title")} className={className}>
      <p className="-mt-1.5 text-body-sm text-muted-foreground">{t("disposals.subtitle")}</p>
      {rows.length === 0 ? (
        <TaxEmpty>{t("disposals.empty", { year })}</TaxEmpty>
      ) : (
        <TaxTable caption={t("disposals.title")} widths={[undefined, "9rem", "11rem"]}>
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
            {sort.sort(rows).map((r) => {
              const key = `${r.instrumentId ?? r.symbol}:${r.when}`;
              const hasLots = r.lots.length > 1;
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
                    <DisposalCell row={r} money={money} t={t} isOpen={isOpen} />
                    <TaxCell numeric label={t("disposals.proceeds")}>
                      {money(r.proceeds)}
                    </TaxCell>
                    <TaxMainCell>
                      <span className={cn("font-medium", signToneClass(Number(r.gain)))}>
                        {signedMoney(r.gain, money)}
                      </span>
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
                  {isOpen &&
                    r.lots.map((lot, li) => (
                      <LotRow
                        key={`${key}:lot:${li}`}
                        lot={lot}
                        money={money}
                        proceedsLabel={t("disposals.proceeds")}
                        secondaryValue={signedMoney(lot.gain, money)}
                        secondaryClassName={signToneClass(Number(lot.gain))}
                      />
                    ))}
                </Fragment>
              );
            })}
          </TaxBody>
          <TaxFoot>
            <TaxRow kind="total">
              <TaxLeadCell>{t("disposals.total")}</TaxLeadCell>
              <TaxCell numeric label={t("disposals.proceeds")}>
                {money(totalProceeds)}
              </TaxCell>
              <TaxMainCell className={signToneClass(Number(totalGain))}>
                {signedMoney(totalGain, money)}
              </TaxMainCell>
            </TaxRow>
          </TaxFoot>
        </TaxTable>
      )}
    </TaxBox>
  );
}
