import { describe, it, expect, vi } from "vitest";
import { ApiError } from "@portfolio/api-client";
import { h, PF } from "./server-api-helpers";
import * as api from "../src/lib/server-api";

describe("getSelectedPortfolioId", () => {
  it("returns the cookie's uuid, or null for 'all'/absent/holder scope", async () => {
    h.cookies = { pf: "p2" };
    expect(await api.getSelectedPortfolioId()).toBe("p2");
    h.cookies = { pf: "all" };
    expect(await api.getSelectedPortfolioId()).toBeNull();
    h.cookies = {};
    expect(await api.getSelectedPortfolioId()).toBeNull();
    // Holder scope also returns null (it's not a portfolio selection).
    h.cookies = { pf: "holder:h1" };
    expect(await api.getSelectedPortfolioId()).toBeNull();
  });
});

describe("scope precedence (?scope= header > pf cookie > all)", () => {
  it("prefers the proxy-provided ?scope= header over the cookie", async () => {
    h.cookies = { pf: "p1" };
    h.requestHeaders = { "x-pocket-scope": "p:p2" };
    expect(await api.getSelectedPortfolioId()).toBe("p2");
    h.requestHeaders = { "x-pocket-scope": "all" };
    expect(await api.getSelectedPortfolioId()).toBeNull();
  });

  it("ignores a malformed header and falls back to the cookie", async () => {
    h.cookies = { pf: "p1" };
    h.requestHeaders = { "x-pocket-scope": "nonsense" };
    expect(await api.getSelectedPortfolioId()).toBe("p1");
  });

  it("resolves a holder scope from the header for the layout selection", async () => {
    h.client.listPortfolios = async () => [
      { id: "p1", name: "A", baseCurrency: "IDR", accountHolderId: "h1" },
      { id: "p2", name: "B", baseCurrency: "EUR", accountHolderId: "h1" },
    ];
    h.client.listAccountHolders = async () => [{ id: "h1", name: "Self" }];
    h.requestHeaders = { "x-pocket-scope": "h:h1" };
    expect(await api.resolveSelection()).toMatchObject({
      selectedId: null,
      selectedHolderId: "h1",
    });
  });
});

describe("resolveSelection", () => {
  it("validates the cookie against the live list", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p2" };
    expect(await api.resolveSelection()).toMatchObject({
      status: "ok",
      selectedId: "p2",
      selectedHolderId: null,
    });
  });

  it("collapses an unknown/stale id to the aggregate", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "ghost" };
    const res = await api.resolveSelection();
    expect(res.selectedId).toBeNull();
    expect(res.portfolios).toHaveLength(2);
  });

  it("resolves a holder scope and validates against qualifying holders (≥2 portfolios)", async () => {
    // p1 and p2 both belong to holder h1 → h1 qualifies (≥2 portfolios).
    const pfWithHolders = [
      { id: "p1", name: "A", baseCurrency: "IDR", accountHolderId: "h1" },
      { id: "p2", name: "B", baseCurrency: "EUR", accountHolderId: "h1" },
    ];
    h.client.listPortfolios = async () => pfWithHolders;
    h.client.listAccountHolders = async () => [{ id: "h1", name: "Self" }];
    h.cookies = { pf: "holder:h1" };
    const res = await api.resolveSelection();
    expect(res.selectedId).toBeNull();
    expect(res.selectedHolderId).toBe("h1");
  });

  it("collapses a stale holder cookie to aggregate when holder no longer qualifies", async () => {
    // Only one portfolio for h2 → h2 doesn't qualify (< 2 portfolios).
    h.client.listPortfolios = async () => [
      { id: "p1", name: "A", baseCurrency: "IDR", accountHolderId: "h2" },
    ];
    h.client.listAccountHolders = async () => [{ id: "h2", name: "Child" }];
    h.cookies = { pf: "holder:h2" };
    const res = await api.resolveSelection();
    expect(res.selectedId).toBeNull();
    expect(res.selectedHolderId).toBeNull();
  });

  it("reports unavailable when not signed in", async () => {
    h.accessToken = null;
    expect(await api.resolveSelection()).toMatchObject({
      status: "unavailable",
      selectedId: null,
      selectedHolderId: null,
    });
  });
});

describe("getServerApi when auth is not configured", () => {
  it("returns unavailable even with a session", async () => {
    vi.resetModules();
    delete process.env.AUTH_SECRET;
    const fresh = await import("../src/lib/server-api");
    h.accessToken = "tok";
    expect(await fresh.loadMe()).toBeNull();
    // restore for any later imports
    process.env.AUTH_SECRET = "test-secret";
  });
});

describe("loadAnomalyBadge", () => {
  it("counts aggregate anomalies whatever their severity", async () => {
    h.client.getNetworthAnomalies = async () => ({
      anomalies: [{ severity: "warning" }, { severity: "error" }, { severity: "warning" }],
    });
    expect(await api.loadAnomalyBadge()).toEqual({ count: 3 });
  });

  it("leaves dismissed anomalies out of the count", async () => {
    h.client.getNetworthAnomalies = async () => ({
      anomalies: [{ severity: "warning" }, { severity: "warning", dismissed: true }],
    });
    expect(await api.loadAnomalyBadge()).toEqual({ count: 1 });
  });

  it("uses the selected portfolio's anomalies when one is selected", async () => {
    h.cookies = { pf: "p2" };
    const getAnomalies = vi.fn(async () => ({ anomalies: [{ severity: "warning" }] }));
    h.client.getAnomalies = getAnomalies;
    expect(await api.loadAnomalyBadge()).toEqual({ count: 1 });
    expect(getAnomalies).toHaveBeenCalledWith("p2");
  });

  it("shows no badge when the fetch fails", async () => {
    h.client.getNetworthAnomalies = async () => {
      throw new Error("x");
    };
    expect(await api.loadAnomalyBadge()).toEqual({ count: 0 });
  });
});

describe("loadImport", () => {
  it("classifies a 429 as rate_limited", async () => {
    h.client.getImport = async () => {
      throw new ApiError(429, JSON.stringify({ error: "rate_limited" }));
    };
    expect(await api.loadImport("imp1")).toEqual({ status: "rate_limited", retryAfter: null });
  });

  it("maps a 404 to not_found", async () => {
    h.client.getImport = async () => {
      throw new ApiError(404, '{"error":"not_found"}');
    };
    expect(await api.loadImport("imp1")).toEqual({ status: "not_found" });
  });

  it("classifies a 503 as unavailable", async () => {
    h.client.getImport = async () => {
      throw new ApiError(503, "boom");
    };
    expect(await api.loadImport("imp1")).toEqual({ status: "unavailable" });
  });

  it("reports unauthorized with no session", async () => {
    h.accessToken = null;
    expect(await api.loadImport("imp1")).toEqual({ status: "unauthorized" });
  });

  it("wraps a successful load", async () => {
    h.client.getImport = async () => ({ id: "imp1", status: "draft", drafts: [] });
    expect(await api.loadImport("imp1")).toEqual({
      status: "ok",
      data: { id: "imp1", status: "draft", drafts: [] },
    });
  });
});

describe("loadImports", () => {
  it("returns a failure status when listImports rejects, not an empty list", async () => {
    h.client.listImports = async () => {
      throw new ApiError(503, "boom");
    };
    expect(await api.loadImports()).toEqual({ status: "unavailable" });
  });

  it("classifies a 429 as rate_limited", async () => {
    h.client.listImports = async () => {
      throw new ApiError(429, '{"error":"rate_limited"}', "12");
    };
    expect(await api.loadImports("batch1")).toEqual({
      status: "rate_limited",
      retryAfter: 12,
    });
  });

  it("wraps a successful list", async () => {
    const rows = [{ id: "imp1", status: "draft" }];
    h.client.listImports = async () => rows;
    expect(await api.loadImports("batch1")).toEqual({ status: "ok", data: rows });
  });
});

describe("loadApiTokens", () => {
  it("returns rate_limited for ApiError(429)", async () => {
    h.client.listApiTokens = async () => {
      throw new ApiError(429, '{"error":"rate_limited"}');
    };
    expect(await api.loadApiTokens()).toEqual({ status: "rate_limited", retryAfter: null });
  });

  it("returns unavailable for ApiError(503)", async () => {
    h.client.listApiTokens = async () => {
      throw new ApiError(503, "boom");
    };
    expect(await api.loadApiTokens()).toEqual({ status: "unavailable" });
  });

  it("wraps a successful list", async () => {
    const rows = [{ id: "tok1", name: "cli" }];
    h.client.listApiTokens = async () => rows;
    expect(await api.loadApiTokens()).toEqual({ status: "ok", data: rows });
  });

  it("reports unauthorized with no session", async () => {
    h.accessToken = null;
    expect(await api.loadApiTokens()).toEqual({ status: "unauthorized" });
  });
});

describe("loadTrConnection and loadIbkrConnection", () => {
  it("return rate_limited for ApiError(429)", async () => {
    h.client.getTrConnection = async () => {
      throw new ApiError(429, '{"error":"rate_limited"}');
    };
    h.client.getIbkrConnection = async () => {
      throw new ApiError(429, '{"error":"rate_limited"}');
    };
    expect(await api.loadTrConnection()).toEqual({ status: "rate_limited", retryAfter: null });
    expect(await api.loadIbkrConnection()).toEqual({ status: "rate_limited", retryAfter: null });
  });

  it("return unavailable for ApiError(503)", async () => {
    h.client.getTrConnection = async () => {
      throw new ApiError(503, "boom");
    };
    h.client.getIbkrConnection = async () => {
      throw new ApiError(503, "boom");
    };
    expect(await api.loadTrConnection()).toEqual({ status: "unavailable" });
    expect(await api.loadIbkrConnection()).toEqual({ status: "unavailable" });
  });

  it("wrap a not-connected answer (null) as ok", async () => {
    h.client.getTrConnection = async () => null;
    h.client.getIbkrConnection = async () => null;
    expect(await api.loadTrConnection()).toEqual({ status: "ok", data: null });
    expect(await api.loadIbkrConnection()).toEqual({ status: "ok", data: null });
  });

  it("report unauthorized with no session", async () => {
    h.accessToken = null;
    expect(await api.loadTrConnection()).toEqual({ status: "unauthorized" });
    expect(await api.loadIbkrConnection()).toEqual({ status: "unauthorized" });
  });
});

describe("loadDocuments", () => {
  it("returns rate_limited for ApiError(429)", async () => {
    h.cookies = { pf: "p1" };
    h.client.listDocuments = async () => {
      throw new ApiError(429, '{"error":"rate_limited"}');
    };
    expect(await api.loadDocuments("tax_report")).toEqual({
      status: "rate_limited",
      retryAfter: null,
    });
  });

  it("returns unavailable for ApiError(503)", async () => {
    h.cookies = { pf: "p1" };
    h.client.listDocuments = async () => {
      throw new ApiError(503, "boom");
    };
    expect(await api.loadDocuments("tax_report")).toEqual({ status: "unavailable" });
  });

  it("wraps a successful list", async () => {
    h.cookies = { pf: "p1" };
    const docs = [{ id: "d1" }];
    h.client.listDocuments = async () => docs;
    expect(await api.loadDocuments("tax_report")).toEqual({ status: "ok", data: docs });
  });

  it("reports unauthorized with no session", async () => {
    h.accessToken = null;
    expect(await api.loadDocuments()).toEqual({ status: "unauthorized" });
  });
});

describe("loadIncomeStats scope", () => {
  it("returns the portfolio, holder and aggregate scope matching the selection", async () => {
    h.client.listPortfolios = async () => PF;
    h.client.getIncome = vi.fn(async () => ({ displayCurrency: "IDR", ttm: "12" }));
    h.client.getPortfolioIncome = vi.fn(async () => ({ displayCurrency: "EUR", ttm: "3" }));

    // Selected portfolio.
    h.cookies = { pf: "p2" };
    expect(await api.loadIncomeStats()).toMatchObject({
      status: "ok",
      scope: { kind: "portfolio", portfolioId: "p2" },
    });

    // Selected holder that owns two portfolios.
    h.client.listPortfolios = async () => [
      { id: "p1", name: "Main", baseCurrency: "IDR", accountHolderId: "h1" },
      { id: "p2", name: "DKB", baseCurrency: "EUR", accountHolderId: "h1" },
      { id: "p3", name: "Bank", baseCurrency: "IDR", accountHolderId: "h2" },
    ];
    h.cookies = { pf: "holder:h1" };
    expect(await api.loadIncomeStats()).toMatchObject({
      status: "ok",
      scope: { kind: "holder", holderId: "h1" },
    });

    // A holder that does not qualify (<2 portfolios) falls back to the aggregate.
    h.cookies = { pf: "holder:h2" };
    expect(await api.loadIncomeStats()).toMatchObject({
      status: "ok",
      scope: { kind: "all" },
    });

    // No selection.
    h.cookies = {};
    expect(await api.loadIncomeStats()).toMatchObject({
      status: "ok",
      scope: { kind: "all" },
    });
  });
});

describe("cost basis forwarding", () => {
  it("loadNetWorth() sends no cost basis for the aggregate scope", async () => {
    h.client.listPortfolios = async () => PF;
    const getNetWorth = vi.fn(async () => ({ portfolioCount: 2, netWorth: "100" }));
    h.client.getNetWorth = getNetWorth;
    h.client.getSummary = vi.fn();

    await api.loadNetWorth();
    expect(getNetWorth).toHaveBeenCalledWith(undefined, undefined, "max");
    expect(h.client.getSummary).not.toHaveBeenCalled();
  });

  it("loadNetWorth() sends no cost basis for a selected portfolio", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p2" };
    const getSummary = vi.fn(async () => ({ holdings: [], displayCurrency: "EUR" }));
    h.client.getSummary = getSummary;
    h.client.getPerformance = vi.fn(async () => ({
      xirr: 0.12,
      netWorth: "500",
      asOf: "2026-01-01",
    }));

    await api.loadNetWorth();
    expect(getSummary).toHaveBeenCalledWith("p2", undefined);
  });

  it('loadNetWorth("total_paid") sends the explicit mode', async () => {
    h.client.listPortfolios = async () => PF;
    const getNetWorth = vi.fn(async () => ({ portfolioCount: 2, netWorth: "100" }));
    h.client.getNetWorth = getNetWorth;

    await api.loadNetWorth("total_paid");
    expect(getNetWorth).toHaveBeenCalledWith("total_paid", undefined, "max");
  });

  it("loadHoldings() sends no cost basis for the aggregate scope", async () => {
    h.client.listPortfolios = async () => PF;
    const getNetWorth = vi.fn(async () => ({
      holdings: [],
      displayCurrency: "IDR",
      cash: {},
      cashTracked: false,
    }));
    h.client.getNetWorth = getNetWorth;
    h.client.getSummary = vi.fn();

    await api.loadHoldings();
    expect(getNetWorth).toHaveBeenCalledWith(undefined, undefined, "max");
    expect(h.client.getSummary).not.toHaveBeenCalled();
  });

  it("loadHoldings() sends no cost basis for a selected portfolio", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p2" };
    const getSummary = vi.fn(async () => ({
      holdings: [],
      displayCurrency: "EUR",
      cash: {},
      cashTracked: false,
    }));
    h.client.getSummary = getSummary;

    await api.loadHoldings();
    expect(getSummary).toHaveBeenCalledWith("p2", undefined);
  });

  it('loadHoldings("total_paid") sends the explicit mode for the aggregate scope', async () => {
    h.client.listPortfolios = async () => PF;
    const getNetWorth = vi.fn(async () => ({
      holdings: [],
      displayCurrency: "IDR",
      cash: {},
      cashTracked: false,
    }));
    h.client.getNetWorth = getNetWorth;
    h.client.getSummary = vi.fn();

    await api.loadHoldings("total_paid");
    expect(getNetWorth).toHaveBeenCalledWith("total_paid", undefined, "max");
    expect(h.client.getSummary).not.toHaveBeenCalled();
  });

  it('loadHoldings("total_paid") sends the explicit mode for a selected portfolio', async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p2" };
    const getSummary = vi.fn(async () => ({
      holdings: [],
      displayCurrency: "EUR",
      cash: {},
      cashTracked: false,
    }));
    h.client.getSummary = getSummary;

    await api.loadHoldings("total_paid");
    expect(getSummary).toHaveBeenCalledWith("p2", "total_paid");
  });
});
