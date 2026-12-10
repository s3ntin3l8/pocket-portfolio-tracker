import { percentToFraction } from "@/lib/tax-rate";

export const ACQUISITION_TYPES = ["buy", "sell", "savings_plan"] as const;
/** No longer offered in the manual form (Add Transaction v2 moves splits/bonus shares/
 *  rights to the "Instrument event" destination's admin-gated, instrument-global Corporate
 *  action recorder — see `NewEntryTabs`). Kept here only so `isShareReceiptType` and
 *  existing legacy transactions of these types keep rendering correctly in edit/detail. */
export const SHARE_RECEIPT_TYPES = ["bonus", "split", "rights"] as const;
export const INCOME_TYPES = ["dividend", "coupon"] as const;
export const CASH_TYPES = [
  "deposit",
  "withdrawal",
  "fee",
  "tax",
  "interest",
  "bonus_cash",
  "adjustment",
] as const;
export const TRANSFER_TYPES = ["transfer_in", "transfer_out"] as const;

export type SelectableType =
  | (typeof ACQUISITION_TYPES)[number]
  | (typeof SHARE_RECEIPT_TYPES)[number]
  | (typeof TRANSFER_TYPES)[number]
  | (typeof INCOME_TYPES)[number]
  | (typeof CASH_TYPES)[number];

export type TxType = SelectableType | "loan_drawdown" | "loan_repayment";

/** The type row's pills, most frequent first (STRUCTURE-add §B1). The row shows as many as
 *  fit, then "More"; what does not fit moves into the tray. */
export const CORE_TYPES = ["buy", "sell", "savings_plan", "dividend", "interest"] as const;

/** The order the row hides pills in while it overflows (never the selected one). */
export const FIT_DROP_ORDER = ["interest", "dividend", "savings_plan", "sell"] as const;

/** First paint and jsdom (no layout to measure): Buy, Sell, Savings plan, then "More". */
export const FALLBACK_VISIBLE = 3;

export type TypeGroupKey = "trades" | "income" | "cash" | "transfers" | "loans" | "other";

/** Every type the form creates, grouped as the "More" tray lists them. `loan_repayment` is
 *  offered only when the depot has an open loan. */
export const TYPE_GROUPS: readonly { key: TypeGroupKey; types: readonly TxType[] }[] = [
  { key: "trades", types: ["buy", "sell", "savings_plan"] },
  { key: "income", types: ["dividend", "interest", "coupon", "bonus_cash"] },
  { key: "cash", types: ["deposit", "withdrawal", "fee", "tax"] },
  { key: "transfers", types: ["transfer_in", "transfer_out"] },
  { key: "loans", types: ["loan_repayment"] },
  { key: "other", types: ["adjustment"] },
];

/** The types a draft or a deep link may prefill into the form (no share receipts). */
export const CREATABLE_TYPES: readonly TxType[] = TYPE_GROUPS.flatMap((g) => g.types);

export const ASSET_CLASSES = ["equity", "gold", "bond", "mutual_fund", "etf", "crypto"] as const;

export function marketForAssetClass(assetClass: string): string {
  if (assetClass === "gold") return "ANTAM";
  if (assetClass === "crypto") return "CRYPTO";
  return "IDX";
}

export function clampAssetClass(value: string): (typeof ASSET_CLASSES)[number] {
  return (ASSET_CLASSES as readonly string[]).includes(value)
    ? (value as (typeof ASSET_CLASSES)[number])
    : "equity";
}

export function unitForClass(assetClass: string): "shares" | "grams" | "units" {
  if (assetClass === "gold") return "grams";
  if (assetClass === "mutual_fund" || assetClass === "crypto" || assetClass === "bond")
    return "units";
  return "shares";
}

export function goldSymbolFromLabel(label: string): string {
  const slug = label
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "GOLD";
}

/** Percent-in ("6.35") -> fraction-out ("0.0635"), the bond coupon-rate convention
 *  documented in instrument-field.tsx. Blank/non-numeric input yields undefined.
 *
 *  Exact decimal arithmetic, never a float: the rate multiplies the nominal to produce
 *  the coupon amount, so a binary-float rounding error here would land in money. The
 *  shared `percentToFraction` also rejects a rate outside 0–100 % — a coupon rate above
 *  100 % is a percent/fraction mix-up, not a rate. */
export function couponRatePercentToFraction(percent: string): string | undefined {
  const trimmed = percent.trim();
  if (trimmed === "") return undefined;
  return percentToFraction(trimmed) ?? undefined;
}
