import { stripTrailingDot } from "@/lib/number-format";

/** A ratio the core can apply: a positive dot-decimal number, as `NumberField` hands it over.
 *  A trailing decimal point ("2.", mid-typing) is dropped. Anything else is `null`. */
export function parseRatio(raw: string): string | null {
  const s = stripTrailingDot(raw);
  if (!/^\d*\.?\d+$/.test(s) || Number(s) <= 0) return null;
  return s;
}
