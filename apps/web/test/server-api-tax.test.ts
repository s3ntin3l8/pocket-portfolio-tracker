import { describe, it, expect, vi } from "vitest";
import { h, PF } from "./server-api-helpers";
import * as api from "../src/lib/server-api";
import type { TaxSummaryHolder } from "@portfolio/api-client";

// loadHarvestPrefill's tests were retired along with the function itself: the
// harvest-suggestion prefill is now built client-side by `loadHarvestPrefill` in
// `add-transaction-menu.tsx` (see add-transaction-menu.test.tsx), since the
// `/transactions/new` full page it served is now a redirect into the Add sheet.

describe("loadNetworthTax — Indonesian regime (blocker fix)", () => {
  // ID final tax has no allowance/FSA concept, so loadNetworthTax must never call the
  // FSA-gated getPortfolioTax/getNetworthTax endpoints (which 422/skip without one) —
  // it builds a normalized holder stub directly from the portfolio list instead.

  it("single-portfolio scope: returns a stub without calling getPortfolioTax", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p1" };
    const getPortfolioTax = vi.fn();
    h.client.getPortfolioTax = getPortfolioTax;

    const holders = await api.loadNetworthTax(2026, "ID");
    expect(getPortfolioTax).not.toHaveBeenCalled();
    expect(holders).toHaveLength(1);
    expect(holders[0].holder.id).toBe("p1");
    expect(holders[0].year).toBe(2026);
  });

  it("aggregate scope (no holder-scope cookie): returns exactly one stub without calling getNetworthTax", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = {}; // no single portfolio selected, no holder scope
    const getNetworthTax = vi.fn();
    h.client.getNetworthTax = getNetworthTax;

    const holders = await api.loadNetworthTax(2026, "ID");
    expect(getNetworthTax).not.toHaveBeenCalled();
    expect(holders).toHaveLength(1);
  });

  it("returns an empty array when the user has zero portfolios (not the German empty-state trigger)", async () => {
    h.client.listPortfolios = async () => [];
    expect(await api.loadNetworthTax(2026, "ID")).toEqual([]);
  });

  it("does not affect the German (default) regime's existing FSA-gated behavior", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p1" };
    h.client.getPortfolioTax = async () => {
      const err = new Error("no fsa") as Error & { status: number };
      err.status = 422;
      throw err;
    };
    // Default regime (omitted) behaves exactly as before this change: 422 → [].
    expect(await api.loadNetworthTax(2026)).toEqual([]);
  });
});

describe("loadTaxYearDetail", () => {
  const baseUsage = {
    year: 2026,
    allowanceAnnual: "1000",
    realizedGainsAdjusted: "0",
    incomeYtd: "0",
    usedYtd: "0",
    taxableExcess: "0",
    remaining: "1000",
    taxRate: "0.25",
    taxSavingAvailable: "250",
    currency: "IDR",
    forecastIncomeRestOfYear: "0",
    projectedUsedFullYear: "0",
    projectedRemaining: "1000",
    projectedTaxSavingAvailable: "250",
  };

  /** A `/tax/detail` answer with no rows, plus the overrides. */
  const detailRows = (o: Record<string, unknown> = {}) => ({
    holderId: null,
    currency: "IDR",
    disposals: [],
    totalProceeds: "0.00",
    totalGain: "0.00",
    dividendRows: [],
    dividendTotalsByCurrency: [],
    fxMissingCurrencies: [],
    ...o,
  });

  it("returns an empty map without calling the API when there are no holders", async () => {
    const { details: map } = await api.loadTaxYearDetail([], 2026);
    expect(map.size).toBe(0);
  });

  it("carries the source payloads' fxMissingCurrencies onto the detail (Tax page FX banner)", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p1" };
    h.client.getPortfolioTaxDetail = vi.fn(async () =>
      detailRows({ fxMissingCurrencies: ["USD"] }),
    );
    const holders = [
      {
        holder: { id: "p1" },
        year: 2026,
        currency: "IDR",
        allowanceUsage: baseUsage,
        harvestSuggestions: [],
        distribution: {},
      },
    ] as unknown as TaxSummaryHolder[];
    const detail = (await api.loadTaxYearDetail(holders, 2026)).details.get("p1");
    expect(detail?.fxMissingCurrencies).toEqual(["USD"]);
  });

  it("single-portfolio scope: passes that portfolio's detail through", async () => {
    h.client.listPortfolios = async () => PF; // p1 (IDR), p2 (EUR)
    h.cookies = { pf: "p1" };
    const rows = detailRows({
      totalProceeds: "1240.00",
      totalGain: "240.00",
      disposals: [{ symbol: "NVDA", when: "2026-03-12" }],
      dividendRows: [{ symbol: "SAP", currency: "EUR", gross: "168.00" }],
      dividendTotalsByCurrency: [{ currency: "EUR", gross: "168.00" }],
    });
    const getPortfolioTaxDetail = vi.fn(async () => rows);
    h.client.getPortfolioTaxDetail = getPortfolioTaxDetail;
    const getNetworthTaxDetail = vi.fn();
    h.client.getNetworthTaxDetail = getNetworthTaxDetail;

    const holders = [{ holder: { id: "p1" }, year: 2026 }] as unknown as TaxSummaryHolder[];
    const detail = (await api.loadTaxYearDetail(holders, 2026)).details.get("p1");

    expect(getPortfolioTaxDetail).toHaveBeenCalledWith("p1", 2026);
    expect(getNetworthTaxDetail).not.toHaveBeenCalled();
    const { holderId: _holderId, ...expected } = rows;
    expect(detail).toEqual({ ...expected, indonesianFinalTax: undefined });
  });

  it("holder scope: fetches one detail per holder", async () => {
    h.client.listPortfolios = async () => [
      { id: "p1", name: "A", baseCurrency: "IDR", accountHolderId: "h1" },
      { id: "p2", name: "B", baseCurrency: "EUR", accountHolderId: "h2" },
    ];
    h.cookies = {}; // aggregate — no single portfolio selected

    const getNetworthTaxDetail = vi.fn(async () => [detailRows()]);
    h.client.getNetworthTaxDetail = getNetworthTaxDetail;

    const holders = [
      {
        holder: { id: "h1" },
        year: 2026,
        allowanceUsage: baseUsage,
        harvestSuggestions: [],
        distribution: {},
      },
      {
        holder: { id: "h2" },
        year: 2026,
        allowanceUsage: baseUsage,
        harvestSuggestions: [],
        distribution: {},
      },
    ] as unknown as TaxSummaryHolder[];

    const { details: map } = await api.loadTaxYearDetail(holders, 2026);
    expect(map.size).toBe(2);
    expect(getNetworthTaxDetail).toHaveBeenCalledWith(2026, "h1");
    expect(getNetworthTaxDetail).toHaveBeenCalledWith(2026, "h2");
  });

  it("isolates a per-holder failure — one holder's fetch throwing doesn't drop the others", async () => {
    h.client.listPortfolios = async () => [
      { id: "p1", name: "A", baseCurrency: "IDR", accountHolderId: "h1" },
      { id: "p2", name: "B", baseCurrency: "EUR", accountHolderId: "h2" },
    ];
    h.cookies = {};
    h.client.getNetworthTaxDetail = async (_year: number, holderId: string) => {
      if (holderId === "h1") throw new Error("boom");
      return [detailRows()];
    };

    const holders = [
      {
        holder: { id: "h1" },
        year: 2026,
        allowanceUsage: baseUsage,
        harvestSuggestions: [],
        distribution: {},
      },
      {
        holder: { id: "h2" },
        year: 2026,
        allowanceUsage: baseUsage,
        harvestSuggestions: [],
        distribution: {},
      },
    ] as unknown as TaxSummaryHolder[];

    const { details: map } = await api.loadTaxYearDetail(holders, 2026);
    expect(map.has("h1")).toBe(false);
    expect(map.has("h2")).toBe(true);
  });

  const twoHolders = ["h1", "h2"].map((id) => ({
    holder: { id },
    year: 2026,
    allowanceUsage: baseUsage,
    harvestSuggestions: [],
    distribution: {},
  })) as unknown as TaxSummaryHolder[];

  it("reports a holder whose detail is rate limited, and keeps the other's detail", async () => {
    h.client.listPortfolios = async () => [
      { id: "p1", name: "A", baseCurrency: "EUR", accountHolderId: "h1" },
      { id: "p2", name: "B", baseCurrency: "EUR", accountHolderId: "h2" },
    ];
    h.cookies = {};
    h.client.getNetworthTaxDetail = async (_year: number, holderId: string) => {
      if (holderId === "h1") throw Object.assign(new Error("slow down"), { status: 429 });
      return [detailRows()];
    };

    const { details, failed } = await api.loadTaxYearDetail(twoHolders, 2026);
    expect([...details.keys()]).toEqual(["h2"]);
    expect([...failed.keys()]).toEqual(["h1"]);
    expect(failed.get("h1")?.status).toBe("rate_limited");
  });

  it("marks every holder as failed when the portfolio list cannot be loaded", async () => {
    h.client.listPortfolios = async () => {
      throw Object.assign(new Error("down"), { status: 503 });
    };
    const { details, failed } = await api.loadTaxYearDetail(twoHolders, 2026);
    expect(details.size).toBe(0);
    expect([...failed]).toEqual([
      ["h1", { status: "unavailable" }],
      ["h2", { status: "unavailable" }],
    ]);
  });

  it("returns an empty map when not signed in", async () => {
    h.accessToken = null;
    const holders = [
      {
        holder: { id: "h1" },
        year: 2026,
        allowanceUsage: baseUsage,
        harvestSuggestions: [],
        distribution: {},
      },
    ] as unknown as TaxSummaryHolder[];
    const { details, failed } = await api.loadTaxYearDetail(holders, 2026);
    expect(details.size).toBe(0);
    expect(failed.size).toBe(0);
  });

  it("ID aggregate scope: merges every holder's final-tax payload, foreign income kept apart", async () => {
    h.client.listPortfolios = async () => [
      { id: "p1", name: "A", baseCurrency: "IDR", accountHolderId: "h1" },
      { id: "p2", name: "B", baseCurrency: "IDR", accountHolderId: "h2" },
    ];
    h.cookies = {};
    h.client.getPreferences = async () => ({ taxRegime: "ID" });
    const getNetworthTaxDetail = vi.fn(async () => [detailRows()]);
    h.client.getNetworthTaxDetail = getNetworthTaxDetail;
    const row = (o: Record<string, unknown>) => ({
      symbol: "X",
      currency: "IDR",
      rate: "0.10",
      net: null,
      withheldAtSource: false,
      taxBasis: "estimated",
      foreignTaxWithheld: null,
      ...o,
    });
    // Each holder's payload as the API computes it (core `indonesianFinalTax`).
    const payload = (income: Record<string, unknown>[], salesTax: string) => ({
      disposals: [],
      totalProceeds: "0",
      totalSalesTax: salesTax,
      income,
      byYear: [],
    });
    h.client.getNetworthTax = async () => [
      {
        holder: { id: "h1" },
        currency: "IDR",
        indonesianFinalTax: payload(
          [
            row({ symbol: "BBCA", category: "domestic_dividend", gross: "1000", tax: "100" }),
            row({
              symbol: "AAPL",
              category: "foreign",
              rate: null,
              gross: "500",
              tax: null,
              foreignTaxWithheld: "75",
            }),
          ],
          "10",
        ),
      },
      {
        holder: { id: "h2" },
        currency: "IDR",
        indonesianFinalTax: payload(
          [
            row({
              symbol: "interest",
              category: "deposit_interest",
              rate: "0.20",
              gross: "200",
              tax: "40",
              withheldAtSource: true,
            }),
          ],
          "0",
        ),
      },
    ];

    const holders = [
      { holder: { id: "__id_all_portfolios__" }, year: 2026, harvestSuggestions: [] },
    ] as unknown as TaxSummaryHolder[];
    const detail = (await api.loadTaxYearDetail(holders, 2026)).details.get(
      "__id_all_portfolios__",
    )!;
    const id = detail.indonesianFinalTax!;
    expect(id.income.map((r) => r.symbol)).toEqual(["BBCA", "AAPL", "interest"]);
    expect(id.totalIncomeGross).toBe("1200.00");
    expect(id.totalIncomeTax).toBe("140.00");
    expect(id.foreignIncomeGross).toBe("500.00");
    expect(id.foreignTaxWithheld).toBe("75.00");
    expect(id.estimatedTax).toBe("150.00");
    expect(id.taxWithheldAtSource).toBe("50.00");
    expect(id.taxToSelfPay).toBe("100.00");
    // The sentinel is never sent to the API as a holder id (it 500'd there and blanked the
    // whole ID detail).
    expect(getNetworthTaxDetail).toHaveBeenCalledWith(2026, undefined);
  });

  it("ID_ALL_PORTFOLIOS aggregate sentinel resolves to every portfolio in scope (not grouped by account holder)", async () => {
    // Two portfolios, neither linked to any account holder — the German aggregate path
    // would show nothing for holders like this (it only groups by accountHolderId).
    h.client.listPortfolios = async () => [
      { id: "p1", name: "A", baseCurrency: "IDR" },
      { id: "p2", name: "B", baseCurrency: "IDR" },
    ];
    h.cookies = {}; // aggregate, no holder-scope cookie
    h.client.listAccountHolders = async () => [];

    const idHolders = await api.loadNetworthTax(2026, "ID");
    expect(idHolders).toHaveLength(1);

    const getNetworthTaxDetail = vi.fn(async () => [detailRows()]);
    h.client.getNetworthTaxDetail = getNetworthTaxDetail;

    const { details } = await api.loadTaxYearDetail(idHolders, 2026);
    // One request with no holder id: the API covers every depot.
    expect(getNetworthTaxDetail).toHaveBeenCalledWith(2026, undefined);
    expect(details.size).toBe(1);
  });
});

describe("loadTaxYearSummaries / loadTaxYearLedgers (Tax report)", () => {
  const holders = [
    { holder: { id: "h1" }, year: 2026, currency: "EUR" },
    { holder: { id: "h2" }, year: 2026, currency: "EUR" },
  ] as unknown as TaxSummaryHolder[];

  it("keys the year summary by holder, keeps only the page's holders and the German entries", async () => {
    h.client.listPortfolios = async () => PF;
    h.client.getNetworthTaxSummary = vi.fn(async () => [
      { regime: "DE", holder: { id: "h1" }, summary: { year: 2026 } },
      { regime: "ID", holder: { id: "h2" }, summary: null },
      { regime: "DE", holder: { id: "other" }, summary: { year: 2026 } },
    ]);
    const map = await api.loadTaxYearSummaries(holders, 2026);
    expect([...map.keys()]).toEqual(["h1"]);
    expect(h.client.getNetworthTaxSummary).toHaveBeenCalledWith(2026, undefined);
  });

  it("loads no year summary for a single depot: tax is a person's figure", async () => {
    h.client.listPortfolios = async () => PF;
    h.cookies = { pf: "p1" };
    h.client.getNetworthTaxSummary = vi.fn();
    expect((await api.loadTaxYearSummaries(holders, 2026)).size).toBe(0);
    expect(h.client.getNetworthTaxSummary).not.toHaveBeenCalled();
  });

  it("leaves the summary out on a failed load instead of failing the page", async () => {
    h.client.listPortfolios = async () => PF;
    h.client.getNetworthTaxSummary = vi.fn(async () => {
      throw new Error("down");
    });
    expect((await api.loadTaxYearSummaries(holders, 2026)).size).toBe(0);
  });

  it("reads each holder's year ledger, or the depot's in a single-depot scope", async () => {
    h.client.listPortfolios = async () => PF;
    h.client.getNetworthYears = vi.fn(async (holderId?: string) => ({ currency: "EUR", holderId }));
    h.client.getPortfolioYears = vi.fn(async () => ({ currency: "IDR" }));
    const all = await api.loadTaxYearLedgers(holders);
    expect(h.client.getNetworthYears).toHaveBeenCalledWith("h1");
    expect(h.client.getNetworthYears).toHaveBeenCalledWith("h2");
    expect(all.get("h2")).toEqual({ currency: "EUR", holderId: "h2" });

    h.cookies = { pf: "p1" };
    const depot = await api.loadTaxYearLedgers([holders[0]!]);
    expect(h.client.getPortfolioYears).toHaveBeenCalledWith("p1");
    expect(depot.get("h1")).toEqual({ currency: "IDR" });
  });

  it("drops a holder whose ledger fails, keeping the others", async () => {
    h.client.listPortfolios = async () => PF;
    h.client.getNetworthYears = vi.fn(async (holderId?: string) => {
      if (holderId === "h1") throw new Error("down");
      return { currency: "EUR" };
    });
    const map = await api.loadTaxYearLedgers(holders);
    expect([...map.keys()]).toEqual(["h2"]);
  });
});
