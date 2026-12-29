import { describe, it, expect, vi, afterEach } from "vitest";
import { EodhdProvider, type InstrumentRef } from "../src/index.js";
import { LOOKUP_FAILURE_RETRY_MS } from "../src/lookup-failures.js";
import { mockFetch } from "./helpers.js";

describe("EodhdProvider", () => {
  const xetra: InstrumentRef = {
    symbol: "AEMD",
    market: "XETRA",
    assetClass: "etf",
    currency: "EUR",
    isin: "IE00B4L5Y983",
  };

  it("supports EU/US equities & ETFs, not gold or unknown venues", () => {
    const p = new EodhdProvider({ apiKey: "k" });
    expect(p.supports("etf", "XETRA")).toBe(true);
    expect(p.supports("equity", "US")).toBe(true);
    expect(p.supports("etf", "IDX")).toBe(false); // not in the EODHD exchange map
    expect(p.supports("gold", "XAU")).toBe(false);
  });

  it("quotes a Xetra ETF via <code>.XETRA real-time, resolving currency via /search", async () => {
    const urls: string[] = [];
    let token: string | undefined;
    const p = new EodhdProvider({
      apiKey: "eodhd-key",
      fetch: mockFetch((url) => {
        urls.push(url);
        token = new URL(url).searchParams.get("api_token") ?? undefined;
        if (url.includes("/search/")) {
          return { body: [{ Code: "AEMD", Exchange: "XETRA", Currency: "EUR" }] };
        }
        return { body: { close: 50.5, previousClose: 49, timestamp: 1738972800 } };
      }),
    });
    const quote = await p.getQuote(xetra);
    expect(urls.some((u) => u.includes("/real-time/AEMD.XETRA"))).toBe(true);
    expect(token).toBe("eodhd-key");
    expect(quote).toMatchObject({
      price: "50.5",
      currency: "EUR",
      previousClose: "49",
    });
    expect(quote?.asOf).toBe(new Date(1738972800 * 1000).toISOString());
  });

  it("resolves the native USD currency for a USD-priced Xetra ETF via /search", async () => {
    const mwof: InstrumentRef = {
      symbol: "MWOF",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
    };
    const p = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch((url) => {
        if (url.includes("/search/")) {
          return { body: [{ Code: "MWOF", Exchange: "XETRA", Currency: "USD" }] };
        }
        return { body: { close: 17.973, previousClose: 17.5, timestamp: 1738972800 } };
      }),
    });
    const quote = await p.getQuote(mwof);
    expect(quote?.currency).toBe("USD");
    expect(quote?.price).toBe("17.973");
    expect(quote?.previousClose).toBe("17.5");
  });

  it("memoises ticker currency and does not re-call /search on repeated getQuote", async () => {
    const mwof: InstrumentRef = {
      symbol: "MWOF",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
    };
    let searchCalls = 0;
    const p = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch((url) => {
        if (url.includes("/search/")) {
          searchCalls++;
          return { body: [{ Code: "MWOF", Exchange: "XETRA", Currency: "USD" }] };
        }
        return { body: { close: 17.973 } };
      }),
    });
    await p.getQuote(mwof);
    await p.getQuote(mwof);
    expect(searchCalls).toBe(1); // memoised after first call
  });

  it("resolves an ISIN-as-symbol to a ticker via search, preferring the Xetra listing", async () => {
    const urls: string[] = [];
    const p = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch((url) => {
        urls.push(url);
        if (url.includes("/search/")) {
          return {
            body: [
              { Code: "AEMD", Exchange: "LSE", Currency: "GBP" },
              { Code: "AEMD", Exchange: "XETRA", Currency: "EUR" },
            ],
          };
        }
        return { body: { close: 51 } };
      }),
    });
    const quote = await p.getQuote({ ...xetra, symbol: "IE00B4L5Y983" });
    expect(quote?.price).toBe("51");
    // Currency comes from the ISIN resolution search hit — no extra /search call needed.
    expect(quote?.currency).toBe("EUR");
    expect(urls.some((u) => u.includes("/search/IE00B4L5Y983"))).toBe(true);
    expect(urls.at(-1)).toContain("/real-time/AEMD.XETRA");
    // Only one /search call (ISIN resolution) — currency resolution reused its result.
    expect(urls.filter((u) => u.includes("/search/")).length).toBe(1);
  });

  describe("failed lookups", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    /** A provider whose first `/search` answers 500 and every later one returns `hits`. */
    function flakyProvider(hits: unknown[]) {
      const calls = { search: 0 };
      const provider = new EodhdProvider({
        apiKey: "k",
        fetch: mockFetch((url) => {
          if (url.includes("/search/")) {
            calls.search++;
            return calls.search === 1 ? { ok: false, body: {} } : { body: hits };
          }
          return { body: { close: 51 } };
        }),
      });
      return { provider, calls };
    }

    it("retries a failed ISIN search once the retry window has passed", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const { provider, calls } = flakyProvider([
        { Code: "AEMD", Exchange: "XETRA", Currency: "EUR" },
      ]);
      const ref = { ...xetra, symbol: "IE00B4L5Y983" };
      expect(await provider.getQuote(ref)).toBeNull();
      expect(await provider.getQuote(ref)).toBeNull();
      expect(calls.search).toBe(1); // within the window
      vi.advanceTimersByTime(LOOKUP_FAILURE_RETRY_MS);
      expect((await provider.getQuote(ref))?.price).toBe("51");
      expect(calls.search).toBe(2);
    });

    it("uses the declared currency only until the failed currency lookup is retried", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const { provider, calls } = flakyProvider([
        { Code: "AEMD", Exchange: "XETRA", Currency: "USD" },
      ]);
      expect((await provider.getQuote(xetra))?.currency).toBe("EUR");
      expect((await provider.getQuote(xetra))?.currency).toBe("EUR");
      expect(calls.search).toBe(1); // within the window
      vi.advanceTimersByTime(LOOKUP_FAILURE_RETRY_MS);
      expect((await provider.getQuote(xetra))?.currency).toBe("USD");
      expect(calls.search).toBe(2);
    });

    it("memoises the declared currency after a successful search with no matching hit", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      let searchCalls = 0;
      const provider = new EodhdProvider({
        apiKey: "k",
        fetch: mockFetch((url) => {
          if (url.includes("/search/")) {
            searchCalls++;
            return { body: [] };
          }
          return { body: { close: 51 } };
        }),
      });
      await provider.getQuote(xetra);
      vi.advanceTimersByTime(LOOKUP_FAILURE_RETRY_MS);
      expect((await provider.getQuote(xetra))?.currency).toBe("EUR");
      expect(searchCalls).toBe(1);
    });
  });

  it("memoises ISIN resolution and returns null on a missing/NA close", async () => {
    let searchCalls = 0;
    const p = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch((url) => {
        if (url.includes("/search/")) {
          searchCalls++;
          return { body: [{ Code: "AEMD", Exchange: "XETRA", Currency: "EUR" }] };
        }
        return { body: { close: "NA" } };
      }),
    });
    const ref = { ...xetra, symbol: "IE00B4L5Y983" };
    expect(await p.getQuote(ref)).toBeNull(); // close "NA" → null
    await p.getQuote(ref);
    expect(searchCalls).toBe(1); // resolution memoised

    const down = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    expect(await down.getQuote(xetra)).toBeNull();
  });

  // ── getProfile tests ──────────────────────────────────────────────────────

  it("getProfile: equity returns sector from General.Sector (filter=General)", async () => {
    const msft: InstrumentRef = {
      symbol: "MSFT",
      market: "US",
      assetClass: "equity",
      currency: "USD",
    };
    const p = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch(() => ({
        body: {
          Sector: "Technology",
          Industry: "Software—Infrastructure",
          CountryName: "United States",
        },
      })),
    });
    const profile = await p.getProfile(msft);
    expect(profile).not.toBeNull();
    expect(profile?.sector).toBe("Technology");
    expect(profile?.industry).toBe("Software—Infrastructure");
    expect(profile?.country).toBe("United States");
    // Equities do not return sectorWeights.
    expect(profile?.sectorWeights).toBeUndefined();
  });

  it("getProfile: equity treats 'N/A' as null and returns null if all fields are N/A", async () => {
    const msft: InstrumentRef = {
      symbol: "MSFT",
      market: "US",
      assetClass: "equity",
      currency: "USD",
    };
    const p = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch(() => ({ body: { Sector: "N/A", Industry: "N/A", CountryName: "N/A" } })),
    });
    expect(await p.getProfile(msft)).toBeNull();
  });

  it("getProfile: ETF returns sectorWeights from ETF_Data.Sector_Weights", async () => {
    const etf: InstrumentRef = { symbol: "SPY", market: "US", assetClass: "etf", currency: "USD" };
    const p = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch(() => ({
        body: {
          General: { CountryName: "United States" },
          ETF_Data: {
            Sector_Weights: {
              Technology: { "Equity_%": "29.50", Relative_to_Category: "..." },
              Financials: { "Equity_%": "13.40", Relative_to_Category: "..." },
              Healthcare: { "Equity_%": "0", Relative_to_Category: "..." }, // zero → excluded
              Industrials: { "Equity_%": "N/A", Relative_to_Category: "..." }, // N/A → excluded
            },
          },
        },
      })),
    });
    const profile = await p.getProfile(etf);
    expect(profile).not.toBeNull();
    expect(profile?.sectorWeights).toEqual({
      Technology: 0.295,
      Financials: 0.134,
    });
    // ETF does not return a single sector string.
    expect(profile?.sector).toBeUndefined();
    expect(profile?.country).toBe("United States");
  });

  it("getProfile: ETF with no ETF_Data returns null", async () => {
    const etf: InstrumentRef = {
      symbol: "UNKNOWN_ETF",
      market: "US",
      assetClass: "etf",
      currency: "USD",
    };
    const p = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch(() => ({ body: { General: { CountryName: "N/A" } } })),
    });
    expect(await p.getProfile(etf)).toBeNull();
  });

  it("getProfile: ETF with empty Sector_Weights returns null (no country either)", async () => {
    const etf: InstrumentRef = {
      symbol: "EMPTY_ETF",
      market: "US",
      assetClass: "etf",
      currency: "USD",
    };
    const p = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch(() => ({ body: { ETF_Data: { Sector_Weights: {} } } })),
    });
    expect(await p.getProfile(etf)).toBeNull();
  });

  it("getProfile: returns null on HTTP error", async () => {
    const msft: InstrumentRef = {
      symbol: "MSFT",
      market: "US",
      assetClass: "equity",
      currency: "USD",
    };
    const p = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    expect(await p.getProfile(msft)).toBeNull();
  });
});

describe("EodhdProvider.getDividends", () => {
  it("fetches dividends and maps ex-date + unadjustedValue", async () => {
    let seenUrl = "";
    const provider = new EodhdProvider({
      apiKey: "key",
      fetch: mockFetch((url) => {
        seenUrl = url;
        return {
          body: [
            {
              date: "2026-07-15",
              paymentDate: "2026-07-30",
              unadjustedValue: 1.5,
              value: 1.0,
              currency: "EUR",
            },
            { date: "2025-12-10", unadjustedValue: 1.2, currency: "EUR" },
          ],
        };
      }),
    });
    const xetraRef: InstrumentRef = {
      symbol: "AAPL",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
    };
    const events = await provider.getDividends(xetraRef, "2025-01-01");
    expect(seenUrl).toContain("/div/AAPL.XETRA");
    expect(seenUrl).toContain("from=2025-01-01");
    expect(events).toHaveLength(2);
    // Prefers unadjustedValue over value
    expect(events[0]).toMatchObject({
      exDate: "2026-07-15",
      payDate: "2026-07-30",
      amountPerShare: "1.5",
      currency: "EUR",
    });
    expect(events[1]).toMatchObject({ exDate: "2025-12-10", amountPerShare: "1.2" });
  });

  it("returns [] on non-ok and when response is not an array", async () => {
    const provider = new EodhdProvider({
      apiKey: "key",
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    const xetraRef: InstrumentRef = {
      symbol: "AAPL",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
    };
    expect(await provider.getDividends(xetraRef)).toEqual([]);
  });

  it("falls back to value when unadjustedValue is absent", async () => {
    const provider = new EodhdProvider({
      apiKey: "key",
      fetch: mockFetch(() => ({
        body: [{ date: "2026-07-15", value: 2.0, currency: "EUR" }],
      })),
    });
    const xetraRef: InstrumentRef = {
      symbol: "AAPL",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
    };
    const events = await provider.getDividends(xetraRef);
    expect(events[0].amountPerShare).toBe("2");
  });
});
