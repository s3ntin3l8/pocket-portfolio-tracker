import type { TaxYearSummary } from "@portfolio/api-client";

/**
 * The figures for the tax return (STRUCTURE-reports round 7, section 1): the lines of Anlage KAP
 * in the order the form asks for them, each the year summary's own `filing` figure
 * (docs/tax.md "Year summary"). Nothing here computes an amount.
 */

export type KapLine = keyof TaxYearSummary["filing"];

export type KapGroup = "income" | "losses" | "allowance" | "withheld" | "foreign";

/** The form's groups and their lines, in the form's order. */
export const KAP_GROUPS: readonly { group: KapGroup; lines: readonly KapLine[] }[] = [
  { group: "income", lines: ["capitalIncome", "stockGains"] },
  { group: "losses", lines: ["lossesExcludingStocks", "stockLosses"] },
  { group: "allowance", lines: ["allowanceUsed"] },
  { group: "withheld", lines: ["kapitalertragsteuer", "solidaritaetszuschlag", "kirchensteuer"] },
  { group: "foreign", lines: ["foreignTaxCreditable"] },
];

export const KAP_LINES: readonly KapLine[] = KAP_GROUPS.flatMap((g) => g.lines);

/**
 * Each line's label as printed on the form. German in every language (the form is German), so
 * it lives here rather than in the messages.
 */
export const KAP_FORM_LABEL: Record<KapLine, string> = {
  capitalIncome: "Kapitalerträge",
  stockGains: "davon Gewinne aus Aktienveräußerungen",
  lossesExcludingStocks: "Verluste ohne Verluste aus der Veräußerung von Aktien",
  stockLosses: "Verluste aus der Veräußerung von Aktien",
  allowanceUsed: "In Anspruch genommener Sparer-Pauschbetrag",
  kapitalertragsteuer: "Kapitalertragsteuer",
  solidaritaetszuschlag: "Solidaritätszuschlag",
  kirchensteuer: "Kirchensteuer zur Kapitalertragsteuer",
  foreignTaxCreditable: "anrechenbare noch nicht angerechnete ausländische Steuern",
};

/** The search param of "How this is built": `<holderId>~<line>`. */
export const HOW_PARAM = "how";

/** The search param of the holder switch on this page (an id, never a name). */
export const HOLDER_PARAM = "holder";

/** `?print=1`: the A4 print layout. */
export const PRINT_PARAM = "print";

/** A line key from a `?how=` value's own part, or null for anything else. */
export function kapLineOf(value: string | null): KapLine | null {
  return value && (KAP_LINES as readonly string[]).includes(value) ? (value as KapLine) : null;
}

/**
 * The tax years the page offers: finished years only (the form is filed for a finished year),
 * newest first. The ledger's finished years, plus last year (the default) and a finished year
 * a deep link chose, so both stay selectable when the ledger has none.
 */
export function taxReturnYears(
  finishedYears: readonly number[],
  currentYear: number,
  selected?: number,
): number[] {
  const years = new Set(finishedYears.filter((y) => y < currentYear));
  years.add(currentYear - 1);
  if (selected !== undefined && selected < currentYear) years.add(selected);
  return [...years].sort((a, b) => b - a);
}

/** `?year=` as a finished year, else null (a missing, malformed or unfinished year). */
export function finishedYearParam(param: string | undefined, currentYear: number): number | null {
  if (!param || !/^\d{4}$/.test(param)) return null;
  const year = parseInt(param, 10);
  return year < currentYear ? year : null;
}

export interface TaxReturnCsvPerson {
  name: string;
  year: number;
  currency: string;
  summary: TaxYearSummary;
  fxMissingCurrencies: readonly string[];
}

export interface TaxReturnCsvLabels {
  headers: [string, string, string, string, string, string];
  line: (line: KapLine) => string;
  bankCredited: string;
  notKnown: string;
  /** Trailing comment lines (without the leading "# "), the basis and coverage of one person. */
  notes: (p: TaxReturnCsvPerson) => string[];
}

/**
 * The CSV of the lines (STRUCTURE-reports round 7, "Exports"): person, year, line (meaning),
 * Anlage KAP line label, amount, currency; the bank-credited foreign tax as "not known"; then the
 * basis flags and coverage counts as trailing `#` comment lines. Amounts are the API's decimal
 * strings, unformatted, so a spreadsheet reads them as numbers.
 */
export function taxReturnCsv(
  people: readonly TaxReturnCsvPerson[],
  labels: TaxReturnCsvLabels,
): { headers: string[]; rows: string[][]; trailer: string[] } {
  const rows: string[][] = [];
  const trailer: string[] = [];
  for (const p of people) {
    for (const line of KAP_LINES) {
      rows.push([
        p.name,
        String(p.year),
        labels.line(line),
        KAP_FORM_LABEL[line],
        p.summary.filing[line],
        p.currency,
      ]);
    }
    rows.push([p.name, String(p.year), labels.bankCredited, "", labels.notKnown, p.currency]);
    trailer.push(...labels.notes(p).map((n) => `# ${n}`));
  }
  return { headers: [...labels.headers], rows, trailer };
}

/**
 * An amount as the tax form takes it: German decimals, no currency, no grouping ("1234,50").
 * The form is German, so this does not follow the page's language.
 */
export function formAmount(value: string): string {
  return Number(value).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  });
}

/**
 * The tax-return figures for a person, and a year when it is finished (an unfinished year opens
 * the default, last year). Scope is added by `ScopeLink`.
 */
export function taxReturnHref(holderId: string | null, year: number, currentYear: number): string {
  const params = new URLSearchParams();
  if (holderId) params.set(HOLDER_PARAM, holderId);
  if (year < currentYear) params.set("year", String(year));
  const q = params.toString();
  return q ? `/tax/return?${q}` : "/tax/return";
}
