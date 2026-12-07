import { describe, expect, it } from "vitest";
import type { Transaction } from "@portfolio/api-client";
import {
  costsCsv,
  countsAsCost,
  firstCostYear,
  kindSegments,
  largestKind,
  parseCostsYear,
  rowCost,
  sortedInstruments,
  yearRow,
} from "../src/lib/reports/costs";
import { sampleReport, totals } from "./costs-fixtures";

describe("parseCostsYear", () => {
  it("defaults to this year, reads a year and `all`", () => {
    expect(parseCostsYear(undefined, 2026)).toBe(2026);
    expect(parseCostsYear("2024", 2026)).toBe(2024);
    expect(parseCostsYear("all", 2026)).toBeNull();
    expect(parseCostsYear("nonsense", 2026)).toBe(2026);
  });
});

describe("report picks", () => {
  it("finds a year row, the first year with a cost and the largest kind", () => {
    const r = sampleReport();
    expect(yearRow(r, 2026)?.total).toBe("10.05");
    expect(yearRow(r, 2020)).toBeNull();
    expect(firstCostYear(r)).toBe(2025);
    const largest = largestKind(r.total);
    expect(largest?.kind).toBe("financing");
    expect(largest?.amount).toBe(30);
    expect(largest?.share).toBeCloseTo(30 / 62.07);
    expect(largestKind(totals({}))).toBeNull();
  });

  it("stacks only positive kinds, keeping each kind's step", () => {
    const segs = kindSegments(totals({ order: "1", account: "2", financing: "-1", total: "2" }));
    expect(segs).toEqual([
      { kind: "order", index: 0, value: 1 },
      { kind: "account", index: 2, value: 2 },
    ]);
  });

  it("sorts instruments by cost with the no-instrument row last", () => {
    expect(sortedInstruments(sampleReport().byInstrument).map((r) => r.instrumentId)).toEqual([
      "b",
      "a",
      null,
    ]);
  });
});

const tx = (o: Partial<Transaction>): Transaction =>
  ({
    id: "t",
    portfolioId: "p1",
    instrumentId: null,
    type: "buy",
    quantity: "1",
    price: "100",
    fees: "1.5",
    tax: null,
    currency: "EUR",
    executedAt: "2026-03-14T10:00:00.000Z",
    source: "manual",
    status: "normal",
    feeKind: "order",
    instrument: null,
    ...o,
  }) as Transaction;

describe("rowCost", () => {
  it("is what the report's classifier counts for the row, as a decimal string", () => {
    expect(rowCost(tx({}))).toBe("1.5");
    expect(rowCost(tx({ type: "fee", price: "1.1", fees: "2.2" }))).toBe("3.3");
    // Covered by a reward: only its own fees.
    expect(rowCost(tx({ type: "fee", price: "3", fees: "0.5", status: "cash_neutral" }))).toBe(
      "0.5",
    );
    // A loan's fee leg counts its price as financing even when reward-covered.
    expect(
      rowCost({ type: "fee", price: "3", fees: "0.5", status: "cash_neutral", loanId: "l1" }),
    ).toBe("3.5");
    // A repayment's fees are its financing margin.
    expect(
      rowCost({
        type: "loan_repayment",
        price: "987500",
        fees: "192500",
        status: "normal",
        loanId: "l1",
      }),
    ).toBe("192500");
  });
});

describe("countsAsCost", () => {
  it("leaves drafts and archived rows out, as the report does", () => {
    expect(countsAsCost({ status: "normal" })).toBe(true);
    expect(countsAsCost({ status: "cash_neutral" })).toBe(true);
    expect(countsAsCost({ status: "draft" })).toBe(false);
    expect(countsAsCost({ status: "archived" })).toBe(false);
  });
});

describe("costsCsv", () => {
  it("says when the rows are not every matching row", () => {
    const labels = {
      depot: () => "",
      kind: () => "",
      type: (t: string) => t,
      truncated: (n: number, total: number) => `only ${n} of ${total}`,
    };
    expect(costsCsv([tx({ id: "x" })], sampleReport(), labels, 3).rows[1]).toEqual(["only 1 of 3"]);
    expect(costsCsv([tx({ id: "x" })], sampleReport(), labels, 1).rows[1]).toEqual([]);
  });

  it("writes the rows, then the per-year section", () => {
    const csv = costsCsv([tx({ id: "x" })], sampleReport(), {
      depot: () => "Depot A",
      kind: (k) => k ?? "",
      type: (t) => t,
      truncated: (n, total) => `only ${n} of ${total}`,
    });
    expect(csv.headers[0]).toBe("date");
    expect(csv.rows[0]).toEqual([
      "2026-03-14",
      "buy",
      "",
      "Depot A",
      "1",
      "100",
      "1.5",
      "1.5",
      "EUR",
      "order",
    ]);
    expect(csv.rows[1]).toEqual([]);
    expect(csv.rows[2]![0]).toBe("year");
    expect(csv.rows.at(-1)).toEqual([
      2026,
      "4.05",
      "0",
      "0",
      "6",
      "0",
      "10.05",
      "108",
      "0.0375",
      "EUR",
    ]);
    expect(csv.rows[3]![8]).toBe("");
  });
});
