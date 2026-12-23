import Decimal from "decimal.js";
import type { FeeKind, FeeTotals, YearLedger, YearLedgerRow } from "@portfolio/api-client";
import { FEE_KINDS } from "@/lib/reports/costs";

/**
 * Pure helpers of the Reports overview (`/reports`, STRUCTURE-reports round 7 §3). Every figure
 * is the year ledger's (`GET /networth/years`, docs/years.md); these only pick, scale, sum a
 * column for its total row, and lay out the exports.
 */

/** The ledger's money columns, in page order (the value column is the year-end snapshot). */
export type LedgerColumn = "netContributed" | "income" | "realized" | "costs" | "tax" | "value";

export const LEDGER_COLUMNS: readonly LedgerColumn[] = [
  "netContributed",
  "income",
  "realized",
  "costs",
  "tax",
  "value",
] as const;

const num = (v: string | null | undefined): number | null => {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** One column's decimal string for a year (null: not measured, e.g. tax unavailable). */
export function cellValue(row: YearLedgerRow, column: LedgerColumn): string | null {
  switch (column) {
    case "netContributed":
      return row.netContributed;
    case "income":
      return row.income.net;
    case "realized":
      return row.realizedGains;
    case "costs":
      return row.fees.total;
    case "tax":
      return row.tax.estimated;
    case "value":
      return row.netWorthYearEnd?.value ?? null;
  }
}

/** A cell's number for display and bar widths (never fed back into a figure). */
export function cellNumber(row: YearLedgerRow, column: LedgerColumn): number | null {
  return num(cellValue(row, column));
}

/** Income still expected this year (the ytd row only; null elsewhere). */
export function expectedIncome(row: YearLedgerRow): number | null {
  return num(row.income.expectedRestOfYear);
}

/** Per column, the largest absolute value over the years: each cell's bar is scaled to it. The
 *  income bar draws received plus expected, so its scale holds that sum. */
export function columnScales(years: readonly YearLedgerRow[]): Record<LedgerColumn, number> {
  const out = {} as Record<LedgerColumn, number>;
  for (const column of LEDGER_COLUMNS) {
    out[column] = years.reduce((max, r) => {
      const expected = column === "income" ? Math.max(0, expectedIncome(r) ?? 0) : 0;
      return Math.max(max, Math.abs(cellNumber(r, column) ?? 0) + expected);
    }, 0);
  }
  return out;
}

/** A cell's bar width as a fraction of its column (0 with nothing to scale to). */
export function barShare(value: number | null, scale: number): number {
  if (value === null || scale <= 0) return 0;
  return Math.min(1, Math.abs(value) / scale);
}

export interface LedgerTotals {
  netContributed: string;
  income: string;
  realized: string;
  costs: string;
  /** Null when any year has no estimate: a sum over some years would read as all of them. */
  tax: string | null;
  /** The latest year's value (today's snapshot), not a sum. */
  value: string | null;
  valueDate: string | null;
}

/** The total row: each flow column summed exactly (decimal), the value column the latest. */
export function ledgerTotals(years: readonly YearLedgerRow[]): LedgerTotals {
  const sum = (pick: (r: YearLedgerRow) => string) =>
    years.reduce((acc, r) => acc.plus(new Decimal(pick(r))), new Decimal(0)).toString();
  const last = years[years.length - 1];
  return {
    netContributed: sum((r) => r.netContributed),
    income: sum((r) => r.income.net),
    realized: sum((r) => r.realizedGains),
    costs: sum((r) => r.fees.total),
    tax: years.every((r) => r.tax.estimated !== null)
      ? sum((r) => r.tax.estimated as string)
      : null,
    value: last?.netWorthYearEnd?.value ?? null,
    valueDate: last?.netWorthYearEnd?.date ?? null,
  };
}

/** The ledger's rows newest first (the API answers oldest first). */
export function newestFirst(years: readonly YearLedgerRow[]): YearLedgerRow[] {
  return [...years].sort((a, b) => b.year - a.year);
}

/** The row for a `?year=` value, or null for anything the ledger does not hold. */
export function rowForParam(
  years: readonly YearLedgerRow[],
  param: string | null,
): YearLedgerRow | null {
  if (!param || !/^\d{4}$/.test(param)) return null;
  return years.find((r) => r.year === Number(param)) ?? null;
}

/** The year before's year-end value: where the year started (null for the first year or a
 *  year before any snapshot). */
export function yearStartValue(
  years: readonly YearLedgerRow[],
  year: number,
): { value: string; date: string } | null {
  return years.find((r) => r.year === year - 1)?.netWorthYearEnd ?? null;
}

/** The cost kinds a year paid, in `FEE_KINDS` order (nothing for a year without costs). */
export function paidKinds(fees: FeeTotals): { kind: FeeKind; amount: string }[] {
  return FEE_KINDS.filter((kind) => (num(fees[kind]) ?? 0) !== 0).map((kind) => ({
    kind,
    amount: fees[kind],
  }));
}

export interface LedgerCsvLabels {
  headers: string[];
  reason: (r: NonNullable<YearLedgerRow["tax"]["unavailable"]>) => string;
}

/** Overview › Export CSV (STRUCTURE-reports "Exports"): one line per year, the API's decimal
 *  strings unchanged. */
export function ledgerCsv(
  ledger: YearLedger,
  labels: LedgerCsvLabels,
): { headers: string[]; rows: (string | number)[][] } {
  const rows = ledger.years.map((r) => [
    r.year,
    r.ytd ? "yes" : "no",
    r.netContributed,
    r.income.gross,
    r.income.taxWithheld,
    r.income.net,
    r.income.cashInterest,
    r.realizedGains,
    r.fees.order,
    r.fees.savingsPlan,
    r.fees.account,
    r.fees.financing,
    r.fees.other,
    r.fees.total,
    r.tax.estimated ?? "",
    r.tax.allowanceUsed ?? "",
    r.tax.unavailable ? labels.reason(r.tax.unavailable) : "",
    r.tax.partial ? "yes" : "no",
    r.netWorthYearEnd?.value ?? "",
    r.netWorthYearEnd?.date ?? "",
    r.twr ?? "",
    r.xirr ?? "",
    ledger.currency,
  ]);
  return { headers: labels.headers, rows };
}

/** One line of the year sheet's export: figure, amount (an API decimal string, or empty when
 *  not measured), its currency (empty for a fraction such as a return) and the basis note. */
export interface SheetLine {
  figure: string;
  amount: string;
  currency: string;
  note: string;
}

/** Year sheet › Export {year} (CSV): one line per figure of the sheet. */
export function yearCsv(
  lines: readonly SheetLine[],
  headers: [string, string, string, string],
): { headers: string[]; rows: (string | number)[][] } {
  return {
    headers: [...headers],
    rows: lines.map((l) => [l.figure, l.amount, l.amount === "" ? "" : l.currency, l.note]),
  };
}
