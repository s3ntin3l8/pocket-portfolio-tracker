import { beforeEach, describe, expect, it, vi } from "vitest";
import { holding, plan, report } from "./gold-fixtures";

const h = vi.hoisted(() => ({
  api: null as Record<string, ReturnType<typeof vi.fn>> | null,
  portfolios: [] as { id: string; name: string; accountHolderId: string | null }[],
  selected: null as string | null,
  holderId: undefined as string | undefined,
}));

vi.mock("@/lib/server-api/_shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server-api/_shared")>()),
  getServerApi: async () => h.api,
  listPortfoliosCached: async () => h.portfolios,
  getSelectedPortfolioId: async () => h.selected,
  resolveHolderScope: async () => h.holderId,
}));

import { loadGoldReport } from "@/lib/server-api";

beforeEach(() => {
  h.portfolios = [
    { id: "p1", name: "One", accountHolderId: "h1" },
    { id: "p2", name: "Two", accountHolderId: "h2" },
  ];
  h.selected = null;
  h.holderId = undefined;
  h.api = {
    getGold: vi.fn(async () => report()),
    getPortfolioGold: vi.fn(async () => report()),
  };
});

describe("loadGoldReport", () => {
  it("fills skew-safe defaults when an older API omits the new still-owed and price-time fields", async () => {
    const base = report({
      holdings: [holding({ priceAsOf: undefined as unknown as null })],
      plans: [plan({ outstandingTotal: undefined as unknown as string })],
    });
    const legacy = {
      ...base,
      totals: {
        ...base.totals,
        outstandingTotalByCurrency: undefined,
        outstandingDisplay: undefined,
      },
    };
    h.api!.getGold!.mockResolvedValueOnce(legacy);

    const res = await loadGoldReport();
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.data.totals.outstandingTotalByCurrency).toEqual(base.totals.outstandingByCurrency);
    expect(res.data.totals.outstandingDisplay).toBeNull();
    expect(res.data.holdings[0]?.priceAsOf).toBeNull();
    expect(res.data.plans[0]?.outstandingTotal).toBe(base.plans[0]!.outstandingPrincipal);
  });

  it("preserves the new fields when present and scopes by portfolio or holder", async () => {
    const resAll = await loadGoldReport();
    expect(resAll.status).toBe("ok");
    expect(h.api!.getGold).toHaveBeenCalledWith(undefined);
    if (resAll.status === "ok") {
      expect(resAll.data.totals.outstandingTotalByCurrency).toEqual({ IDR: "4125000" });
      expect(resAll.data.totals.outstandingDisplay).toBe("4125000");
      expect(resAll.data.holdings[0]?.priceAsOf).toBe("2026-03-10T09:00:00.000Z");
      expect(resAll.data.plans[0]?.outstandingTotal).toBe("4125000");
    }

    h.holderId = "h1";
    await loadGoldReport();
    expect(h.api!.getGold).toHaveBeenCalledWith("h1");

    h.selected = "p2";
    await loadGoldReport();
    expect(h.api!.getPortfolioGold).toHaveBeenCalledWith("p2");
  });

  it("returns empty without portfolios, unauthorized without a session, and classifies errors", async () => {
    h.portfolios = [];
    expect((await loadGoldReport()).status).toBe("empty");

    h.portfolios = [{ id: "p1", name: "One", accountHolderId: null }];
    h.api!.getGold!.mockRejectedValueOnce(new Error("boom"));
    expect((await loadGoldReport()).status).toBe("unavailable");

    h.api = null;
    expect((await loadGoldReport()).status).toBe("unauthorized");
  });
});
