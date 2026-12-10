import Decimal from "decimal.js";
import { isTradeType, isTransferType } from "@portfolio/core";
import { formatMoney as formatMoneyCanonical } from "@/lib/utils";
import { INCOME_TYPES } from "./constants";

/** `"1,234.5"` → `1234.5`. Undoes `formatGrouped` display formatting; NaN for blank/invalid. */
export function stripGrouping(v: string | null | undefined): number {
  if (!v) return NaN;
  return parseFloat(v.replace(/,/g, ""));
}

/** A raw (dot-decimal, ungrouped) form value as a Decimal, or null when blank or not a number. */
export function toDecimal(v: string | null | undefined): Decimal | null {
  const s = (v ?? "").trim();
  if (!s || s === "-" || s === ".") return null;
  try {
    const d = new Decimal(s);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

/** The fraction digits a worked-out price or total keeps: the same cap the number fields put
 *  on what is typed (`sanitizeNumericInput`), so a derived value is one the field can show. */
export const WORKED_OUT_DECIMALS = 8;

/** A Decimal as the form's raw string: fixed notation, at most 8 decimals (half-up), no
 *  trailing zeros. */
export function toRaw(d: Decimal): string {
  const fixed = d.toDecimalPlaces(WORKED_OUT_DECIMALS, Decimal.ROUND_HALF_UP).toFixed();
  return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
}

/** Quantity × price, the "worked out" total, or "" while either is missing. */
export function workedOutTotal(quantity: string, price: string): string {
  const q = toDecimal(quantity);
  const p = toDecimal(price);
  return q && p ? toRaw(q.times(p)) : "";
}

/** Total ÷ quantity, the "worked out" price, or "" while the division has no answer. */
export function workedOutPrice(total: string, quantity: string): string {
  const t = toDecimal(total);
  const q = toDecimal(quantity);
  return t && q && !q.isZero() ? toRaw(t.div(q)) : "";
}

export type ReceiptKind = "trade" | "transfer" | "income" | "loan" | "cash";

/** Which receipt a type gets. A legacy share receipt (bonus/split/rights, edit only) reads as a
 *  transfer: quantity × the price on the row. */
export function receiptKind(type: string): ReceiptKind {
  if (isTradeType(type)) return "trade";
  if (isTransferType(type) || type === "bonus" || type === "split" || type === "rights")
    return "transfer";
  if ((INCOME_TYPES as readonly string[]).includes(type)) return "income";
  if (type === "loan_repayment") return "loan";
  return "cash";
}

export type ReceiptLineKey =
  "subtotal" | "fees" | "tax" | "gross" | "principal" | "margin" | "amount";

export interface ReceiptLine {
  key: ReceiptLineKey;
  /** null: not typed yet (the receipt shows "—"). */
  amount: Decimal | null;
  /** The line takes away from the total (a sale's fees and tax, an income's tax). */
  minus?: boolean;
}

export type ReceiptTotalKey = "total" | "receive" | "carried" | "received";

export interface ReceiptFigures {
  kind: ReceiptKind;
  quantity: Decimal | null;
  price: Decimal | null;
  lines: ReceiptLine[];
  /** null until every figure the total needs is typed. */
  total: Decimal | null;
  totalKey: ReceiptTotalKey;
}

/**
 * The receipt's figures for one transaction, exact (Decimal), from the form's raw strings.
 * Buy: quantity × price + fees (+ tax, which only an edit can carry). Sell: quantity × price −
 * fees − tax. Transfer: quantity × carried cost basis. Income: the net payment received, gross
 * = net + tax withheld. Loan repayment: principal + margin. Cash: the amount.
 */
export function receiptFigures(
  type: string,
  quantity: string,
  price: string,
  fees: string,
  tax: string,
): ReceiptFigures {
  const kind = receiptKind(type);
  const q = toDecimal(quantity);
  const p = toDecimal(price);
  const f = toDecimal(fees);
  const tx = toDecimal(tax);
  const zero = new Decimal(0);

  if (kind === "trade" || kind === "transfer") {
    const sub = q && p ? q.times(p) : null;
    if (kind === "transfer") {
      return {
        kind,
        quantity: q,
        price: p,
        lines: [{ key: "subtotal", amount: sub }],
        total: sub,
        totalKey: "carried",
      };
    }
    const sell = type === "sell";
    const lines: ReceiptLine[] = [
      { key: "subtotal", amount: sub },
      { key: "fees", amount: sub ? (f ?? zero) : f, minus: sell },
    ];
    if (sell || (tx && !tx.isZero())) lines.push({ key: "tax", amount: tx, minus: sell });
    const extra = (f ?? zero).plus(tx ?? zero);
    return {
      kind,
      quantity: q,
      price: p,
      lines,
      total: sub ? (sell ? sub.minus(extra) : sub.plus(extra)) : null,
      totalKey: sell ? "receive" : "total",
    };
  }
  if (kind === "income") {
    return {
      kind,
      quantity: null,
      price: p,
      lines: [
        { key: "gross", amount: p ? p.plus(tx ?? zero) : null },
        { key: "tax", amount: p ? (tx ?? zero) : tx, minus: true },
      ],
      total: p,
      totalKey: "received",
    };
  }
  if (kind === "loan") {
    return {
      kind,
      quantity: null,
      price: p,
      lines: [
        { key: "principal", amount: p },
        { key: "margin", amount: p ? (f ?? zero) : f },
      ],
      total: p ? p.plus(f ?? zero) : null,
      totalKey: "total",
    };
  }
  return {
    kind,
    quantity: null,
    price: p,
    lines: [{ key: "amount", amount: p }],
    total: p,
    totalKey: "total",
  };
}

/**
 * Money for the add-transaction totals — the canonical locale-aware formatter from
 * `@/lib/utils`, so the total speaks the SAME spelling as the rest of the app (and groups
 * its digits the way the amount field above it does). The locale is the app's.
 */
export function formatMoney(n: number, currency: string, locale = "en"): string {
  if (!isFinite(n)) return "";
  try {
    return formatMoneyCanonical(n, currency, locale);
  } catch {
    // Intl throws on an empty/invalid currency code — show the bare number instead of
    // breaking the totals rail.
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n);
  }
}
