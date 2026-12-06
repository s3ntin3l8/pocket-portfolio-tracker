import type { Decimal } from "decimal.js";
import { D, ZERO } from "./decimal.js";
import { financingCost } from "./loans.js";
import { fxAvailable, tryConvert, type FxRateFn } from "./networth.js";
import { toDateKey } from "./date-utils.js";
import type { CoreTransaction } from "./types.js";

/**
 * What a cost is (docs/fees.md):
 * - `order`: fees on a buy or sell.
 * - `savingsPlan`: fees on a savings-plan execution (a `savings_plan` row, or a buy that carries a
 *   `savingsPlanId`). A broker that books plan executions as plain buys without a plan link lands
 *   them in `order`.
 * - `account`: a standalone `fee` row that is not a loan leg (custody, account, card fees).
 * - `financing`: loan financing, {@link financingCost} (admin/discount fee legs and the margin in
 *   each `loan_repayment`) — the definition the `total_paid` cost basis adds.
 * - `other`: fees booked on any other row (a dividend, a deposit, a transfer, a tax row's own fee).
 * Tax is not a cost here.
 */
export const FEE_KINDS = ["order", "savingsPlan", "account", "financing", "other"] as const;
export type FeeKind = (typeof FEE_KINDS)[number];

/** Costs that transactions cannot show, so the report never estimates them. */
export const FEES_NOT_INCLUDED = [
  "fund_ongoing_charges",
  "bid_ask_spread",
  "fx_conversion_markup",
  "costs_inside_the_price",
] as const;

/** The cost parts one transaction carries, in its own currency. */
/** The fields {@link feeParts} reads: a caller may classify a row from just these. */
export type FeeClassifiable = Pick<
  CoreTransaction,
  "type" | "price" | "fees" | "status" | "loanId" | "savingsPlanId"
>;

export function feeParts(tx: FeeClassifiable): { kind: FeeKind; amount: Decimal }[] {
  const out: { kind: FeeKind; amount: Decimal }[] = [];
  const add = (kind: FeeKind, amount: Decimal) => {
    if (!amount.isZero()) out.push({ kind, amount });
  };
  const fees = D(tx.fees);
  const financing = financingCost(tx);
  switch (tx.type) {
    case "buy":
    case "sell":
    case "savings_plan":
      // A plan link marks a buy as a plan execution; a sell is an order even when it carries one.
      add(
        tx.type === "savings_plan" || (tx.type === "buy" && tx.savingsPlanId != null)
          ? "savingsPlan"
          : "order",
        fees,
      );
      break;
    case "fee":
      // A cash_neutral row moved only its fees (`cashFlow`): the reward covered the rest.
      if (tx.status === "cash_neutral" && financing === null) {
        add("account", fees);
      } else if (financing !== null) {
        add("financing", financing);
        add("other", fees);
      } else {
        add("account", D(tx.price).plus(fees));
      }
      break;
    case "loan_repayment":
      // The repayment's `fees` IS the financing margin.
      add(financing !== null ? "financing" : "other", fees);
      break;
    default:
      add("other", fees);
  }
  return out;
}

/** Gross amount traded by one transaction (quantity × price, fees excluded), own currency. */
function tradedParts(tx: CoreTransaction): { side: "buys" | "sells"; amount: Decimal } | null {
  if (tx.type === "buy" || tx.type === "savings_plan") {
    return { side: "buys", amount: D(tx.quantity).mul(tx.price) };
  }
  if (tx.type === "sell") return { side: "sells", amount: D(tx.quantity).mul(tx.price) };
  return null;
}

export type FeeTotals = Record<FeeKind | "total", string>;
export interface TradedTotals {
  buys: string;
  sells: string;
  total: string;
}

export interface FeesReport {
  currency: string;
  total: FeeTotals;
  traded: TradedTotals;
  /** Trading costs (`order` + `savingsPlan`) ÷ gross traded; null when nothing was traded. */
  tradingCostShare: string | null;
  byYear: (FeeTotals & { year: number; traded: TradedTotals; tradingCostShare: string | null })[];
  /** The year `byPortfolio`, `byInstrument` and `byCurrency` cover; null = lifetime. `total`,
   *  `traded` and `byYear` are lifetime either way. */
  year: number | null;
  byPortfolio: (FeeTotals & { portfolioId: string })[];
  byInstrument: (FeeTotals & { instrumentId: string | null })[];
  /** The same costs in each transaction currency, unconverted. `fxMissing` currencies have no
   *  rate on at least one day and are (partly) left out of every converted figure. */
  byCurrency: (FeeTotals & { currency: string; fxMissing: boolean })[];
  notIncluded: (typeof FEES_NOT_INCLUDED)[number][];
}

export interface FeesReportInput {
  /** Confirmed transactions, each with the portfolio it belongs to. */
  books: { portfolioId: string; transactions: CoreTransaction[] }[];
  currency: string;
  /** FX into `currency` as of a UTC day (`YYYY-MM-DD`): each row converts at its own date. */
  fxOn: (day: string) => FxRateFn;
  /** Narrow the per-depot, per-instrument and per-currency breakdowns to one UTC year; their
   *  converted figures then sum to that year's `byYear` row. */
  year?: number | null;
}

class Bucket {
  kinds: Record<FeeKind, Decimal> = {
    order: ZERO,
    savingsPlan: ZERO,
    account: ZERO,
    financing: ZERO,
    other: ZERO,
  };
  buys = ZERO;
  sells = ZERO;
  add(kind: FeeKind, v: Decimal) {
    this.kinds[kind] = this.kinds[kind].plus(v);
  }
  totals(): FeeTotals {
    const out = {} as FeeTotals;
    let total = ZERO;
    for (const k of FEE_KINDS) {
      out[k] = this.kinds[k].toString();
      total = total.plus(this.kinds[k]);
    }
    out.total = total.toString();
    return out;
  }
  traded(): TradedTotals {
    return {
      buys: this.buys.toString(),
      sells: this.sells.toString(),
      total: this.buys.plus(this.sells).toString(),
    };
  }
  tradingCostShare(): string | null {
    const traded = this.buys.plus(this.sells);
    if (traded.isZero()) return null;
    return this.kinds.order.plus(this.kinds.savingsPlan).div(traded).toString();
  }
}

function bucketOf<K>(m: Map<K, Bucket>, k: K): Bucket {
  let b = m.get(k);
  if (!b) {
    b = new Bucket();
    m.set(k, b);
  }
  return b;
}

/**
 * Costs per year, per depot, per instrument and per currency, by kind (see {@link FeeKind}), in
 * `currency`. Every amount converts at its transaction's own date — the convention of the
 * transaction summary's Invested/Proceeds, so the order fees here are exactly the fees folded
 * into those. A row whose currency has no rate that day is left out of the converted figures
 * (the caller's `fxOn` records the currency) and still counts in `byCurrency`.
 */
export function feesReport(input: FeesReportInput): FeesReport {
  const all = new Bucket();
  const years = new Map<number, Bucket>();
  const depots = new Map<string, Bucket>();
  const instruments = new Map<string | null, Bucket>();
  const currencies = new Map<string, Bucket>();
  const fxMissing = new Set<string>();
  // `byCurrency`'s flag: only rows inside the breakdown's year (all rows when lifetime).
  const fxMissingInBreakdown = new Set<string>();
  const year = input.year ?? null;

  for (const { portfolioId, transactions } of input.books) {
    bucketOf(depots, portfolioId);
    // A loan's legs are attributed to the instrument its buy leg financed, as
    // `financingByInstrument` attributes them.
    const loanInstrument = new Map<string, string>();
    for (const tx of transactions) {
      if (tx.loanId != null && tx.instrumentId != null)
        loanInstrument.set(tx.loanId, tx.instrumentId);
    }
    for (const tx of transactions) {
      const parts = feeParts(tx);
      const traded = tradedParts(tx);
      if (parts.length === 0 && (traded === null || traded.amount.isZero())) continue;
      const txYear = tx.executedAt.getUTCFullYear();
      // Breakdowns cover the requested year only; the totals and `byYear` stay lifetime.
      const inBreakdown = year === null || txYear === year;
      if (inBreakdown) {
        const native = bucketOf(currencies, tx.currency);
        for (const p of parts) native.add(p.kind, p.amount);
      }

      const fx = input.fxOn(toDateKey(tx.executedAt));
      if (!fxAvailable(tx.currency, input.currency, fx)) {
        fxMissing.add(tx.currency);
        if (inBreakdown) fxMissingInBreakdown.add(tx.currency);
        continue;
      }
      const conv = (v: Decimal) => D(tryConvert(v.toString(), tx.currency, input.currency, fx)!);
      const targets = [all, bucketOf(years, txYear)];
      if (inBreakdown) {
        targets.push(
          bucketOf(depots, portfolioId),
          bucketOf(
            instruments,
            tx.instrumentId ??
              (tx.loanId != null ? loanInstrument.get(tx.loanId) : undefined) ??
              null,
          ),
        );
      }
      for (const p of parts) {
        const v = conv(p.amount);
        for (const b of targets) b.add(p.kind, v);
      }
      if (traded) {
        const v = conv(traded.amount);
        for (const b of [all, bucketOf(years, txYear)]) {
          b[traded.side] = b[traded.side].plus(v);
        }
      }
    }
  }

  return {
    currency: input.currency,
    total: all.totals(),
    traded: all.traded(),
    tradingCostShare: all.tradingCostShare(),
    byYear: [...years.entries()]
      .sort(([a], [b]) => a - b)
      .map(([year, b]) => ({
        year,
        ...b.totals(),
        traded: b.traded(),
        tradingCostShare: b.tradingCostShare(),
      })),
    year,
    byPortfolio: [...depots.entries()].map(([portfolioId, b]) => ({ portfolioId, ...b.totals() })),
    byInstrument: [...instruments.entries()]
      .filter(([, b]) => FEE_KINDS.some((k) => !b.kinds[k].isZero()))
      .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)))
      .map(([instrumentId, b]) => ({ instrumentId, ...b.totals() })),
    byCurrency: [...currencies.entries()]
      .filter(([, b]) => FEE_KINDS.some((k) => !b.kinds[k].isZero()))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, b]) => ({
        currency,
        ...b.totals(),
        fxMissing: fxMissingInBreakdown.has(currency),
      })),
    notIncluded: [...FEES_NOT_INCLUDED],
  };
}
