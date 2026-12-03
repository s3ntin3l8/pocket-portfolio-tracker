import Decimal from "decimal.js";

/**
 * Shared number handling for the holdings map modules (`shade.ts`, `format.ts`), so a figure
 * is "no figure" in exactly the same cases everywhere on the map.
 */

/**
 * The placeholder for "no figure": an em dash (U+2014), the character the app's tables already
 * print inline for a missing value (e.g. a P&L cell valued at cost).
 */
export const NO_FIGURE = "—";

/**
 * Parses a decimal string or a number. Null for null, undefined, an empty or blank string, an
 * unparseable string, NaN and ±Infinity: every case the map treats as "no figure".
 */
export function parseDecimal(value: string | number | null | undefined): Decimal | null {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? new Decimal(value) : null;
  if (value.trim() === "") return null;
  try {
    const d = new Decimal(value.trim());
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}
