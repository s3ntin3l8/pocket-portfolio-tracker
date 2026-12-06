import { classifyIdIncome, isIndonesianInstrument, type IdIncomeClassifyInput } from "../tax-id.js";

/** ISIN prefixes that name a clearing system or a supranational issuer, not a country. */
const NON_COUNTRY_ISIN_PREFIXES = new Set(["XS", "XC", "XD", "XF", "EU", "QS", "QT"]);

/**
 * The source country (ISO 3166-1 alpha-2) of an income transaction, for the foreign-tax split
 * by country; null when it cannot be derived (the "unknown" bucket — never dropped).
 *
 * - With an instrument: its ISIN prefix (the issuer's country), unless the prefix names a
 *   clearing system (`XS`, …). Otherwise an instrument {@link isIndonesianInstrument} calls
 *   Indonesian (IDX and the bond venues) is `ID`.
 * - Without one (cash interest): the same decision {@link classifyIdIncome} makes for it — the
 *   portfolio's country, or with none set, `ID` for IDR interest — and unknown otherwise.
 */
export function incomeSourceCountry(input: IdIncomeClassifyInput): string | null {
  const inst = input.instrument ?? null;
  if (inst) {
    const prefix = (inst.isin ?? "").trim().toUpperCase().slice(0, 2);
    if (/^[A-Z]{2}$/.test(prefix) && !NON_COUNTRY_ISIN_PREFIXES.has(prefix)) return prefix;
    return isIndonesianInstrument(inst) ? "ID" : null;
  }
  const country = input.portfolioCountry?.trim().toUpperCase() || null;
  if (country && /^[A-Z]{2}$/.test(country)) return country;
  return classifyIdIncome(input) === "foreign" ? null : "ID";
}
