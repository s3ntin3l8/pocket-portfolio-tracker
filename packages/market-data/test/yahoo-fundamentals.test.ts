import { describe, it, expect } from "vitest";
import { YahooFinanceProvider, type InstrumentRef } from "../src/index.js";

// ─── YahooFinanceProvider getProfile ─────────────────────────────────────────

/**
 * Helper: build a mock fetch for YahooFinanceProvider.getProfile tests.
 *
 * The flow is: fc.yahoo.com (cookie) → getcrumb → quoteSummary.
 * Unlike the generic mockFetch helper, this returns proper Response-shaped
 * objects with `headers.get()` (needed by getYahooCrumb) and `text()` (needed
 * by the crumb endpoint — it returns plain text, not JSON).
 */
function yahooProfileFetch(
  quoteSummaryBody: unknown,
  opts: { crumbStatus?: number; summaryOk?: boolean } = {},
) {
  return (async (url: string, _init?: RequestInit) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === "fc.yahoo.com") {
      return {
        ok: true,
        status: 200,
        headers: {
          get: (k: string) =>
            k.toLowerCase() === "set-cookie" ? "A3=d_abc123; Path=/; Domain=.yahoo.com" : null,
        },
        json: async () => ({}),
        text: async () => "",
      } as unknown as Response;
    }
    if (pathname.includes("getcrumb")) {
      const ok = opts.crumbStatus === undefined || opts.crumbStatus === 200;
      return {
        ok,
        status: ok ? 200 : (opts.crumbStatus ?? 500),
        headers: { get: () => null },
        json: async () => ({}),
        text: async () => (ok ? "test-crumb-abc123" : ""),
      } as unknown as Response;
    }
    // quoteSummary
    const ok = opts.summaryOk !== false;
    return {
      ok,
      status: ok ? 200 : 403,
      headers: { get: () => null },
      json: async () => quoteSummaryBody,
      text: async () => "",
    } as unknown as Response;
  }) as unknown as typeof fetch;
}

describe("YahooFinanceProvider getProfile", () => {
  it("returns sector/industry/country for a US equity", async () => {
    const msft: InstrumentRef = {
      symbol: "MSFT",
      market: "US",
      assetClass: "equity",
      currency: "USD",
    };
    const body = {
      quoteSummary: {
        result: [
          {
            assetProfile: {
              sector: "Technology",
              industry: "Software—Infrastructure",
              country: "United States",
            },
          },
        ],
      },
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    const profile = await p.getProfile(msft);
    expect(profile).not.toBeNull();
    expect(profile?.sector).toBe("Technology");
    expect(profile?.industry).toBe("Software—Infrastructure");
    expect(profile?.country).toBe("United States");
    expect(profile?.sectorWeights).toBeUndefined();
  });

  it("returns null when all equity fields are N/A", async () => {
    const ref: InstrumentRef = {
      symbol: "MSFT",
      market: "US",
      assetClass: "equity",
      currency: "USD",
    };
    const body = {
      quoteSummary: {
        result: [{ assetProfile: { sector: "N/A", industry: "N/A", country: "N/A" } }],
      },
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    expect(await p.getProfile(ref)).toBeNull();
  });

  it("returns sectorWeights for an ETF (XETRA, .DE suffix)", async () => {
    const aemd: InstrumentRef = {
      symbol: "AEMD",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
    };
    let calledUrl = "";
    const body = {
      quoteSummary: {
        result: [
          {
            topHoldings: {
              sectorWeightings: [
                { technology: { raw: 0.25, fmt: "25.00%" } },
                { financial_services: { raw: 0.18, fmt: "18.00%" } },
                { healthcare: { raw: 0.12, fmt: "12.00%" } },
                { realestate: { raw: 0, fmt: "0.00%" } }, // zero → excluded
              ],
            },
          },
        ],
      },
    };
    const p = new YahooFinanceProvider({
      fetch: (async (url: string, init?: RequestInit) => {
        // Only capture the quoteSummary URL (not fc.yahoo.com or getcrumb).
        if (url.includes("quoteSummary")) calledUrl = url;
        return (await yahooProfileFetch(body)(url, init)) as Response;
      }) as unknown as typeof fetch,
    });
    const profile = await p.getProfile(aemd);
    // symbol should be AEMD.DE
    expect(calledUrl).toContain("AEMD.DE");
    expect(profile).not.toBeNull();
    expect(profile?.sectorWeights).toEqual({
      Technology: 0.25,
      "Financial Services": 0.18,
      Healthcare: 0.12,
      // "Real Estate" excluded because value was 0
    });
    expect(profile?.sector).toBeUndefined();
  });

  it("extracts .raw from Yahoo's {raw, fmt} sector weighting objects", async () => {
    const ref: InstrumentRef = { symbol: "SPY", market: "US", assetClass: "etf", currency: "USD" };
    const body = {
      quoteSummary: {
        result: [
          {
            topHoldings: {
              sectorWeightings: [
                { technology: { raw: 0.39, fmt: "39.05%" } },
                { financial_services: { raw: 0.11, fmt: "11.07%" } },
                { healthcare: { raw: 0.083, fmt: "8.30%" } },
                { realestate: { raw: 0, fmt: "0.00%" } }, // zero → excluded
              ],
            },
          },
        ],
      },
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    const profile = await p.getProfile(ref);
    expect(profile).not.toBeNull();
    expect(profile?.sectorWeights).toEqual({
      Technology: 0.39,
      "Financial Services": 0.11,
      Healthcare: 0.083,
      // "Real Estate" excluded because raw was 0
    });
  });

  it("returns null when ETF topHoldings is missing", async () => {
    const ref: InstrumentRef = { symbol: "SPY", market: "US", assetClass: "etf", currency: "USD" };
    const body = { quoteSummary: { result: [{}] } };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    expect(await p.getProfile(ref)).toBeNull();
  });

  it("returns null when ETF sectorWeightings are all zero/empty", async () => {
    const ref: InstrumentRef = { symbol: "SPY", market: "US", assetClass: "etf", currency: "USD" };
    const body = {
      quoteSummary: {
        result: [{ topHoldings: { sectorWeightings: [{ technology: { raw: 0, fmt: "0.00%" } }] } }],
      },
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    expect(await p.getProfile(ref)).toBeNull();
  });

  it("uses IDX symbol BBCA.JK for Indonesian equity", async () => {
    const bbcaRef: InstrumentRef = {
      symbol: "BBCA",
      market: "IDX",
      assetClass: "equity",
      currency: "IDR",
    };
    let calledUrl = "";
    const body = {
      quoteSummary: {
        result: [
          {
            assetProfile: { sector: "Financial Services", industry: "Banks", country: "Indonesia" },
          },
        ],
      },
    };
    const p = new YahooFinanceProvider({
      fetch: (async (url: string, init?: RequestInit) => {
        // Only capture the quoteSummary URL (not fc.yahoo.com or getcrumb).
        if (url.includes("quoteSummary")) calledUrl = url;
        return (await yahooProfileFetch(body)(url, init)) as Response;
      }) as unknown as typeof fetch,
    });
    await p.getProfile(bbcaRef);
    expect(calledUrl).toContain("BBCA.JK");
  });

  it("returns null when crumb fetch fails", async () => {
    const ref: InstrumentRef = {
      symbol: "MSFT",
      market: "US",
      assetClass: "equity",
      currency: "USD",
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch({}, { crumbStatus: 429 }) });
    expect(await p.getProfile(ref)).toBeNull();
  });

  it("returns null when quoteSummary HTTP error", async () => {
    const ref: InstrumentRef = {
      symbol: "MSFT",
      market: "US",
      assetClass: "equity",
      currency: "USD",
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch({}, { summaryOk: false }) });
    expect(await p.getProfile(ref)).toBeNull();
  });

  it("returns null for non-equity/non-etf asset classes", async () => {
    const gold: InstrumentRef = {
      symbol: "XAU",
      market: "XAU",
      assetClass: "gold",
      currency: "USD",
    };
    const p = new YahooFinanceProvider({
      fetch: yahooProfileFetch({}),
    });
    expect(await p.getProfile(gold)).toBeNull();
  });
});

// ─── YahooFinanceProvider getFundamentals ────────────────────────────────────

/** Wrap a number as Yahoo's `{ raw, fmt }` quoteSummary format. */
function rawNum(n: number) {
  return { raw: n, fmt: String(n) };
}

describe("YahooFinanceProvider getFundamentals", () => {
  const aapl: InstrumentRef = {
    symbol: "AAPL",
    market: "US",
    assetClass: "equity",
    currency: "USD",
  };

  // Trimmed from a live probe (values match a real AAPL quoteSummary response) covering
  // every field getFundamentals reads — equities get the full set.
  // earnings.earningsChart is the source for `epsHistory` (#603) — verified live against
  // query1.finance.yahoo.com on 2026-09-06: `quarterly[]` returns ~4 calendar-quarter
  // entries with `{ date: "1Q2025" (calendar-quarter label), actual: {raw, fmt},
  // estimate: {raw, fmt}, fiscalQuarter, difference, surprisePct, … }`. Yahoo caps the
  // history at the last 4 reported quarters; the parser mirrors that without truncation
  // (no `-8` slice — see `parses earningsChart.quarterly` below).
  const fullEquityBody = {
    quoteSummary: {
      result: [
        {
          price: { currency: "USD", marketCap: rawNum(4810109091840) },
          summaryDetail: {
            trailingPE: rawNum(38.170162),
            forwardPE: rawNum(34.04044),
            dividendYield: rawNum(0.0034),
            dividendRate: rawNum(1.08),
            beta: rawNum(1.097),
            fiftyTwoWeekLow: rawNum(201.5),
            fiftyTwoWeekHigh: rawNum(328.73),
            previousClose: rawNum(314.86),
            dayLow: rawNum(317.32),
            dayHigh: rawNum(328.72),
            volume: rawNum(60780931),
            averageVolume: rawNum(54481611),
          },
          defaultKeyStatistics: { trailingEps: rawNum(8.58) },
          financialData: {
            targetMeanPrice: rawNum(316.75714),
            recommendationKey: "buy",
            numberOfAnalystOpinions: rawNum(42),
          },
          calendarEvents: {
            earnings: { earningsDate: [rawNum(1785441600)] },
            exDividendDate: rawNum(1778457600),
          },
          earnings: {
            financialsChart: {
              yearly: [
                { date: 2022, revenue: rawNum(394328000000), earnings: rawNum(99803000000) },
                { date: 2023, revenue: rawNum(383285000000), earnings: rawNum(96995000000) },
              ],
            },
            earningsChart: {
              quarterly: [
                { date: "1Q2025", actual: rawNum(1.65), estimate: rawNum(1.62) },
                { date: "2Q2025", actual: rawNum(1.57), estimate: rawNum(1.43) },
                { date: "3Q2025", actual: rawNum(1.85), estimate: rawNum(1.77) },
                { date: "4Q2025", actual: rawNum(2.84), estimate: rawNum(2.67) },
              ],
              currentQuarterEstimate: rawNum(1.98),
            },
          },
          recommendationTrend: {
            trend: [{ period: "0m", strongBuy: 6, buy: 22, hold: 17, sell: 1, strongSell: 1 }],
          },
        },
      ],
    },
  };

  it("returns the full fundamentals set for a US equity", async () => {
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(fullEquityBody) });
    const f = await p.getFundamentals(aapl);
    expect(f).toMatchObject({
      currency: "USD",
      marketCap: "4810109091840",
      trailingPE: 38.170162,
      forwardPE: 34.04044,
      trailingEps: "8.58",
      dividendYield: 0.0034,
      dividendRate: "1.08",
      beta: 1.097,
      fiftyTwoWeekLow: "201.5",
      fiftyTwoWeekHigh: "328.73",
      previousClose: "314.86",
      dayLow: "317.32",
      dayHigh: "328.72",
      volume: 60780931,
      averageVolume: 54481611,
      targetMeanPrice: "316.75714",
      recommendationKey: "buy",
      numberOfAnalystOpinions: 42,
      analystTrend: { strongBuy: 6, buy: 22, hold: 17, sell: 1, strongSell: 1 },
      earningsDate: "2026-07-30",
      exDividendDate: "2026-05-11",
      externalUrl: "https://finance.yahoo.com/quote/AAPL",
    });
    expect(f?.financials).toEqual([
      { year: 2022, revenue: "394328000000", earnings: "99803000000" },
      { year: 2023, revenue: "383285000000", earnings: "96995000000" },
    ]);
    expect(f?.epsHistory).toEqual({
      quarters: [
        { period: "1Q2025", actual: 1.65, estimate: 1.62 },
        { period: "2Q2025", actual: 1.57, estimate: 1.43 },
        { period: "3Q2025", actual: 1.85, estimate: 1.77 },
        { period: "4Q2025", actual: 2.84, estimate: 2.67 },
      ],
      currentQuarterEstimate: 1.98,
    });
  });

  // Trimmed from a live probe against a real GBp-quoted equity (SHEL.L). GBp/agorot lines
  // are the only case where price-scale and major-currency fields actually diverge (divisor
  // 100) — verified against Yahoo's own ratio fields: price/eps ≈ trailingPE and
  // dividendRate/price ≈ dividendYield only hold when eps/dividendRate are left undivided.
  it("splits price-scale vs. major-currency fields for a GBp-quoted equity", async () => {
    const shel: InstrumentRef = {
      symbol: "SHEL.L",
      market: "LSE",
      assetClass: "equity",
      currency: "GBP",
    };
    const body = {
      quoteSummary: {
        result: [
          {
            price: {
              currency: "GBp",
              marketCap: rawNum(173470334976),
              regularMarketPrice: rawNum(3136.5),
            },
            summaryDetail: {
              trailingPE: rawNum(12.907407),
              dividendYield: rawNum(0.0371),
              dividendRate: rawNum(1.17),
              fiftyTwoWeekLow: rawNum(2400),
              fiftyTwoWeekHigh: rawNum(3200),
              previousClose: rawNum(3129.5),
            },
            defaultKeyStatistics: { trailingEps: rawNum(2.43) },
            financialData: {
              targetMeanPrice: rawNum(3696.139),
              financialCurrency: "USD",
            },
            earnings: {
              financialsChart: {
                yearly: [
                  { date: 2025, revenue: rawNum(266886000000), earnings: rawNum(18529000000) },
                ],
              },
            },
          },
        ],
      },
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    const f = await p.getFundamentals(shel);
    expect(f).toMatchObject({
      currency: "GBP",
      financialCurrency: "USD",
      // Aggregate / per-share fields: already major-currency (GBP) on Yahoo's side — must
      // NOT be divided by the pence divisor.
      marketCap: "173470334976",
      trailingEps: "2.43",
      dividendRate: "1.17",
      // Price-scale fields: genuinely pence-quoted — divisor still applies.
      fiftyTwoWeekLow: "24",
      fiftyTwoWeekHigh: "32",
      previousClose: "31.295",
      targetMeanPrice: "36.96139",
    });
    // Income-statement figures: major-currency (USD here, not GBP) — not divided.
    expect(f?.financials).toEqual([
      { year: 2025, revenue: "266886000000", earnings: "18529000000" },
    ]);
  });

  it("returns a reduced set for an ETF — no PE/EPS/analyst fields", async () => {
    const etf: InstrumentRef = {
      symbol: "EUNL",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
    };
    const body = {
      quoteSummary: {
        result: [
          {
            price: { currency: "EUR" },
            summaryDetail: {
              previousClose: rawNum(126.06),
              fiftyTwoWeekLow: rawNum(100.485),
              fiftyTwoWeekHigh: rawNum(126.65),
            },
            fundProfile: { feesExpensesInvestment: { annualReportExpenseRatio: rawNum(0.002) } },
          },
        ],
      },
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    const f = await p.getFundamentals(etf);
    expect(f).toMatchObject({
      currency: "EUR",
      previousClose: "126.06",
      fiftyTwoWeekLow: "100.485",
      fiftyTwoWeekHigh: "126.65",
      expenseRatio: 0.002,
      trailingPE: null,
      forwardPE: null,
      trailingEps: null,
      analystTrend: null,
      financials: null,
    });
  });

  it("returns null for non-equity/non-etf asset classes without fetching", async () => {
    const gold: InstrumentRef = {
      symbol: "XAU",
      market: "XAU",
      assetClass: "gold",
      currency: "USD",
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch({}) });
    expect(await p.getFundamentals(gold)).toBeNull();
  });

  it("returns null when the crumb fetch fails", async () => {
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch({}, { crumbStatus: 429 }) });
    expect(await p.getFundamentals(aapl)).toBeNull();
  });

  it("returns null when the quoteSummary HTTP call fails", async () => {
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch({}, { summaryOk: false }) });
    expect(await p.getFundamentals(aapl)).toBeNull();
  });

  it("returns null when every field comes back empty (unresolved symbol)", async () => {
    const body = { quoteSummary: { result: [{}] } };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    expect(await p.getFundamentals(aapl)).toBeNull();
  });

  it("returns null when quoteSummary has no result at all", async () => {
    const body = { quoteSummary: { result: [] } };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    expect(await p.getFundamentals(aapl)).toBeNull();
  });

  it("parses earningsChart.quarterly even when the array exceeds the historical cap", async () => {
    // Yahoo normally caps at 4 quarters; we want defensive parsing in case the depth grows
    // — pass 6 quarters and assert the full array comes through without truncation.
    const body = {
      quoteSummary: {
        result: [
          {
            price: { currency: "USD" },
            earnings: {
              earningsChart: {
                quarterly: [
                  { date: "3Q2024", actual: rawNum(1.4), estimate: rawNum(1.3) },
                  { date: "4Q2024", actual: rawNum(2.1), estimate: rawNum(2.0) },
                  { date: "1Q2025", actual: rawNum(1.65), estimate: rawNum(1.62) },
                  { date: "2Q2025", actual: rawNum(1.57), estimate: rawNum(1.43) },
                  { date: "3Q2025", actual: rawNum(1.85), estimate: rawNum(1.77) },
                  { date: "4Q2025", actual: rawNum(2.84), estimate: rawNum(2.67) },
                ],
                currentQuarterEstimate: rawNum(1.98),
              },
            },
          },
        ],
      },
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    const f = await p.getFundamentals(aapl);
    expect(f?.epsHistory?.quarters).toHaveLength(6);
    expect(f?.epsHistory?.quarters[0]?.period).toBe("3Q2024");
    expect(f?.epsHistory?.quarters[5]?.period).toBe("4Q2025");
    expect(f?.epsHistory?.currentQuarterEstimate).toBe(1.98);
  });

  it("nulls out missing estimates and actuals within earningsChart.quarterly", async () => {
    // Older entries sometimes lack an estimate (no consensus pre-report); the parser must
    // not silently coerce — chart components rely on null to render "this side absent".
    const body = {
      quoteSummary: {
        result: [
          {
            price: { currency: "USD" },
            earnings: {
              earningsChart: {
                quarterly: [
                  { date: "2Q2025", actual: rawNum(1.57), estimate: rawNum(1.43) },
                  { date: "3Q2025", actual: rawNum(1.85) }, // no estimate
                ],
              },
            },
          },
        ],
      },
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    const f = await p.getFundamentals(aapl);
    expect(f?.epsHistory?.quarters).toEqual([
      { period: "2Q2025", actual: 1.57, estimate: 1.43 },
      { period: "3Q2025", actual: 1.85, estimate: null },
    ]);
    // currentQuarterEstimate absent → null, not undefined
    expect(f?.epsHistory?.currentQuarterEstimate).toBeNull();
  });

  it("sets epsHistory to null when earningsChart is omitted entirely", async () => {
    // Some symbols (newly listed, ETFs) lack the earningsChart block entirely — there's
    // nothing to show, so the field is `null` (not an empty object). Keeps the consumer
    // card's "is this renderable?" guard a single `null`-check rather than
    // `(quarters.length === 0 && currentQuarterEstimate == null)`.
    const body = {
      quoteSummary: {
        result: [
          {
            price: { currency: "USD" },
            summaryDetail: { previousClose: rawNum(100) },
          },
        ],
      },
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    const f = await p.getFundamentals(aapl);
    expect(f?.epsHistory).toBeNull();
  });

  it("returns an empty quarters array when earningsChart is present but quarterly is undefined", async () => {
    // Yahoo sometimes returns the earningsChart block with only currentQuarterEstimate
    // and no quarterly[] (e.g. a recently-listed name) — the parser must still surface a
    // well-typed object so the consumer's "render forecast only" path can find the
    // current-quarter estimate.
    const body = {
      quoteSummary: {
        result: [
          {
            price: { currency: "USD" },
            earnings: {
              earningsChart: {
                currentQuarterEstimate: rawNum(1.55),
              },
            },
          },
        ],
      },
    };
    const p = new YahooFinanceProvider({ fetch: yahooProfileFetch(body) });
    const f = await p.getFundamentals(aapl);
    expect(f?.epsHistory).toEqual({ quarters: [], currentQuarterEstimate: 1.55 });
  });
});
