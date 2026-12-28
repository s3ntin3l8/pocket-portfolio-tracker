import type { AssetClass } from "@portfolio/schema";
import { Decimal } from "decimal.js";
import { toDecimalSafe } from "../../../lib/decimal-safe.js";

export const ASSET_CLASS: Record<string, AssetClass> = {
  STK: "equity",
  ETF: "etf",
  BOND: "bond",
  BILL: "bond",
  FUND: "mutual_fund",
  CRYPTO: "crypto",
  OPT: "derivative",
  FUT: "derivative",
  FOP: "derivative",
  WAR: "derivative",
};

/** Undefined for a non-empty unknown category; an absent one is equity (cash rows have none). */
export function assetClass(raw: string | undefined): AssetClass | undefined {
  if (!raw) return "equity";
  return ASSET_CLASS[raw.toUpperCase()];
}

/** Trade categories that are never imported: currency conversions and margined contracts. */
export const SKIPPED_TRADE_CATEGORIES = new Set(["CASH", "FUT", "CFD"]);

/**
 * Per-contract price (`tradePrice × multiplier`) for options and warrants.
 * Null when an option has no usable multiplier; a warrant then keeps its price.
 */
export function contractPrice(
  category: string,
  price: string,
  rawMultiplier: string | undefined,
): string | null {
  const isOption = category === "OPT" || category === "FOP";
  if (!isOption && category !== "WAR") return price;
  const multiplier = toDecimalSafe(strNum(rawMultiplier));
  if (!multiplier.isFinite() || multiplier.lte(0)) return isOption ? null : price;
  if (multiplier.eq(1)) return price;
  // An unparseable price stays as it is, so schema validation reports it.
  try {
    return new Decimal(price).mul(multiplier).toFixed();
  } catch {
    return price;
  }
}

export function strNum(v: string | undefined | null): string {
  if (!v) return "0";
  return v.replace(/,/g, "").trim() || "0";
}

export function absStr(v: string | undefined | null): string {
  const n = strNum(v);
  return n.startsWith("-") ? n.slice(1) : n;
}

export const CA_SPLIT_TYPES = new Set(["SO", "FS", "RS"]);
