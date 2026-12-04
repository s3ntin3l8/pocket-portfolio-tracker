"use client";

import { ChevronRight } from "lucide-react";
import type { TaxDisposalLot, TaxDisposalRow } from "@/lib/server-api";
import { cn } from "@/lib/utils";
import type { TaxTranslator } from "./tax-cards";
import { TaxCell, TaxLeadCell, TaxMainCell, TaxRow } from "./tax-table";

/** The "Disposal" cell for an aggregate row — symbol + sell date, plus (when the
 *  disposal spans more than one FIFO lot) a muted "avg buy → sell · N lots" sub-line
 *  and a chevron affordance. Single-lot disposals render without either. */
export function DisposalCell({
  row,
  money,
  t,
  isOpen,
}: {
  row: TaxDisposalRow;
  money: (n: string | number) => string;
  t: TaxTranslator;
  isOpen: boolean;
}) {
  const hasLots = row.lots.length > 1;
  return (
    <TaxLeadCell>
      <span className={cn("relative block", hasLots && "pl-5")}>
        {hasLots && (
          <ChevronRight
            aria-hidden
            className={cn(
              "absolute left-0 top-1 size-4 text-muted-foreground transition-transform",
              isOpen && "rotate-90",
            )}
          />
        )}
        <span className="font-semibold tracking-[0.02em]">{row.symbol}</span>{" "}
        <span className="text-muted-foreground">{row.when}</span>
        {hasLots && (
          <span className="block text-body-sm text-muted-foreground">
            {t("disposals.lotsLine", {
              buy: money(row.avgBuyPrice),
              sell: money(row.sellPrice),
              count: row.lots.length,
            })}
          </span>
        )}
      </span>
    </TaxLeadCell>
  );
}

/** One consumed FIFO lot, rendered under its expanded aggregate row. `secondaryValue`
 *  is already money-formatted — the German table passes the lot's gain, the
 *  Indonesian table passes the lot's proceeds-based 0.1% tax share. */
export function LotRow({
  lot,
  money,
  proceedsLabel,
  secondaryValue,
  secondaryClassName,
}: {
  lot: TaxDisposalLot;
  money: (n: string | number) => string;
  /** The Proceeds column's heading, printed before the amount on a phone. */
  proceedsLabel: string;
  secondaryValue: string;
  secondaryClassName?: string;
}) {
  return (
    <TaxRow kind="sub">
      <TaxLeadCell>
        {lot.acqDate} · {lot.quantity} @ {money(lot.buyPrice)} → {money(lot.sellPrice)}
      </TaxLeadCell>
      <TaxCell numeric label={proceedsLabel}>
        {money(lot.proceeds)}
      </TaxCell>
      <TaxMainCell className={secondaryClassName}>{secondaryValue}</TaxMainCell>
    </TaxRow>
  );
}
