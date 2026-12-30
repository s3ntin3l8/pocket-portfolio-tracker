import { describe, it, expect } from "vitest";
import type { InboxDocument } from "@portfolio/api-client";
import {
  documentsCoverage,
  documentsSummary,
  filterDocuments,
  groupByYear,
  parseUploadParam,
  toCoverageDepot,
  uploadParam,
} from "../src/lib/reports/documents-coverage";

let n = 0;
function doc(p: Partial<InboxDocument>): InboxDocument {
  n += 1;
  return {
    id: `d${n}`,
    category: "tax_report",
    kind: "annual_tax_report",
    taxYear: 2025,
    source: "upload",
    originalFilename: `report-${n}.pdf`,
    mimeType: "application/pdf",
    sizeBytes: 1000,
    portfolioId: "a",
    portfolioLabel: "Depot A",
    storedAt: `2026-02-0${(n % 9) + 1}T10:00:00Z`,
    ...p,
  };
}

const depot = (
  id: string,
  firstTransactionDate: string | null,
  annualTaxReportExpected = true,
) => ({ id, name: `Depot ${id}`, firstTransactionDate, annualTaxReportExpected });
const A = depot("a", "2023-05-02");
const B = depot("b", "2025-01-15");

const kinds = (cov: ReturnType<typeof documentsCoverage>, row: number) =>
  cov.rows[row]!.cells.map((c) => c.kind);

describe("documentsCoverage", () => {
  it("spans the earliest expected year over the depots to the last completed year", () => {
    const cov = documentsCoverage([B, A], [], 2026);
    expect(cov.years).toEqual([2023, 2024, 2025]);
    expect(cov.latestYear).toBe(2025);
  });

  it("is missing from the year of the first transaction on, and not expected before it", () => {
    const cov = documentsCoverage([depot("o", "2021-12-31"), A], [doc({ taxYear: 2024 })], 2026);
    expect(cov.years).toEqual([2021, 2022, 2023, 2024, 2025]);
    expect(kinds(cov, 1)).toEqual(["none", "none", "missing", "in", "missing"]);
  });

  it("does not fill a cell with a document of another kind", () => {
    const cov = documentsCoverage([A], [doc({ kind: "other" }), doc({ kind: null })], 2026);
    expect(kinds(cov, 0)).toEqual(["missing", "missing", "missing"]);
    expect(cov.latestIn).toBe(0);
    expect(cov.latestMissing).toEqual([A]);
  });

  it("leaves out a depot that issues no annual report, even with a document", () => {
    const gold = depot("g", "2019-03-01", false);
    const cov = documentsCoverage([A, gold], [doc({ portfolioId: "g" })], 2026);
    expect(cov.rows.map((r) => r.depot.id)).toEqual(["a"]);
    expect(cov.years).toEqual([2023, 2024, 2025]);
    expect(cov.latestMissing).toEqual([A]);
  });

  it("expects nothing yet from a depot opened this year", () => {
    const cov = documentsCoverage([depot("n", "2026-02-01")], [], 2026);
    expect(cov.years).toEqual([2025]);
    expect(kinds(cov, 0)).toEqual(["none"]);
    expect(cov.latestMissing).toEqual([]);
  });

  it("shows a report filed before the first transaction when the year is in the grid", () => {
    const cov = documentsCoverage([A, B], [doc({ portfolioId: "b", taxYear: 2024 })], 2026);
    expect(kinds(cov, 1)).toEqual(["none", "in", "missing"]);
  });

  it("ignores this year's documents, other depots and documents without a year", () => {
    const cov = documentsCoverage(
      [B],
      [
        doc({ taxYear: 2026, portfolioId: "b" }),
        doc({ taxYear: null, portfolioId: "b" }),
        doc({ portfolioId: "z", taxYear: 2019 }),
        doc({ portfolioId: null, taxYear: 2018 }),
      ],
      2026,
    );
    expect(cov.years).toEqual([2025]);
    expect(kinds(cov, 0)).toEqual(["missing"]);
  });

  it("opens the newest upload when a depot has two for one year", () => {
    const older = doc({ storedAt: "2026-01-01T00:00:00Z" });
    const newer = doc({ storedAt: "2026-03-01T00:00:00Z" });
    const cell = documentsCoverage(
      [B],
      [
        { ...older, portfolioId: "b" },
        { ...newer, portfolioId: "b" },
      ],
      2026,
    ).rows[0]!.cells[0]!;
    expect(cell.kind === "in" && cell.doc.id).toBe(newer.id);
  });

  it("has no years without a depot row", () => {
    expect(documentsCoverage([], [doc({})], 2026).years).toEqual([]);
    expect(documentsCoverage([depot("g", null, false)], [], 2026).years).toEqual([]);
  });
});

describe("toCoverageDepot", () => {
  it("keeps the API's fields and expects a report when they are absent", () => {
    expect(toCoverageDepot(A)).toEqual(A);
    expect(toCoverageDepot({ id: "x", name: "X" })).toEqual({
      id: "x",
      name: "X",
      firstTransactionDate: null,
      annualTaxReportExpected: true,
    });
  });
});

describe("documentsSummary", () => {
  it("counts by source, depots, other documents and the newest document", () => {
    const a = doc({ source: "pytr", storedAt: "2026-04-14T00:00:00Z" });
    const s = documentsSummary([
      a,
      doc({ portfolioId: "b", kind: "other" }),
      doc({ portfolioId: null }),
    ]);
    expect(s).toMatchObject({ total: 3, fromSync: 1, uploaded: 2, other: 1, depots: 2 });
    expect(s.newest?.id).toBe(a.id);
  });
});

describe("filterDocuments and groupByYear", () => {
  const docs = [
    doc({ taxYear: 2024, originalFilename: "Steuerbericht_2024.pdf" }),
    doc({ taxYear: 2025, portfolioId: "b", portfolioLabel: "Broker B" }),
    doc({ taxYear: null, originalFilename: "statement.pdf" }),
  ];

  it("filters by depot, year (none included) and search", () => {
    expect(filterDocuments(docs, { depot: "b", year: null, query: "" })).toHaveLength(1);
    expect(filterDocuments(docs, { depot: null, year: "none", query: "" })).toHaveLength(1);
    expect(filterDocuments(docs, { depot: null, year: null, query: "steuer" })).toHaveLength(1);
    expect(filterDocuments(docs, { depot: null, year: null, query: "broker b" })).toHaveLength(1);
    expect(filterDocuments(docs, { depot: null, year: "2024", query: "" })).toHaveLength(1);
  });

  it("groups newest year first, no year last", () => {
    expect(groupByYear(docs).map((g) => g.year)).toEqual([2025, 2024, null]);
  });
});

describe("upload param", () => {
  it("round-trips a depot and year preset", () => {
    expect(parseUploadParam(uploadParam("abc-1", 2025))).toEqual({
      portfolioId: "abc-1",
      year: 2025,
    });
  });
  it("reads `1` as no preset and ignores a bad year", () => {
    expect(parseUploadParam("1")).toEqual({ portfolioId: null, year: null });
    expect(parseUploadParam("abc~20x")).toEqual({ portfolioId: "abc", year: null });
  });
});
