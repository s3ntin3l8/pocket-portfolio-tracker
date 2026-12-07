import Decimal from "decimal.js";
import { feeParts } from "@portfolio/core";
import type { FeeKind, FeeTotals, FeesReport, Transaction } from "@portfolio/api-client";

/**
 * Pure helpers of the Costs report (`/reports/costs`, docs/fees.md). The figures all come from
 * `GET …/fees`; these only pick, order and label them. Costs are neither gain nor loss, so every
 * kind is drawn in the neutral steps (`lib/reports/report-colour.ts`), never green or red.
 */

/** The kinds in the order the stacked bars and the legend draw them (strongest step first). */
export const FEE_KINDS: readonly FeeKind[] = [
  "order",
  "savingsPlan",
  "account",
  "financing",
  "other",
] as const;

/** The view param of the year picker: absent = this year, `all` = lifetime. */
export const ALL_YEARS = "all";

/** The year the page shows from its `?year=` param: a year, or null for lifetime. */
export function parseCostsYear(raw: string | undefined | null, currentYear: number): number | null {
  if (raw === ALL_YEARS) return null;
  if (raw && /^\d{4}$/.test(raw)) return Number(raw);
  return currentYear;
}

const num = (v: string | null | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** A decimal string as a number for display and bar widths (never fed back into a figure). */
export const amount = num;

export type YearRow = FeesReport["byYear"][number];

/** That year's row of `byYear`, or null when the year had no costs and no trades. */
export function yearRow(report: FeesReport, year: number): YearRow | null {
  return report.byYear.find((r) => r.year === year) ?? null;
}

/** The first year with any cost, for "since 2021". */
export function firstCostYear(report: FeesReport): number | null {
  return report.byYear.find((r) => num(r.total) !== 0)?.year ?? null;
}

/** The lifetime kind with the most cost and its share of the total; null when nothing was paid. */
export function largestKind(
  totals: FeeTotals,
): { kind: FeeKind; amount: number; share: number | null } | null {
  let best: { kind: FeeKind; amount: number } | null = null;
  for (const kind of FEE_KINDS) {
    const v = num(totals[kind]);
    if (v > 0 && (!best || v > best.amount)) best = { kind, amount: v };
  }
  if (!best) return null;
  const total = num(totals.total);
  return { ...best, share: total > 0 ? best.amount / total : null };
}

/**
 * The parts of a total for a stacked bar: one segment per kind with a cost, in `FEE_KINDS`
 * order, each with its index there (the neutral step it takes). Negative parts (a discount on a
 * loan's admin fee) are left out of the bar; the total stays the API's.
 */
export function kindSegments(totals: FeeTotals): { kind: FeeKind; index: number; value: number }[] {
  return FEE_KINDS.map((kind, index) => ({ kind, index, value: num(totals[kind]) })).filter(
    (s) => s.value > 0,
  );
}

/** The fields `rowCost` reads from a transaction row. */
export type CostRow = Pick<Transaction, "type" | "price" | "fees" | "status"> & {
  loanId?: string | null;
};

/**
 * What one transaction row cost, in its own currency, as a decimal string: the sum of the cost
 * parts the fees report's own classifier gives it (`feeParts`, `packages/core/src/fees.ts`), so
 * a row costs here exactly what it adds to the report (a standalone `fee` row: its price plus its
 * own fees; a loan's `fee` leg: its price as financing plus its fees; a reward-covered fee row:
 * only its fees).
 */
export function rowCost(tx: CostRow): string {
  const parts = feeParts({
    type: tx.type,
    price: tx.price,
    fees: tx.fees,
    status: tx.status,
    loanId: tx.loanId ?? null,
    // Only splits order from savings-plan fees, never the amount.
    savingsPlanId: null,
  } as Parameters<typeof feeParts>[0]);
  return parts.reduce((sum, p) => sum.plus(p.amount), new Decimal(0)).toString();
}

/** Rows the report leaves out: drafts and archived rows, which the transaction list still
 *  shows (docs/fees.md "Fee kind on each transaction"). */
export function countsAsCost(tx: Pick<Transaction, "status">): boolean {
  return tx.status === "normal" || tx.status === "cash_neutral";
}

/** The by-instrument list in the API's order (largest first is not promised: sort it), with the
 *  no-instrument row (account fees) last. */
export function sortedInstruments(rows: FeesReport["byInstrument"]): FeesReport["byInstrument"] {
  const named = rows.filter((r) => r.instrumentId !== null);
  const none = rows.filter((r) => r.instrumentId === null);
  return [...named.sort((a, b) => num(b.total) - num(a.total)), ...none];
}

/** The CSV of the report: the cost rows, then the per-year section (STRUCTURE-reports "Exports").
 *  Amounts stay the API's decimal strings. */
export function costsCsv(
  rows: Transaction[],
  report: FeesReport,
  labels: {
    depot: (portfolioId: string) => string;
    kind: (kind: FeeKind | null | undefined) => string;
    type: (type: string) => string;
    /** The note written when `rows` is not every matching row. */
    truncated: (loaded: number, total: number) => string;
  },
  /** How many rows match in all; more than `rows.length` adds the truncation note. */
  total: number = rows.length,
): { headers: string[]; rows: (string | number)[][] } {
  const headers = [
    "date",
    "type",
    "instrument",
    "depot",
    "quantity",
    "price",
    "fees",
    "cost",
    "currency",
    "kind",
  ];
  const out: (string | number)[][] = rows.map((tx) => [
    tx.executedAt.slice(0, 10),
    labels.type(tx.type),
    tx.instrument?.symbol ?? "",
    labels.depot(tx.portfolioId),
    tx.quantity,
    tx.price,
    tx.fees,
    rowCost(tx),
    tx.currency,
    labels.kind(tx.feeKind),
  ]);
  if (total > rows.length) out.push([labels.truncated(rows.length, total)]);
  out.push([]);
  out.push([
    "year",
    "order",
    "savings plan",
    "account",
    "financing",
    "other",
    "total",
    "traded",
    "cost share",
    "currency",
  ]);
  for (const y of report.byYear) {
    out.push([
      y.year,
      y.order,
      y.savingsPlan,
      y.account,
      y.financing,
      y.other,
      y.total,
      y.traded.total,
      y.tradingCostShare ?? "",
      report.currency,
    ]);
  }
  return { headers, rows: out };
}
