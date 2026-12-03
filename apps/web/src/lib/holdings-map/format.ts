import Decimal from "decimal.js";
import { NO_FIGURE, parseDecimal } from "./decimal";

/**
 * Money on the holdings map (DESIGN.md "The Compact Money Rule"): exact below 1,000 with no
 * decimals, compact from 1,000 with one decimal. English "k", "M", "B", "T" ("€8.5k");
 * Indonesian "rb", "jt", "M", "T" with a decimal comma ("€8,5 rb", the space a no-break
 * space so the suffix never wraps away). Map only: everywhere else
 * amounts are exact, and `formatMoneyCompact` (compact from one million) is a separate helper.
 *
 * The step is picked after rounding, so 999.5 reads "€1.0k" and 999,950 reads "€1.0M", never
 * "€1,000" or "€1000.0k". Above the last step (a trillion) the number keeps growing in "T".
 */

const STEPS = [
  { exp: 3, en: "k", id: "\u00a0rb" },
  { exp: 6, en: "M", id: "\u00a0jt" },
  { exp: 9, en: "B", id: "\u00a0M" },
  { exp: 12, en: "T", id: "\u00a0T" },
] as const;

const isIndonesian = (locale: string) => locale === "id" || locale.startsWith("id-");

/**
 * Formats an amount for a map cell or group label. `value` is a number or a decimal string; with
 * no figure (null, empty or blank, unparseable, NaN, ±Infinity) it returns {@link NO_FIGURE}.
 */
export function formatMapAmount(
  value: number | string | null | undefined,
  currency: string,
  locale: string,
): string {
  const d = parseDecimal(value);
  if (!d) return NO_FIGURE;
  const abs = d.abs();
  const rounded = abs.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);

  let step: (typeof STEPS)[number] | null = null;
  let scaled = rounded;
  if (rounded.gte(1000)) {
    for (const s of STEPS) {
      const v = abs.div(new Decimal(10).pow(s.exp)).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
      step = s;
      scaled = v;
      if (v.lt(1000)) break;
    }
  }

  const fmt = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: step ? 1 : 0,
    maximumFractionDigits: step ? 1 : 0,
  });
  const signed = d.isNegative() && !scaled.isZero() ? scaled.neg() : scaled;
  const parts = fmt.formatToParts(signed.toNumber());
  if (!step) return parts.map((p) => p.value).join("");

  // The suffix goes straight after the last digit, so the currency sign stays where the
  // locale puts it ("€8.5k", "Rp 8,5 jt", "8,5 rb €" in a locale with a trailing sign).
  const suffix = isIndonesian(locale) ? step.id : step.en;
  let last = -1;
  parts.forEach((p, i) => {
    if (p.type === "integer" || p.type === "fraction") last = i;
  });
  return parts
    .map((p, i) => (i === last ? p.value + suffix : p.value))
    .join("")
    .trim();
}
