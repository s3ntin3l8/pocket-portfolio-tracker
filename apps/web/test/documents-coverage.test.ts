import { describe, it, expect } from "vitest";
import type { InboxDocument } from "@portfolio/api-client";
import {
  documentsCoverage,
  documentsSummary,
  filterDocuments,
  groupByYear,
  parseUploadParam,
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

const A = { id: "a", name: "Depot A" };
const B = { id: "b", name: "Depot B" };
const C = { id: "c", name: "Depot C" };

describe("documentsCoverage", () => {
  it("spans the earliest report year to the last completed year", () => {
    const cov = documentsCoverage(
      [A, B],
      [doc({ taxYear: 2023 }), doc({ portfolioId: "b" })],
      2026,
    );
    expect(cov.years).toEqual([2023, 2024, 2025]);
    expect(cov.latestYear).toBe(2025);
  });

  it("marks in, missing from the depot's first report on, and not expected before it", () => {
    const cov = documentsCoverage(
      [A, B],
      [doc({ taxYear: 2023 }), doc({ taxYear: 2025, portfolioId: "b" })],
      2026,
    );
    expect(cov.rows[0]!.cells.map((c) => c.kind)).toEqual(["in", "missing", "missing"]);
    expect(cov.rows[1]!.cells.map((c) => c.kind)).toEqual(["none", "none", "in"]);
    expect(cov.latestIn).toBe(1);
    expect(cov.latestMissing).toEqual([A]);
  });

  it("expects a depot with no report only for the last completed year", () => {
    const cov = documentsCoverage([A, C], [doc({ taxYear: 2024 })], 2026);
    expect(cov.rows[1]!.cells.map((c) => c.kind)).toEqual(["none", "missing"]);
    expect(cov.latestMissing).toEqual([A, C]);
  });

  it("ignores this year's documents, other depots and documents without a year", () => {
    const cov = documentsCoverage(
      [A],
      [
        doc({ taxYear: 2026 }),
        doc({ taxYear: null }),
        doc({ portfolioId: "z", taxYear: 2019 }),
        doc({ portfolioId: null, taxYear: 2018 }),
      ],
      2026,
    );
    expect(cov.years).toEqual([2025]);
    expect(cov.rows[0]!.cells[0]!.kind).toBe("missing");
  });

  it("opens the newest upload when a depot has two for one year", () => {
    const older = doc({ storedAt: "2026-01-01T00:00:00Z" });
    const newer = doc({ storedAt: "2026-03-01T00:00:00Z" });
    const cell = documentsCoverage([A], [older, newer], 2026).rows[0]!.cells[0]!;
    expect(cell.kind === "in" && cell.doc.id).toBe(newer.id);
  });

  it("has no years without a depot", () => {
    expect(documentsCoverage([], [doc({})], 2026).years).toEqual([]);
  });
});

describe("documentsSummary", () => {
  it("counts by source, depots and the newest document", () => {
    const a = doc({ source: "pytr", storedAt: "2026-04-14T00:00:00Z" });
    const s = documentsSummary([a, doc({ portfolioId: "b" }), doc({ portfolioId: null })]);
    expect(s).toMatchObject({ total: 3, fromSync: 1, uploaded: 2, depots: 2 });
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
