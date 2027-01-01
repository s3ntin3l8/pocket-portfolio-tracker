import { describe, it, expect, vi } from "vitest";
import {
  BULK_CHUNK,
  groupIdsByPortfolio,
  runBulkByPortfolio,
} from "../src/components/transactions-table/bulk";

describe("groupIdsByPortfolio", () => {
  it("groups ids per portfolio, preserving order", () => {
    const g = groupIdsByPortfolio([
      { id: "a", portfolioId: "p1" },
      { id: "b", portfolioId: "p2" },
      { id: "c", portfolioId: "p1" },
    ]);
    expect(g.get("p1")).toEqual(["a", "c"]);
    expect(g.get("p2")).toEqual(["b"]);
  });
});

describe("runBulkByPortfolio", () => {
  it("splits a large selection into BULK_CHUNK-sized requests per portfolio", async () => {
    const ids = Array.from({ length: BULK_CHUNK * 2 + 7 }, (_, i) => `id${i}`);
    const fn = vi.fn(async (_p: string, chunk: string[]) => chunk.length);
    const { results, failures } = await runBulkByPortfolio(
      new Map([
        ["p1", ids],
        ["p2", ["x"]],
      ]),
      fn,
    );
    expect(failures).toEqual([]);
    expect(fn).toHaveBeenCalledTimes(4);
    expect(results.reduce((a, b) => a + b, 0)).toBe(ids.length + 1);
    expect(Math.max(...results)).toBe(BULK_CHUNK);
  });

  it("does nothing for an empty selection", async () => {
    const fn = vi.fn();
    expect(await runBulkByPortfolio(new Map(), fn)).toEqual({ results: [], failures: [] });
    expect(fn).not.toHaveBeenCalled();
  });

  it("returns one result and one failure when one portfolio resolves and one rejects", async () => {
    const err = new Error("429");
    const fn = vi.fn(async (portfolioId: string, ids: string[]) => {
      if (portfolioId === "p2") throw err;
      return ids.length;
    });
    const outcome = await runBulkByPortfolio(
      new Map([
        ["p1", ["a", "b"]],
        ["p2", ["c"]],
      ]),
      fn,
    );
    expect(outcome.results).toEqual([2]);
    expect(outcome.failures).toEqual([{ portfolioId: "p2", error: err, completedIds: [] }]);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("stops a portfolio's later chunks after a failed chunk but still runs the other portfolios", async () => {
    const ids = Array.from({ length: BULK_CHUNK * 2 + 1 }, (_, i) => `id${i}`);
    const err = new Error("boom");
    const seen: string[] = [];
    const fn = vi.fn(async (portfolioId: string, chunk: string[]) => {
      seen.push(portfolioId);
      if (portfolioId === "p1" && seen.filter((p) => p === "p1").length === 2) throw err;
      return chunk.length;
    });
    const outcome = await runBulkByPortfolio(
      new Map([
        ["p1", ids],
        ["p2", ["x"]],
      ]),
      fn,
    );
    expect(seen.filter((p) => p === "p1")).toHaveLength(2);
    expect(seen.filter((p) => p === "p2")).toHaveLength(1);
    expect(outcome.failures).toEqual([
      { portfolioId: "p1", error: err, completedIds: ids.slice(0, BULK_CHUNK) },
    ]);
    expect([...outcome.results].sort((a, b) => a - b)).toEqual([1, BULK_CHUNK]);
  });
});
