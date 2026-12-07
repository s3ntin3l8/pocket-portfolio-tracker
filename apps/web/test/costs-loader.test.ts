import { beforeEach, describe, expect, it, vi } from "vitest";
import { sampleReport } from "./costs-fixtures";

const h = vi.hoisted(() => ({
  api: null as Record<string, ReturnType<typeof vi.fn>> | null,
  portfolios: [] as { id: string; name: string; accountHolderId: string | null }[],
  scope: { kind: "all" } as
    | { kind: "all" }
    | { kind: "portfolio"; portfolioId: string }
    | { kind: "holder"; holderId: string },
}));

vi.mock("@/lib/server-api/_shared", () => ({
  getServerApi: async () => h.api,
  listPortfoliosCached: async () => h.portfolios,
  resolveEffectiveScope: async () => h.scope,
}));

import { loadCostsReport } from "@/lib/server-api/costs";

const tx = (id: string, o: Record<string, unknown> = {}) => ({
  id,
  portfolioId: "p1",
  instrumentId: "i1",
  type: "buy",
  quantity: "1",
  price: "10",
  fees: "1",
  status: "normal",
  currency: "EUR",
  executedAt: `2026-0${id.length}-01T00:00:00.000Z`,
  instrument: { symbol: "AAA", name: "Alpha", displayName: null },
  ...o,
});

beforeEach(() => {
  h.portfolios = [
    { id: "p1", name: "One", accountHolderId: "h1" },
    { id: "p2", name: "Two", accountHolderId: "h1" },
    { id: "p3", name: "Three", accountHolderId: "h2" },
  ];
  h.scope = { kind: "all" };
  const report = sampleReport();
  h.api = {
    getNetworthFees: vi.fn(async () => report),
    getPortfolioFees: vi.fn(async () => report),
    listNetworthTransactionsPaginated: vi.fn(async () => ({
      rows: [tx("a"), tx("bb", { status: "draft" }), tx("ccc", { status: "archived" })],
      total: 3,
    })),
    listTransactionsPaginated: vi.fn(async (id: string) => ({
      rows: [tx(`${id}x`, { portfolioId: id })],
      total: 1,
    })),
    getInstrument: vi.fn(async (id: string) => ({ id, symbol: id.toUpperCase(), name: `N ${id}` })),
  };
});

describe("loadCostsReport", () => {
  it("reads the aggregate with the fee filter and leaves drafts and archived rows out", async () => {
    const r = await loadCostsReport(2026);
    if (r.status !== "ok") throw new Error(r.status);
    expect(h.api!.getNetworthFees).toHaveBeenCalledWith(undefined, 2026);
    expect(h.api!.listNetworthTransactionsPaginated).toHaveBeenCalledWith(
      1,
      100,
      undefined,
      "2026",
      undefined,
      undefined,
      undefined,
      { hasFees: true },
    );
    expect(r.rows!.map((x) => x.id)).toEqual(["a"]);
    expect(r.rowsTotal).toBe(1);
    // Names from the rows, the rest looked up.
    expect(r.instruments.i1).toEqual({ symbol: "AAA", name: "Alpha" });
    expect(r.instruments.a).toEqual({ symbol: "A", name: "N a" });
    expect(r.instruments.b).toEqual({ symbol: "B", name: "N b" });
  });

  it("uses one portfolio's report and list in a portfolio scope", async () => {
    h.scope = { kind: "portfolio", portfolioId: "p3" };
    const r = await loadCostsReport(null);
    if (r.status !== "ok") throw new Error(r.status);
    expect(h.api!.getPortfolioFees).toHaveBeenCalledWith("p3", undefined);
    expect(r.scopePortfolios.map((p) => p.id)).toEqual(["p3"]);
    expect(r.rows!.map((x) => x.id)).toEqual(["p3x"]);
  });

  it("merges a holder's depots, newest first", async () => {
    h.scope = { kind: "holder", holderId: "h1" };
    const r = await loadCostsReport(2026);
    if (r.status !== "ok") throw new Error(r.status);
    expect(h.api!.getNetworthFees).toHaveBeenCalledWith("h1", 2026);
    expect(r.scopePortfolios.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(r.rows!.map((x) => x.id).sort()).toEqual(["p1x", "p2x"]);
    expect(r.rowsTotal).toBe(2);
  });

  it("still renders the report when the list fails, and fails when the report does", async () => {
    h.api!.listNetworthTransactionsPaginated!.mockRejectedValue(new Error("boom"));
    const r = await loadCostsReport(2026);
    expect(r.status).toBe("ok");
    if (r.status === "ok") expect(r.rows).toBeNull();

    h.api!.getNetworthFees!.mockRejectedValue(
      Object.assign(new Error("x"), { status: 429, retryAfter: 5 }),
    );
    expect(await loadCostsReport(2026)).toEqual({ status: "rate_limited", retryAfter: 5 });
  });

  it("is unauthorized without an API client", async () => {
    h.api = null;
    expect(await loadCostsReport(2026)).toEqual({ status: "unauthorized" });
  });
});
