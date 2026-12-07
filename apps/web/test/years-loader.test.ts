import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  api: null as Record<string, ReturnType<typeof vi.fn>> | null,
  portfolios: [] as { id: string; name: string; accountHolderId: string | null }[],
  selected: null as string | null,
  holderId: undefined as string | undefined,
}));

vi.mock("@/lib/server-api/_shared", () => ({
  getServerApi: async () => h.api,
  listPortfoliosCached: async () => h.portfolios,
  getSelectedPortfolioId: async () => h.selected,
  resolveHolderScope: async () => h.holderId,
}));

import { loadFeesOverview, loadYearLedger } from "@/lib/server-api/years";

beforeEach(() => {
  h.portfolios = [
    { id: "p1", name: "One", accountHolderId: "h1" },
    { id: "p2", name: "Two", accountHolderId: "h1" },
    { id: "p3", name: "Three", accountHolderId: "h2" },
  ];
  h.selected = null;
  h.holderId = undefined;
  h.api = {
    getNetworthYears: vi.fn(async () => ({ years: [] })),
    getPortfolioYears: vi.fn(async () => ({ years: [] })),
    getNetworthFees: vi.fn(async () => ({ total: {} })),
    getPortfolioFees: vi.fn(async () => ({ total: {} })),
  };
});

describe("overview loaders", () => {
  it("read every portfolio by default", async () => {
    const r = await loadYearLedger();
    expect(h.api!.getNetworthYears).toHaveBeenCalledWith(undefined);
    expect(r.status === "ok" && r.portfolios.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    await loadFeesOverview();
    expect(h.api!.getNetworthFees).toHaveBeenCalledWith(undefined);
  });

  it("read one holder's depots on a holder scope", async () => {
    h.holderId = "h1";
    const r = await loadYearLedger();
    expect(h.api!.getNetworthYears).toHaveBeenCalledWith("h1");
    expect(r.status === "ok" && r.portfolios.map((p) => p.id)).toEqual(["p1", "p2"]);
    await loadFeesOverview();
    expect(h.api!.getNetworthFees).toHaveBeenCalledWith("h1");
  });

  it("read the selected portfolio's own routes", async () => {
    h.selected = "p3";
    const r = await loadYearLedger();
    expect(h.api!.getPortfolioYears).toHaveBeenCalledWith("p3");
    expect(r.status === "ok" && r.portfolios.map((p) => p.id)).toEqual(["p3"]);
    await loadFeesOverview();
    expect(h.api!.getPortfolioFees).toHaveBeenCalledWith("p3");
  });

  it("say empty without portfolios, unauthorized without a session, and classify failures", async () => {
    h.portfolios = [];
    expect((await loadYearLedger()).status).toBe("empty");
    expect((await loadFeesOverview()).status).toBe("empty");
    h.portfolios = [{ id: "p1", name: "One", accountHolderId: null }];
    h.api!.getNetworthYears!.mockRejectedValueOnce(new Error("boom"));
    expect((await loadYearLedger()).status).toBe("unavailable");
    h.api!.getNetworthFees!.mockRejectedValueOnce(new Error("boom"));
    expect((await loadFeesOverview()).status).toBe("unavailable");
    h.api = null;
    expect((await loadYearLedger()).status).toBe("unauthorized");
    expect((await loadFeesOverview()).status).toBe("unauthorized");
  });
});
