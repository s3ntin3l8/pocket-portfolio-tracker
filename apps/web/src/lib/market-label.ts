import type { useTranslations } from "next-intl";

/** The `Market` namespace translator, from `useTranslations` or `getTranslations`. */
type MarketTranslator = ReturnType<typeof useTranslations<"Market">>;

/**
 * The readable name of an internal market code ("MIL" → "Milan"). A code without a label,
 * e.g. a raw provider exchange code, is shown as it is.
 */
export function marketLabel(t: MarketTranslator, market: string): string {
  const key = market as Parameters<MarketTranslator>[0];
  // A key with a dot would be read as a path into the messages.
  return /^[A-Z0-9_]+$/.test(market) && t.has(key) ? t(key) : market;
}
