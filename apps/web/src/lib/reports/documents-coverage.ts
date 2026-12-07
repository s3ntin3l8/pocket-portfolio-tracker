import type { InboxDocument } from "@portfolio/api-client";

/**
 * The Documents report's coverage: which annual tax report is in Pocket for which depot and
 * tax year (STRUCTURE-reports, "Documents").
 *
 * What the API gives and what it does not (so the page says only what it knows):
 * - A document carries a depot (`portfolioId`) and a tax year, but no kind. Every tax-report
 *   document with a year counts as that depot's report for that year; the page never splits
 *   "annual report" from "other document".
 * - A depot carries no opening date. A depot is taken to exist from the year of its first
 *   report on; the years before it are "no report expected" (neutral), never "missing". A
 *   depot with no report at all is expected only for the last completed tax year.
 * Both are said on the page in plain words.
 */

/** A depot as the grid lists it. */
export interface CoverageDepot {
  id: string;
  name: string;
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
  /** Tax years across, oldest first: earliest report year (or the last completed year) to the
   *  last completed year. Empty when there is no depot. */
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
  const firstYear = new Map<string, number>();
  for (const doc of [...documents].sort(byStoredAtDesc)) {
    if (!doc.portfolioId || doc.taxYear == null || doc.taxYear > latestYear) continue;
    const key = `${doc.portfolioId}:${doc.taxYear}`;
    // The newest upload for a depot and year is the one the cell opens.
    if (!byDepotYear.has(key)) byDepotYear.set(key, doc);
    const seen = firstYear.get(doc.portfolioId);
    if (seen === undefined || doc.taxYear < seen) firstYear.set(doc.portfolioId, doc.taxYear);
  }

  const depotIds = new Set(depots.map((d) => d.id));
  const earliest = Math.min(
    latestYear,
    ...[...firstYear.entries()].filter(([id]) => depotIds.has(id)).map(([, y]) => y),
  );
  const years =
    depots.length === 0
      ? []
      : Array.from({ length: latestYear - earliest + 1 }, (_, i) => earliest + i);

  const rows = depots.map<CoverageRow>((depot) => {
    const from = firstYear.get(depot.id) ?? latestYear;
    return {
      depot,
      cells: years.map<CoverageCell>((year) => {
        const doc = byDepotYear.get(`${depot.id}:${year}`);
        if (doc) return { kind: "in", year, doc };
        return year >= from ? { kind: "missing", year } : { kind: "none", year };
      }),
    };
  });

  const latestCell = (row: CoverageRow) => row.cells[row.cells.length - 1];
  return {
    years,
    rows,
    latestYear,
    latestIn: rows.filter((r) => latestCell(r)?.kind === "in").length,
    latestMissing: rows.filter((r) => latestCell(r)?.kind === "missing").map((r) => r.depot),
  };
}

/** The strip's counts: all documents, by source, and the newest one. */
export function documentsSummary(documents: InboxDocument[]) {
  const fromSync = documents.filter((d) => d.source === "pytr").length;
  const newest = [...documents].sort(byStoredAtDesc)[0] ?? null;
  return {
    total: documents.length,
    fromSync,
    uploaded: documents.length - fromSync,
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
