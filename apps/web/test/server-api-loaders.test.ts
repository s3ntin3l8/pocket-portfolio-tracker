import { describe, it, expect, vi } from "vitest";
import { h, PF, doc } from "./server-api-helpers";
import * as api from "../src/lib/server-api";

describe("loadTransactionsAcrossPortfolios (holder scope)", () => {
  it("still finds a row outside the active holder (id lookup is not scope-narrowed)", async () => {
    const pfWithHolders = [
      { id: "p1", name: "Self-A", baseCurrency: "IDR", accountHolderId: "h1" },
      { id: "p2", name: "Self-B", baseCurrency: "EUR", accountHolderId: "h1" },
      { id: "p3", name: "Other", baseCurrency: "IDR", accountHolderId: "h2" },
    ];
    h.client.listPortfolios = async () => pfWithHolders;
    const listTransactionsByIds = vi.fn(async (id: string, ids: string[]) =>
      id === "p3" && ids.includes("t3") ? [{ id: "t3", portfolioId: "p3", type: "buy" }] : [],
    );
    h.client.listTransactionsByIds = listTransactionsByIds;
    h.cookies = { pf: "holder:h1" };

    const res = await api.loadTransactionsAcrossPortfolios("t3");
    expect(res.status).toBe("ok");
    // The edit page is addressed by a concrete id, so a holder scope must not 404 it.
    expect(res.transactions).toHaveLength(1);
    expect(res.transactions[0]?.portfolioName).toBe("Other");
    expect(listTransactionsByIds.mock.calls.map((c) => c[0]).sort()).toEqual(["p1", "p2", "p3"]);
  });
});

describe("loadHoldings", () => {
  it("uses the networth aggregate when no portfolio is selected", async () => {
    h.client.listPortfolios = async () => PF;
    const getNetWorth = vi.fn(async () => ({
      holdings: [{ instrumentId: "i1", quantity: "1" }],
      displayCurrency: "IDR",
    }));
    h.client.getNetWorth = getNetWorth;
    h.client.getSummary = vi.fn();

    const res = await api.loadHoldings();
    expect(res).toMatchObject({ status: "ok", displayCurrency: "IDR" });
    expect(res.holdings).toHaveLength(1);
    expect(getNetWorth).toHaveBeenCalled();
    expect(h.client.getSummary).not.toHaveBeenCalled();
  });

  it("uses the per-portfolio summary when one is selected", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p2" };
    const getSummary = vi.fn(async (id: string) => ({
      holdings: [{ instrumentId: "x", quantity: "2" }],
      displayCurrency: "EUR",
      _id: id,
    }));
    h.client.getSummary = getSummary;
    h.client.getNetWorth = vi.fn();

    const res = await api.loadHoldings();
    expect(res).toMatchObject({ status: "ok", displayCurrency: "EUR" });
    expect(getSummary).toHaveBeenCalledWith("p2", "purchase_price");
    expect(h.client.getNetWorth).not.toHaveBeenCalled();
  });

  it("forwards the first x-forwarded-for hop of the incoming request to the API client", async () => {
    h.requestHeaders = { "x-forwarded-for": "203.0.113.7, 10.0.0.1" };
    h.client.listPortfolios = async () => [];
    await api.loadHoldings();
    expect(h.clientConfig?.headers).toEqual({ "x-forwarded-for": "203.0.113.7" });
  });

  it("sends no forwarding header when the request has none", async () => {
    h.client.listPortfolios = async () => [];
    await api.loadHoldings();
    expect(h.clientConfig?.headers).toBeUndefined();
  });

  it("is empty with no portfolios and unavailable on error / signed out", async () => {
    h.client.listPortfolios = async () => [];
    expect(await api.loadHoldings()).toMatchObject({ status: "empty" });

    h.client.listPortfolios = async () => {
      throw new Error("boom");
    };
    expect(await api.loadHoldings()).toMatchObject({ status: "unavailable" });

    h.accessToken = null;
    expect(await api.loadHoldings()).toMatchObject({ status: "unauthorized" });
  });

  it("classifies 429 (with retryAfter) and 401 apart from a generic outage", async () => {
    h.client.listPortfolios = async () => {
      throw Object.assign(new Error("rl"), { status: 429, retryAfter: 16 });
    };
    expect(await api.loadHoldings()).toMatchObject({ status: "rate_limited", retryAfter: 16 });

    h.client.listPortfolios = async () => {
      throw Object.assign(new Error("rl"), { status: 429, retryAfter: null });
    };
    expect(await api.loadHoldings()).toMatchObject({ status: "rate_limited", retryAfter: null });

    h.client.listPortfolios = async () => {
      throw Object.assign(new Error("expired"), { status: 401 });
    };
    expect(await api.loadHoldings()).toMatchObject({ status: "unauthorized" });

    h.client.listPortfolios = async () => {
      throw Object.assign(new Error("down"), { status: 503 });
    };
    expect(await api.loadHoldings()).toMatchObject({ status: "unavailable" });
  });

  it("uses portfolioOverride instead of the cookie when the override is valid", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p1" }; // cookie says p1
    const getSummary = vi.fn(async () => ({
      holdings: [],
      displayCurrency: "EUR",
      cash: {},
      cashTracked: false,
    }));
    h.client.getSummary = getSummary;
    h.client.getNetWorth = vi.fn();

    const res = await api.loadHoldings(undefined, "p2"); // override says p2
    expect(res).toMatchObject({ status: "ok", displayCurrency: "EUR" });
    expect(getSummary).toHaveBeenCalledWith("p2", "purchase_price");
    expect(h.client.getNetWorth).not.toHaveBeenCalled();
  });

  it("passes cashDisplay and fxMissingCurrencies through, defaulting them when absent", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p1" };
    h.client.getSummary = vi.fn(async () => ({
      holdings: [],
      displayCurrency: "IDR",
      cash: { EUR: "10" },
      cashDisplay: { EUR: "170000" },
      cashTracked: true,
      fxMissingCurrencies: ["USD"],
    }));
    const withFields = await api.loadHoldings();
    expect(withFields.cashDisplay).toEqual({ EUR: "170000" });
    expect(withFields.fxMissingCurrencies).toEqual(["USD"]);

    // An API that predates the fields (validation is off in production) must not leave
    // them undefined behind a non-optional type — the page indexes cashDisplay directly.
    h.client.getSummary = vi.fn(async () => ({
      holdings: [],
      displayCurrency: "IDR",
      cash: { EUR: "10" },
      cashTracked: true,
    }));
    const legacy = await api.loadHoldings(undefined, "p2");
    expect(legacy.cashDisplay).toEqual({});
    expect(legacy.fxMissingCurrencies).toEqual([]);
  });

  it("falls back to the cookie when portfolioOverride is stale/unknown", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p1" };
    const getSummary = vi.fn(async () => ({
      holdings: [],
      displayCurrency: "IDR",
      cash: {},
      cashTracked: false,
    }));
    h.client.getSummary = getSummary;

    await api.loadHoldings(undefined, "ghost"); // stale override
    expect(getSummary).toHaveBeenCalledWith("p1", "purchase_price"); // falls back to cookie
  });
});

describe("loadAnomalies", () => {
  it("returns null when no portfolio is selected (aggregate scope)", async () => {
    h.cookies = {};
    expect(await api.loadAnomalies()).toBeNull();
  });

  it("fetches anomalies for the selected portfolio", async () => {
    h.cookies = { pf: "p1" };
    h.client.getAnomalies = async () => ({
      anomalies: [{ id: "a1", severity: "warning", message: "test" }],
    });
    const res = await api.loadAnomalies();
    expect(Array.isArray(res)).toBe(true);
    expect(res).toHaveLength(1);
  });

  it("uses portfolioOverride instead of the cookie for anomalies", async () => {
    h.cookies = { pf: "p1" }; // cookie says p1
    const getAnomalies = vi.fn(async () => ({ anomalies: [] }));
    h.client.getAnomalies = getAnomalies;

    await api.loadAnomalies("p2"); // override says p2
    expect(getAnomalies).toHaveBeenCalledWith("p2");
  });

  it("returns null on error", async () => {
    h.cookies = { pf: "p1" };
    h.client.getAnomalies = async () => {
      throw new Error("x");
    };
    expect(await api.loadAnomalies()).toBeNull();
  });
});

describe("loadNetworthAnomalies", () => {
  it("fetches merged anomalies across all portfolios", async () => {
    const getNetworthAnomalies = vi.fn(async () => ({
      anomalies: [{ id: "a1", severity: "warning", message: "test" }],
    }));
    h.client.getNetworthAnomalies = getNetworthAnomalies;

    const res = await api.loadNetworthAnomalies();
    expect(getNetworthAnomalies).toHaveBeenCalledWith();
    expect(Array.isArray(res)).toBe(true);
    expect(res).toHaveLength(1);
  });

  it("returns null on error", async () => {
    h.client.getNetworthAnomalies = async () => {
      throw new Error("x");
    };
    expect(await api.loadNetworthAnomalies()).toBeNull();
  });

  it("returns null when not signed in", async () => {
    h.accessToken = null;
    expect(await api.loadNetworthAnomalies()).toBeNull();
  });
});

describe("loadTransactionsAcrossPortfolios", () => {
  it("looks the id up in every portfolio by id (never the full list) and tags the portfolio name", async () => {
    h.client.listPortfolios = async () => PF;
    const listTransactionsByIds = vi.fn(async (id: string, ids: string[]) =>
      id === "p2" && ids.includes("t2") ? [{ id: "t2", portfolioId: "p2", type: "sell" }] : [],
    );
    h.client.listTransactionsByIds = listTransactionsByIds;
    const listTransactions = vi.fn();
    h.client.listTransactions = listTransactions;

    const res = await api.loadTransactionsAcrossPortfolios("t2");
    expect(res.status).toBe("ok");
    expect(res.transactions).toHaveLength(1);
    expect(res.transactions[0]?.portfolioName).toBe("DKB");
    expect(listTransactionsByIds).toHaveBeenCalledWith("p1", ["t2"], "IDR");
    expect(listTransactionsByIds).toHaveBeenCalledWith("p2", ["t2"], "IDR");
    expect(listTransactions).not.toHaveBeenCalled();
  });

  it("is empty with no portfolios and unavailable on error", async () => {
    h.client.listPortfolios = async () => [];
    expect(await api.loadTransactionsAcrossPortfolios("t1")).toMatchObject({
      status: "empty",
    });

    h.client.listPortfolios = async () => {
      throw new Error("x");
    };
    expect(await api.loadTransactionsAcrossPortfolios("t1")).toMatchObject({
      status: "unavailable",
    });
  });
});

describe("loadPortfolio", () => {
  it("honors the selected portfolio, else falls back to the first", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p2" };
    const selected = await api.loadPortfolio(async (_c, p) => p.id);
    expect(selected).toMatchObject({ status: "ok", data: "p2" });

    h.cookies = { pf: "ghost" }; // unknown → first
    const fallback = await api.loadPortfolio(async (_c, p) => p.id);
    expect(fallback).toMatchObject({ status: "ok", data: "p1" });
  });

  it("is empty with no portfolios and unauthorized when signed out", async () => {
    h.client.listPortfolios = async () => [];
    expect(await api.loadPortfolio(async () => 1)).toMatchObject({
      status: "empty",
    });
    h.accessToken = null;
    expect(await api.loadPortfolio(async () => 1)).toMatchObject({
      status: "unauthorized",
    });
  });
});

describe("aggregate + misc loaders", () => {
  it("loadNetWorth folds ok / empty / unavailable", async () => {
    h.client.listPortfolios = async () => PF;
    h.client.getNetWorth = async () => ({ portfolioCount: 2, netWorth: "100" });
    expect(await api.loadNetWorth()).toMatchObject({ status: "ok" });

    h.client.listPortfolios = async () => [];
    expect(await api.loadNetWorth()).toMatchObject({ status: "empty" });

    h.client.listPortfolios = async () => {
      throw new Error("x");
    };
    expect(await api.loadNetWorth()).toMatchObject({ status: "unavailable" });
  });

  it("loadNetWorth uses the aggregate when no portfolio is selected", async () => {
    h.client.listPortfolios = async () => PF;
    const getNetWorth = vi.fn(async () => ({ portfolioCount: 2, netWorth: "200", xirr: 0.05 }));
    h.client.getNetWorth = getNetWorth;
    h.client.getSummary = vi.fn();
    h.client.getPerformance = vi.fn();

    const res = await api.loadNetWorth();
    expect(res.status).toBe("ok");
    expect(getNetWorth).toHaveBeenCalled();
    expect(h.client.getSummary).not.toHaveBeenCalled();
    expect(h.client.getPerformance).not.toHaveBeenCalled();
  });

  it("loadNetWorth uses getSummary+getPerformance when a portfolio is selected", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p2" };
    const getSummary = vi.fn(async () => ({
      holdings: [],
      displayCurrency: "EUR",
      netWorth: "500",
      totalCost: "400",
      totalMarketValue: "500",
      totalUnrealizedPnL: "100",
      totalRealizedPnL: "0",
      totalIncome: "10",
      totalDayChange: "5",
      cash: {},
      exposureByCurrency: {},
    }));
    const getPerformance = vi.fn(async () => ({ xirr: 0.12, netWorth: "500", asOf: "2026-01-01" }));
    h.client.getSummary = getSummary;
    h.client.getPerformance = getPerformance;
    h.client.getNetWorth = vi.fn();

    const res = await api.loadNetWorth();
    expect(res.status).toBe("ok");
    if (res.status === "ok") {
      expect(res.data.xirr).toBe(0.12);
      expect(res.data.portfolioCount).toBe(1);
      expect(res.data.asOf).toBe("2026-01-01");
    }
    expect(getSummary).toHaveBeenCalledWith("p2", "purchase_price");
    expect(getPerformance).toHaveBeenCalledWith("p2");
    expect(h.client.getNetWorth).not.toHaveBeenCalled();
  });

  it("loadNetWorthHistory uses the aggregate when no portfolio is selected", async () => {
    h.client.listPortfolios = async () => PF;
    const getNetWorthHistory = vi.fn(async (range: string) => [
      { date: "2026-01-01", netWorth: range },
    ]);
    h.client.getNetWorthHistory = getNetWorthHistory;
    h.client.getPortfolioHistory = vi.fn();

    expect(await api.loadNetWorthHistory("3m")).toEqual([{ date: "2026-01-01", netWorth: "3m" }]);
    expect(getNetWorthHistory).toHaveBeenCalledWith("3m", undefined);
    expect(h.client.getPortfolioHistory).not.toHaveBeenCalled();
  });

  it("loadNetWorthHistory uses getPortfolioHistory when a portfolio is selected", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p2" };
    const getPortfolioHistory = vi.fn(async (id: string, range: string) => [
      { date: "2026-01-01", netWorth: `${id}/${range}` },
    ]);
    h.client.getPortfolioHistory = getPortfolioHistory;
    h.client.getNetWorthHistory = vi.fn();

    expect(await api.loadNetWorthHistory("1m")).toEqual([
      { date: "2026-01-01", netWorth: "p2/1m" },
    ]);
    expect(getPortfolioHistory).toHaveBeenCalledWith("p2", "1m");
    expect(h.client.getNetWorthHistory).not.toHaveBeenCalled();
  });

  it("loadNetWorthHistory returns [] on failure", async () => {
    h.client.listPortfolios = async () => {
      throw new Error("x");
    };
    expect(await api.loadNetWorthHistory()).toEqual([]);
  });

  it("loadPortfolios values each portfolio's net worth", async () => {
    h.client.listPortfolios = async () => PF;
    h.client.listPortfolioValues = async () => [
      { id: "p1", netWorth: "10" },
      { id: "p2", netWorth: "20" },
    ];
    const res = await api.loadPortfolios();
    expect(res.status).toBe("ok");
    expect(res.portfolios.map((p) => p.netWorth)).toEqual(["10", "20"]);

    h.client.listPortfolios = async () => {
      throw new Error("x");
    };
    expect(await api.loadPortfolios()).toMatchObject({ status: "unavailable" });
  });

  it("loadIncomeStats uses the aggregate, or the per-portfolio twin when selected", async () => {
    h.client.listPortfolios = async () => PF;
    const getIncome = vi.fn(async () => ({ displayCurrency: "IDR", ttm: "12" }));
    const getPortfolioIncome = vi.fn(async (id: string) => ({
      displayCurrency: "EUR",
      ttm: "3",
      _id: id,
    }));
    h.client.getIncome = getIncome;
    h.client.getPortfolioIncome = getPortfolioIncome;

    // No selection → aggregate (no holderId).
    let res = await api.loadIncomeStats();
    expect(res).toMatchObject({ status: "ok" });
    expect(getIncome).toHaveBeenCalledWith(undefined);
    expect(getPortfolioIncome).not.toHaveBeenCalled();

    // Holder scope cookie → passes holderId to getIncome.
    // resolveHolderScope validates: need ≥2 portfolios owned by the holder.
    h.client.listPortfolios = async () => [
      { id: "p1", name: "A", baseCurrency: "IDR", accountHolderId: "holder-abc" },
      { id: "p2", name: "B", baseCurrency: "EUR", accountHolderId: "holder-abc" },
    ];
    h.cookies = { pf: "holder:holder-abc" };
    getIncome.mockClear();
    res = await api.loadIncomeStats();
    expect(res).toMatchObject({ status: "ok" });
    expect(getIncome).toHaveBeenCalledWith("holder-abc");
    expect(getPortfolioIncome).not.toHaveBeenCalled();
    // Restore PF for the next assertion.
    h.client.listPortfolios = async () => PF;

    // A selected portfolio cookie → portfolio path wins.
    h.cookies = { pf: "p2" };
    getIncome.mockClear();
    res = await api.loadIncomeStats();
    expect(res).toMatchObject({ status: "ok" });
    expect(getPortfolioIncome).toHaveBeenCalledWith("p2");
    expect(getIncome).not.toHaveBeenCalled();

    h.cookies = {};
    h.client.listPortfolios = async () => [];
    expect(await api.loadIncomeStats()).toMatchObject({ status: "empty" });
    h.client.listPortfolios = async () => {
      throw new Error("x");
    };
    expect(await api.loadIncomeStats()).toMatchObject({ status: "unavailable" });
  });

  it("loadGoldReport uses the aggregate, or the per-portfolio twin when selected", async () => {
    h.client.listPortfolios = async () => PF;
    const getGold = vi.fn(async () => ({ displayCurrency: "IDR", holdings: [], plans: [] }));
    const getPortfolioGold = vi.fn(async (id: string) => ({
      displayCurrency: "EUR",
      holdings: [],
      plans: [],
      _id: id,
    }));
    h.client.getGold = getGold;
    h.client.getPortfolioGold = getPortfolioGold;

    // No selection → aggregate (no holderId).
    let res = await api.loadGoldReport();
    expect(res).toMatchObject({ status: "ok" });
    expect(getGold).toHaveBeenCalledWith(undefined);
    expect(getPortfolioGold).not.toHaveBeenCalled();

    // Holder scope cookie → passes holderId to getGold.
    // resolveHolderScope validates: need ≥2 portfolios owned by the holder.
    h.client.listPortfolios = async () => [
      { id: "p1", name: "A", baseCurrency: "IDR", accountHolderId: "holder-abc" },
      { id: "p2", name: "B", baseCurrency: "EUR", accountHolderId: "holder-abc" },
    ];
    h.cookies = { pf: "holder:holder-abc" };
    getGold.mockClear();
    res = await api.loadGoldReport();
    expect(res).toMatchObject({ status: "ok" });
    expect(getGold).toHaveBeenCalledWith("holder-abc");
    expect(getPortfolioGold).not.toHaveBeenCalled();
    // Restore PF for the next assertion.
    h.client.listPortfolios = async () => PF;

    // A selected portfolio cookie → portfolio path wins.
    h.cookies = { pf: "p2" };
    getGold.mockClear();
    res = await api.loadGoldReport();
    expect(res).toMatchObject({ status: "ok" });
    expect(getPortfolioGold).toHaveBeenCalledWith("p2");
    expect(getGold).not.toHaveBeenCalled();

    h.cookies = {};
    h.client.listPortfolios = async () => [];
    expect(await api.loadGoldReport()).toMatchObject({ status: "empty" });
    h.client.listPortfolios = async () => {
      throw new Error("x");
    };
    expect(await api.loadGoldReport()).toMatchObject({ status: "unavailable" });
  });

  it("loadContributions reads holder scope from the cookie; portfolio cookie wins", async () => {
    h.client.listPortfolios = async () => PF;
    const getContributions = vi.fn(async () => ({ displayCurrency: "IDR", netContributed: "500" }));
    const getPortfolioContributions = vi.fn(async (id: string) => ({
      displayCurrency: "EUR",
      netContributed: "100",
      _id: id,
    }));
    h.client.getContributions = getContributions;
    h.client.getPortfolioContributions = getPortfolioContributions;

    // No selection → aggregate with undefined holderId.
    let res = await api.loadContributions();
    expect(res).toMatchObject({ status: "ok" });
    expect(getContributions).toHaveBeenCalledWith(undefined);

    // Holder scope cookie → aggregate with holderId.
    // resolveHolderScope validates: need ≥2 portfolios owned by the holder.
    h.client.listPortfolios = async () => [
      { id: "p1", name: "A", baseCurrency: "IDR", accountHolderId: "holder-xyz" },
      { id: "p2", name: "B", baseCurrency: "EUR", accountHolderId: "holder-xyz" },
    ];
    h.cookies = { pf: "holder:holder-xyz" };
    getContributions.mockClear();
    res = await api.loadContributions();
    expect(res).toMatchObject({ status: "ok" });
    expect(getContributions).toHaveBeenCalledWith("holder-xyz");
    // Restore PF for the next assertion.
    h.client.listPortfolios = async () => PF;

    // Portfolio selected cookie → per-portfolio path, no holderId.
    h.cookies = { pf: "p1" };
    getContributions.mockClear();
    res = await api.loadContributions();
    expect(res).toMatchObject({ status: "ok" });
    expect(getPortfolioContributions).toHaveBeenCalledWith("p1");
    expect(getContributions).not.toHaveBeenCalled();

    h.cookies = {};
  });

  it("loadDocuments keeps a holder scope to that holder's portfolios", async () => {
    const docs = [doc("d1", "p1"), doc("d2", "p2"), doc("d3", "p3"), doc("d4", null)];
    const listDocuments = vi.fn(async (_category?: string, portfolioId?: string) =>
      portfolioId ? docs.filter((d) => d.portfolioId === portfolioId) : docs,
    );
    h.client.listDocuments = listDocuments;
    h.client.listPortfolios = async () => [
      { id: "p1", name: "A", baseCurrency: "EUR", accountHolderId: "h1" },
      { id: "p2", name: "B", baseCurrency: "EUR", accountHolderId: "h1" },
      { id: "p3", name: "C", baseCurrency: "EUR", accountHolderId: "h2" },
    ];

    // All portfolios: the whole inbox, including a row with no portfolio.
    h.cookies = {};
    expect((await api.loadDocuments("tax_report")).map((d) => d.id)).toEqual([
      "d1",
      "d2",
      "d3",
      "d4",
    ]);
    expect(listDocuments).toHaveBeenCalledWith("tax_report");

    // Holder scope: only that holder's portfolios. The other holder's document,
    // and a document attached to no portfolio, stay out.
    h.cookies = { pf: "holder:h1" };
    listDocuments.mockClear();
    expect((await api.loadDocuments("tax_report")).map((d) => d.id)).toEqual(["d1", "d2"]);
    expect(listDocuments).toHaveBeenCalledWith("tax_report");

    // A holder who owns one portfolio doesn't qualify — same as the other loaders,
    // the page falls back to the all-portfolios list.
    h.cookies = { pf: "holder:h2" };
    expect((await api.loadDocuments("tax_report")).map((d) => d.id)).toEqual([
      "d1",
      "d2",
      "d3",
      "d4",
    ]);

    // Portfolio scope: the API filters, the loader doesn't second-guess it.
    h.cookies = { pf: "p3" };
    listDocuments.mockClear();
    expect((await api.loadDocuments("tax_report")).map((d) => d.id)).toEqual(["d3"]);
    expect(listDocuments).toHaveBeenCalledWith("tax_report", "p3");

    h.cookies = {};
    h.client.listDocuments = async () => {
      throw new Error("down");
    };
    expect(await api.loadDocuments()).toEqual([]);
  });

  it("resolveInboxScope offers only the portfolios the list will show", async () => {
    h.client.listPortfolios = async () => [
      { id: "p1", name: "A", baseCurrency: "EUR", accountHolderId: "h1" },
      { id: "p2", name: "B", baseCurrency: "EUR", accountHolderId: "h1" },
      { id: "p3", name: "C", baseCurrency: "EUR", accountHolderId: "h2" },
    ];

    h.cookies = {};
    expect(await api.resolveInboxScope()).toMatchObject({ portfolioIds: null });

    // Holder scope: the picker must not default to another holder's portfolio.
    h.cookies = { pf: "holder:h1" };
    const holder = await api.resolveInboxScope();
    expect(holder.portfolios.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(holder.portfolioIds).toEqual(["p1", "p2"]);

    h.cookies = { pf: "p3" };
    const one = await api.resolveInboxScope();
    expect(one.portfolios.map((p) => p.id)).toEqual(["p3"]);
    expect(one.portfolioIds).toEqual(["p3"]);

    // A single-portfolio holder doesn't qualify — the aggregate, same as the loader.
    h.cookies = { pf: "holder:h2" };
    expect(await api.resolveInboxScope()).toMatchObject({ portfolioIds: null });
    h.cookies = {};
  });

  it("resolveInboxScope fails closed when the portfolio list throws", async () => {
    h.client.listPortfolios = async () => {
      throw new Error("down");
    };
    expect(await api.resolveInboxScope()).toEqual({ portfolios: [], portfolioIds: [] });
  });

  it("loadInstrumentResult only reports not_found for a real 404, never a transient error", async () => {
    h.client.getInstrumentHistory = async () => [];
    h.client.listCorporateActions = async () => [];
    h.client.getInstrument = async () => ({ id: "i1" });
    expect(await api.loadInstrumentResult("i1")).toMatchObject({ status: "ok" });

    h.client.getInstrument = async () => {
      throw Object.assign(new Error("nf"), { status: 404 });
    };
    expect(await api.loadInstrumentResult("i1")).toEqual({ status: "not_found" });

    h.client.getInstrument = async () => {
      throw Object.assign(new Error("rl"), { status: 429, retryAfter: 5 });
    };
    expect(await api.loadInstrumentResult("i1")).toEqual({ status: "rate_limited", retryAfter: 5 });

    h.client.getInstrument = async () => {
      throw new Error("network");
    };
    expect(await api.loadInstrumentResult("i1")).toEqual({ status: "unavailable" });
  });

  it("loadMe returns the user or null", async () => {
    h.client.me = async () => ({ id: "u1", authSub: "sub" });
    expect(await api.loadMe()).toMatchObject({ id: "u1" });
    h.accessToken = null;
    expect(await api.loadMe()).toBeNull();
  });
});
