import type { Decimal } from "decimal.js";
import { incomeFlow } from "../cash.js";
import { TAXED_INCOME_TYPES } from "../categorization.js";
import { D, ZERO } from "../decimal.js";
import type { TradeLeg } from "../trade-log.js";
import type { CoreTransaction } from "../types.js";

/** The sales and investment-income rows of one tax year (docs/tax.md "Year detail"). */

export type TaxedIncomeType = (typeof TAXED_INCOME_TYPES)[number];

export interface TaxDetailTrade {
  instrumentId: string;
  instrument?: { symbol: string } | null;
  legs: TradeLeg[];
}

export interface TaxDetailIncomeTransaction extends CoreTransaction {
  portfolioId?: string;
  description?: string | null;
  instrument?: { symbol: string } | null;
}

export interface TaxYearDisposalLot {
  acqDate: string;
  quantity: string;
  buyPrice: string;
  sellPrice: string;
  proceeds: string;
  gain: string;
  holdingDays: number;
  longTerm: boolean;
}

export interface TaxYearDisposalRow {
  symbol: string;
  when: string;
  instrumentId: string;
  proceeds: string;
  gain: string;
  /** Teilfreistellung rate of the instrument ("0" when none). */
  tfRate: string;
  /** `gain` after the Teilfreistellung. */
  gainAdjusted: string;
  quantity: string;
  cost: string;
  avgBuyPrice: string;
  sellPrice: string;
  lots: TaxYearDisposalLot[];
}

export interface TaxYearDividendRow {
  symbol: string;
  /** Only on cash income with neither an instrument nor a description. */
  cashType?: TaxedIncomeType;
  /** Cash income only: the depot that paid it. */
  portfolioId?: string;
  currency: string;
  gross: string;
  tax: string;
  net: string;
}

export interface TaxYearCurrencyTotal {
  currency: string;
  gross: string;
  tax: string;
  net: string;
}

export interface TaxYearDetailFigures {
  disposals: TaxYearDisposalRow[];
  totalProceeds: string;
  totalGain: string;
  dividendRows: TaxYearDividendRow[];
  dividendTotalsByCurrency: TaxYearCurrencyTotal[];
}

export interface TaxYearDetailInput {
  /** The trade log's trades; only legs of `year` are reported. */
  trades: TaxDetailTrade[];
  /** Any transactions: only taxed income of `year` (UTC), not archived or draft, is counted. */
  incomeTransactions: TaxDetailIncomeTransaction[];
  year: number;
  /** Teilfreistellung rate per instrument id (empty when the regime has none). */
  tfRates: Record<string, string>;
}

/** Sales grouped per instrument and sell date, with their lots. */
function disposalRows({ trades, year, tfRates }: TaxYearDetailInput): TaxYearDisposalRow[] {
  const groups = new Map<
    string,
    {
      symbol: string;
      when: string;
      instrumentId: string;
      proceeds: Decimal;
      gain: Decimal;
      quantity: Decimal;
      cost: Decimal;
      tfRate: Decimal;
      lots: TaxYearDisposalLot[];
    }
  >();
  for (const t of trades) {
    for (const l of t.legs) {
      if (l.taxYear !== year) continue;
      const key = `${t.instrumentId}:${l.sellDate}`;
      const qty = D(l.quantity);
      const cost = D(l.cost);
      const proceeds = D(l.proceeds);
      const group = groups.get(key) ?? {
        symbol: t.instrument?.symbol ?? t.instrumentId.slice(0, 8),
        when: l.sellDate,
        instrumentId: t.instrumentId,
        proceeds: ZERO,
        gain: ZERO,
        quantity: ZERO,
        cost: ZERO,
        tfRate: D(tfRates[t.instrumentId] ?? "0"),
        lots: [],
      };
      group.proceeds = group.proceeds.add(proceeds);
      group.gain = group.gain.add(l.gain);
      group.quantity = group.quantity.add(qty);
      group.cost = group.cost.add(cost);
      group.lots.push({
        acqDate: l.acqDate,
        quantity: l.quantity,
        buyPrice: qty.gt(0) ? cost.div(qty).toString() : "0",
        sellPrice: qty.gt(0) ? proceeds.div(qty).toString() : "0",
        proceeds: l.proceeds,
        gain: l.gain,
        holdingDays: l.holdingDays,
        longTerm: l.longTerm,
      });
      groups.set(key, group);
    }
  }
  return [...groups.values()].map((g) => ({
    symbol: g.symbol,
    when: g.when,
    instrumentId: g.instrumentId,
    proceeds: g.proceeds.toFixed(2),
    gain: g.gain.toFixed(2),
    tfRate: g.tfRate.toString(),
    gainAdjusted: g.gain.mul(D(1).sub(g.tfRate)).toFixed(2),
    quantity: g.quantity.toString(),
    cost: g.cost.toFixed(2),
    avgBuyPrice: g.quantity.gt(0) ? g.cost.div(g.quantity).toString() : "0",
    sellPrice: g.quantity.gt(0) ? g.proceeds.div(g.quantity).toString() : "0",
    lots: g.lots.sort((a, b) => a.acqDate.localeCompare(b.acqDate)),
  }));
}

type Sums = { currency: string; net: Decimal; tax: Decimal };

const isTaxedIncome = (
  t: TaxDetailIncomeTransaction,
): t is TaxDetailIncomeTransaction & { type: TaxedIncomeType } =>
  (TAXED_INCOME_TYPES as readonly string[]).includes(t.type);

/** Income rows per instrument and currency (cash income per depot too) and per-currency totals. */
function incomeRows({ incomeTransactions, year }: TaxYearDetailInput) {
  const rows = new Map<
    string,
    Sums & { symbol: string; cashType?: TaxedIncomeType; portfolioId?: string }
  >();
  // The per-currency totals group cash across depots: each group is rounded to the cent, then
  // summed per currency, so splitting cash rows per depot cannot move a total by a cent.
  const totalGroups = new Map<string, Sums>();
  for (const t of incomeTransactions) {
    if (!isTaxedIncome(t)) continue;
    if (t.status === "archived" || t.status === "draft") continue;
    if (t.executedAt.getUTCFullYear() !== year) continue;
    const net = incomeFlow(t);
    const tax = D(t.tax ?? "0");
    const cash = !t.instrumentId;
    const groupKey = `${t.instrumentId ?? t.description ?? t.type}:${t.currency}`;
    const key = cash ? `${t.portfolioId}:${groupKey}` : groupKey;
    const row = rows.get(key) ?? {
      symbol: t.instrument?.symbol ?? t.description ?? t.instrumentId?.slice(0, 8) ?? t.type,
      ...(cash && !t.description ? { cashType: t.type } : {}),
      ...(cash && t.portfolioId ? { portfolioId: t.portfolioId } : {}),
      currency: t.currency,
      net: ZERO,
      tax: ZERO,
    };
    row.net = row.net.add(net);
    row.tax = row.tax.add(tax);
    rows.set(key, row);
    const group = totalGroups.get(groupKey) ?? { currency: t.currency, net: ZERO, tax: ZERO };
    group.net = group.net.add(net);
    group.tax = group.tax.add(tax);
    totalGroups.set(groupKey, group);
  }

  const totals = new Map<string, { gross: Decimal; tax: Decimal; net: Decimal }>();
  for (const g of totalGroups.values()) {
    const total = totals.get(g.currency) ?? { gross: ZERO, tax: ZERO, net: ZERO };
    total.gross = total.gross.add(g.net.add(g.tax).toFixed(2));
    total.tax = total.tax.add(g.tax.toFixed(2));
    total.net = total.net.add(g.net.toFixed(2));
    totals.set(g.currency, total);
  }

  const dividendRows: TaxYearDividendRow[] = [...rows.values()].map((r) => ({
    symbol: r.symbol,
    ...(r.cashType ? { cashType: r.cashType } : {}),
    ...(r.portfolioId ? { portfolioId: r.portfolioId } : {}),
    currency: r.currency,
    gross: r.net.add(r.tax).toFixed(2),
    tax: r.tax.toFixed(2),
    net: r.net.toFixed(2),
  }));
  const dividendTotalsByCurrency: TaxYearCurrencyTotal[] = [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, t]) => ({
      currency,
      gross: t.gross.toFixed(2),
      tax: t.tax.toFixed(2),
      net: t.net.toFixed(2),
    }));
  return { dividendRows, dividendTotalsByCurrency };
}

/**
 * Sales and investment income of one tax year, in the shape the Tax page renders. Sale amounts
 * are in the trade log's display currency; income amounts stay in each transaction's own
 * currency. The income net is core's cash rule (`incomeFlow`).
 */
export function taxYearDetail(input: TaxYearDetailInput): TaxYearDetailFigures {
  const disposals = disposalRows(input);
  return {
    disposals,
    totalProceeds: disposals.reduce((s, d) => s.add(d.proceeds), ZERO).toFixed(2),
    totalGain: disposals.reduce((s, d) => s.add(d.gain), ZERO).toFixed(2),
    ...incomeRows(input),
  };
}
