import type { InboxDocument } from "@portfolio/api-client";

/**
 * The Documents report's coverage: which annual tax report is in Pocket for which depot and
 * tax year (STRUCTURE-reports, "Documents").
 *
 * Only a document of kind `annual_tax_report` fills a cell. A depot's reports are expected from
 * the year of its first transaction on; a depot the API says issues none (no transaction, or
 * gold only) is not a row.
 */

/** A depot as the grid reads it. */
export interface CoverageDepot {
  id: string;
  name: string;
  /** UTC `YYYY-MM-DD` of the earliest confirmed transaction, or null without one. */
  firstTransactionDate: string | null;
  annualTaxReportExpected: boolean;
}

/** A portfolio of `GET /portfolios` as a coverage depot. The two fields are optional on the
 *  client type only because other portfolio responses omit them. */
export function toCoverageDepot(p: {
  id: string;
  name: string;
  firstTransactionDate?: string | null;
  annualTaxReportExpected?: boolean;
}): CoverageDepot {
  return {
    id: p.id,
    name: p.name,
    firstTransactionDate: p.firstTransactionDate ?? null,
    annualTaxReportExpected: p.annualTaxReportExpected ?? true,
  };
}

export type CoverageCell =
  | { kind: "in"; year: number; doc: InboxDocument }
  | { kind: "missing"; year: number }
  | { kind: "none"; year: number };

export interface CoverageRow {
  depot: CoverageDepot;
  cells: CoverageCell[];
}

export interface DocumentsCoverage {
  /** Tax years across, oldest first: the earliest expected year over the depots (or the last
   *  completed year) to the last completed year. Empty when no depot is a row. */
  years: number[];
  rows: CoverageRow[];
  /** The last completed tax year: the one whose reports are due. */
  latestYear: number;
  /** Depots with a report in for `latestYear`. */
  latestIn: number;
  /** Depots expected but without a report for `latestYear`. */
  latestMissing: CoverageDepot[];
}

/** Newest first, then by file name: the ledger's and every "first" pick's order. */
export function byStoredAtDesc(a: InboxDocument, b: InboxDocument): number {
  if (a.storedAt !== b.storedAt) return a.storedAt < b.storedAt ? 1 : -1;
  return (a.originalFilename ?? "").localeCompare(b.originalFilename ?? "");
}

/**
 * The coverage grid for `depots` (the scope's depots, in their list order) over `documents`.
 * `currentYear` is today's year; reports for it arrive only after it ends, so the grid stops at
 * the year before. A document of another depot, or without a year, is not in the grid.
 */
export function documentsCoverage(
  depots: CoverageDepot[],
  documents: InboxDocument[],
  currentYear: number,
): DocumentsCoverage {
  const latestYear = currentYear - 1;
  const byDepotYear = new Map<string, InboxDocument>();
  for (const doc of [...documents].sort(byStoredAtDesc)) {
    if (doc.kind !== "annual_tax_report" || !doc.portfolioId || doc.taxYear == null) continue;
    const key = `${doc.portfolioId}:${doc.taxYear}`;
    // The newest upload for a depot and year is the one the cell opens.
    if (!byDepotYear.has(key)) byDepotYear.set(key, doc);
  }

  const expected = depots
    .filter((d) => d.annualTaxReportExpected)
    .map((depot) => ({
      depot,
      from: depot.firstTransactionDate ? Number(depot.firstTransactionDate.slice(0, 4)) : Infinity,
    }));
  const earliest = Math.min(latestYear, ...expected.map((e) => e.from));
  const years =
    expected.length === 0
      ? []
      : Array.from({ length: latestYear - earliest + 1 }, (_, i) => earliest + i);

  const rows = expected.map<CoverageRow>(({ depot, from }) => ({
    depot,
    cells: years.map<CoverageCell>((year) => {
      const doc = byDepotYear.get(`${depot.id}:${year}`);
      if (doc) return { kind: "in", year, doc };
      return year >= from ? { kind: "missing", year } : { kind: "none", year };
    }),
  }));

  const latestCell = (row: CoverageRow) => row.cells[row.cells.length - 1];
  return {
    years,
    rows,
    latestYear,
    latestIn: rows.filter((r) => latestCell(r)?.kind === "in").length,
    latestMissing: rows.filter((r) => latestCell(r)?.kind === "missing").map((r) => r.depot),
  };
}

/** The strip's counts: all documents, by source, those that are not annual reports, and the
 *  newest one. */
export function documentsSummary(documents: InboxDocument[]) {
  const fromSync = documents.filter((d) => d.source === "pytr").length;
  const newest = [...documents].sort(byStoredAtDesc)[0] ?? null;
  return {
    total: documents.length,
    fromSync,
    uploaded: documents.length - fromSync,
    other: documents.filter((d) => d.kind !== "annual_tax_report").length,
    depots: new Set(documents.map((d) => d.portfolioId).filter(Boolean)).size,
    newest,
  };
}

/** Ledger filters: depot id, tax year (`"none"` for documents without one) and a search text. */
export interface DocumentsFilter {
  depot: string | null;
  year: string | null;
  query: string;
}

export function filterDocuments(
  documents: InboxDocument[],
  { depot, year, query }: DocumentsFilter,
): InboxDocument[] {
  const q = query.trim().toLocaleLowerCase();
  return documents.filter((d) => {
    if (depot && d.portfolioId !== depot) return false;
    if (year && String(d.taxYear ?? "none") !== year) return false;
    if (!q) return true;
    return [d.originalFilename, d.portfolioLabel, d.taxYear?.toString()]
      .filter(Boolean)
      .some((s) => s!.toLocaleLowerCase().includes(q));
  });
}

/** The ledger's year groups, newest year first; documents without a year come last. */
export function groupByYear(
  documents: InboxDocument[],
): { year: number | null; docs: InboxDocument[] }[] {
  const groups = new Map<number | null, InboxDocument[]>();
  for (const doc of [...documents].sort(byStoredAtDesc)) {
    const list = groups.get(doc.taxYear) ?? [];
    list.push(doc);
    groups.set(doc.taxYear, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : b - a))
    .map(([year, docs]) => ({ year, docs }));
}

/** `?upload=` value: `1` (no preset) or `<portfolioId>~<year>` from a missing cell. */
export function uploadParam(portfolioId: string, year: number): string {
  return `${portfolioId}~${year}`;
}

export function parseUploadParam(value: string): {
  portfolioId: string | null;
  year: number | null;
} {
  const [id, y] = value.split("~");
  const year = y && /^\d{4}$/.test(y) ? Number(y) : null;
  return { portfolioId: id && id !== "1" ? id : null, year };
}
