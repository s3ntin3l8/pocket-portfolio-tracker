import { Readable } from "node:stream";
import { cashFlow, type CoreTransaction } from "@portfolio/core";

/** The export's columns, in order (docs/transactions-export.md). */
export const CSV_COLUMNS = [
  "date",
  "type",
  "portfolio",
  "symbol",
  "isin",
  "name",
  "quantity",
  "price",
  "currency",
  "fees",
  "tax",
  "amount",
  "source",
  "external_id",
  "note",
  "status",
] as const;

/** Rows fetched per database round trip: the export never holds more than one batch. */
export const EXPORT_BATCH_SIZE = 500;

/** UTF-8 byte order mark, so spreadsheet apps read the file as UTF-8. */
export const CSV_BOM = "\uFEFF";

const NUMERIC = /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/;

/** A value a spreadsheet would read as a formula gets a leading apostrophe (see `csvCell`). */
export const formulaGuard = (v: string): string =>
  /^[=+\-@\t\r]/.test(v) && !NUMERIC.test(v) ? `'${v}` : v;

/**
 * One CSV cell (RFC 4180): quoted when it holds a comma, a quote or a line break, quotes
 * doubled. A cell a spreadsheet would read as a formula (starting with `=`, `+`, `-`, `@`, a tab
 * or a carriage return) gets a leading apostrophe, unless it is a plain number (a negative
 * amount stays a number).
 */
export function csvCell(value: string | null | undefined): string {
  const v = formulaGuard(value ?? "");
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export const csvLine = (cells: (string | null | undefined)[]): string =>
  `${cells.map(csvCell).join(",")}\r\n`;

/** A transaction row with what the export shows of its portfolio and instrument. */
export interface ExportRow extends CoreTransaction {
  id: string;
  portfolioName: string;
  symbol: string | null;
  isin: string | null;
  instrumentName: string | null;
  externalId: string | null;
  description: string | null;
}

export function rowCells(r: ExportRow): string[] {
  // The row's own cash effect (`cashFlow`). A draft or archived row, which `cashFlow` zeroes, shows
  // what it would move once confirmed (its `status` says it doesn't count); every other status,
  // `cash_neutral` included, keeps `cashFlow`'s own figure. Plain decimal, never exponent form.
  const asIfConfirmed =
    r.status === "draft" || r.status === "archived" ? { ...r, status: "normal" as const } : r;
  const amount = cashFlow(asIfConfirmed).toFixed();
  return [
    r.executedAt.toISOString(),
    r.type,
    r.portfolioName,
    r.symbol ?? "",
    r.isin ?? "",
    r.instrumentName ?? "",
    r.quantity,
    r.price,
    r.currency,
    r.fees,
    r.tax ?? "",
    amount,
    r.source ?? "",
    r.externalId ?? "",
    r.description ?? "",
    r.status ?? "normal",
  ];
}

/**
 * The CSV as a stream: UTF-8 BOM and header first, then `fetchBatch` pages of at most
 * `EXPORT_BATCH_SIZE` rows until one comes back short. Only the current batch is in memory;
 * the stream pulls the next batch when the client has read the previous one.
 */
export function csvStream(
  fetchBatch: (after: { executedAt: Date; id: string } | null) => Promise<ExportRow[]>,
  /** The first page, already fetched by the caller (so a query error is a 500 before any byte
   *  is sent); fetched here when omitted. */
  firstBatch?: ExportRow[],
): Readable {
  let pending = firstBatch;
  let cursor: { executedAt: Date; id: string } | null = null;
  let started = false;
  let done = false;
  return new Readable({
    async read() {
      try {
        if (!started) {
          started = true;
          this.push(`${CSV_BOM}${csvLine([...CSV_COLUMNS])}`);
          return;
        }
        if (done) {
          this.push(null);
          return;
        }
        const batch = pending ?? (await fetchBatch(cursor));
        pending = undefined;
        if (batch.length > 0) {
          const last = batch[batch.length - 1]!;
          cursor = { executedAt: last.executedAt, id: last.id };
          this.push(batch.map((r) => csvLine(rowCells(r))).join(""));
        }
        if (batch.length < EXPORT_BATCH_SIZE) done = true;
        if (batch.length === 0) this.push(null);
      } catch (err) {
        this.destroy(err as Error);
      }
    },
  });
}
