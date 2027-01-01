import Decimal from "decimal.js";

/** Fraction string ("0.30") → percent string ("30"); "" for null/empty. No float math. */
export function fractionToPercent(fraction: string | null | undefined): string {
  if (!fraction) return "";
  const rate = new Decimal(fraction);
  const ExactDecimal = Decimal.clone({ precision: rate.sd() });
  return new ExactDecimal(rate).times(100).toFixed();
}

/** Percent string ("30", "12.5") → fraction string ("0.3", "0.125"); null unless 0–100. */
export function percentToFraction(percent: string): string | null {
  const v = percent.trim();
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  const d = new Decimal(v);
  if (d.gt(100)) return null;
  return d.div(100).toFixed();
}
