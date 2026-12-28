"use client";

import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { ReportDetailLink, ReportDetailOverlay } from "@/components/reports/frame/report-detail";
import type { TaxDisposalLot } from "@/lib/server-api";
import { gainLossTextClass } from "@/lib/reports/report-colour";
import { cn, formatDate } from "@/lib/utils";
import { KvRows, signedMoney, type KvRow, type TaxTranslator } from "./tax-cards";
import { TaxLeadCell } from "./tax-table";

/** The search param a sale's lots open in (STRUCTURE-reports round 6, "Tax: three tiers"). */
export const LOTS_PARAM = "lots";

/** One sale as both realized-gains tables list it (German and Indonesian). */
export interface DisposalSummary {
  symbol: string;
  when: string;
  instrumentId?: string | null;
  quantity: string;
  avgBuyPrice: string;
  sellPrice: string;
  lots: readonly TaxDisposalLot[];
}

/** A sale's key within one holder: the same `instrument:date` key core's `taxYearDetail` groups on. */
export const disposalKey = (r: { instrumentId?: string | null; symbol: string; when: string }) =>
  `${r.instrumentId ?? r.symbol}:${r.when}`;

/** The overlay value: the holder (ids only, a page may show several holders) and the sale. */
export const lotsValue = (holderKey: string, r: Parameters<typeof disposalKey>[0]) =>
  `${holderKey}~${disposalKey(r)}`;

/** Whether a sale carries its lots (only then does it open the overlay). */
const hasLots = (r: object) => "lots" in r && Array.isArray(r.lots) && r.lots.length > 0;

/** The sale `value` names, if it belongs to `holderKey` (another holder's overlay stays shut). */
export function findDisposal<T extends Parameters<typeof disposalKey>[0]>(
  value: string,
  holderKey: string,
  rows: readonly T[],
): T | undefined {
  const prefix = `${holderKey}~`;
  if (!value.startsWith(prefix)) return undefined;
  const key = value.slice(prefix.length);
  return rows.find((r) => disposalKey(r) === key && hasLots(r));
}

/**
 * The "Sale" cell: symbol and sell date, then the lots line. The cell holds the row's link to
 * its lots (`?lots=`), stretched over the whole row, so the row is one target and the link has a
 * real href (open in a new tab, copy).
 */
export function DisposalLinkCell({
  row,
  value,
  money,
  locale,
  t,
}: {
  row: DisposalSummary;
  value: string;
  money: (n: string | number) => string;
  locale: string;
  t: TaxTranslator;
}) {
  // No lots to show (e.g. the merged Indonesian payload of several holders): no link.
  if (row.lots.length === 0) {
    return (
      <TaxLeadCell>
        <span className="font-semibold tracking-[0.02em]">{row.symbol}</span>{" "}
        <span className="text-muted-foreground">{formatDate(row.when, locale)}</span>
      </TaxLeadCell>
    );
  }
  return (
    <TaxLeadCell>
      <ReportDetailLink
        param={LOTS_PARAM}
        value={value}
        className="block rounded-sm after:absolute after:inset-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="font-semibold tracking-[0.02em]">{row.symbol}</span>{" "}
        <span className="text-muted-foreground">{formatDate(row.when, locale)}</span>
        <span className="block text-body-sm text-muted-foreground">
          {t("disposals.lotsLine", {
            buy: money(row.avgBuyPrice),
            sell: money(row.sellPrice),
            count: row.lots.length,
          })}
        </span>
      </ReportDetailLink>
    </TaxLeadCell>
  );
}

/** The chevron at a linked row's end (decorative: the row's link carries the name). */
export function RowChevron() {
  return (
    <ChevronRight
      aria-hidden
      className="ml-1 inline size-4 align-[-3px] text-muted-foreground max-tab:hidden"
    />
  );
}

/** The row class of a sale that opens its lots: the stretched link's anchor, a hover tint. */
export const LINKED_ROW = "relative cursor-pointer hover:bg-muted/50";

/** The row class for a sale: linked only when it has lots to open. */
export const saleRowClass = (lots: readonly unknown[]) =>
  lots.length > 0 ? LINKED_ROW : undefined;

/**
 * A sale's lots in the shared details overlay (`?lots=`): what it realized, then every FIFO lot
 * it consumed (bought on, quantity at buy → sell price, gain). `facts` are the sale's own figures
 * (proceeds, cost, Teilfreistellung; or the Indonesian 0.1% tax), all from the API.
 */
export function LotsOverlay<T extends DisposalSummary>({
  holderKey,
  rows,
  holderName,
  money,
  locale,
  lead,
  facts,
}: {
  holderKey: string;
  rows: readonly T[];
  /** Whose sale it is (shown under the title when the page has several holders). */
  holderName?: string;
  money: (n: string | number) => string;
  locale: string;
  /** The overlay's lead figure for a sale. */
  lead: (row: T) => { label: string; value: React.ReactNode; sub?: React.ReactNode };
  facts: (row: T) => readonly KvRow[];
}) {
  const t = useTranslations("Tax") as unknown as TaxTranslator;
  const find = (v: string) => findDisposal(v, holderKey, rows);
  return (
    <ReportDetailOverlay
      param={LOTS_PARAM}
      title={(v) => {
        const r = find(v);
        return r ? t("lots.title", { symbol: r.symbol, date: formatDate(r.when, locale) }) : "";
      }}
      description={(v) => {
        const r = find(v);
        if (!r) return null;
        const lots = t("lots.count", { count: r.lots.length });
        return holderName ? `${holderName} · ${lots}` : lots;
      }}
    >
      {(v) => {
        const r = find(v);
        if (!r) return null;
        const head = lead(r);
        return (
          <>
            <div className="grid gap-0.5">
              <span className="text-body-sm text-muted-foreground">{head.label}</span>
              <p className="tabular text-hero font-light">{head.value}</p>
              {head.sub && <span className="text-body-sm text-muted-foreground">{head.sub}</span>}
            </div>
            <KvRows rows={facts(r)} />
            <section aria-labelledby={`lots-${holderKey}`} className="grid">
              <h3
                id={`lots-${holderKey}`}
                className="pb-1.5 text-body-sm font-semibold uppercase tracking-label text-muted-foreground"
              >
                {t("lots.heading")}
              </h3>
              <ul className="grid">
                {r.lots.map((lot, i) => (
                  <li
                    key={`${lot.acqDate}:${i}`}
                    className="flex min-w-0 items-baseline justify-between gap-3 border-t border-line py-2"
                  >
                    <span className="grid min-w-0">
                      <span className="font-medium">
                        {t("lots.bought", { date: formatDate(lot.acqDate, locale) })}
                      </span>
                      <span className="tabular text-body-sm text-muted-foreground">
                        {lot.quantity} @ {money(lot.buyPrice)} → {money(lot.sellPrice)}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "tabular whitespace-nowrap font-medium",
                        gainLossTextClass(Number(lot.gain)),
                      )}
                    >
                      {signedMoney(lot.gain, money)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        );
      }}
    </ReportDetailOverlay>
  );
}
