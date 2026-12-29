import { describe, it, expect, vi, afterEach } from "vitest";
import { toDateKey } from "@portfolio/core";
import { MarketDataError, YahooFinanceProvider, type InstrumentRef } from "../src/index.js";
import { LOOKUP_FAILURE_RETRY_MS } from "../src/lookup-failures.js";
import { bbca, mockFetch } from "./helpers.js";

describe("YahooFinanceProvider", () => {
  /** Build a chart response. `currency` defaults to `"IDR"` to match the IDX fixture. */
  const chartBody = (price: number, currency = "IDR") => ({
    chart: {
      result: [
        {
          meta: {
            regularMarketPrice: price,
            currency,
            regularMarketTime: 1738972800,
            previousClose: 9000,
          },
          timestamp: [1738972800, 1739059200],
          indicators: { quote: [{ close: [price, null] }] },
        },
      ],
    },
  });

  it("quotes an IDX equity via the .JK chart endpoint", async () => {
    let calledUrl = "";
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        calledUrl = url;
        return { body: chartBody(9500) };
      }),
    });
    const quote = await provider.getQuote(bbca);
    expect(calledUrl).toContain("/v8/finance/chart/BBCA.JK");
    expect(quote).toMatchObject({
      price: "9500",
      currency: "IDR",
      previousClose: "9000",
    });
    expect(quote?.asOf).toBe(new Date(1738972800 * 1000).toISOString());
  });

  it("search falls back to shortname for longName when longname is absent", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({
        body: {
          quotes: [
            {
              symbol: "BBCA.JK",
              shortname: "Bank Central Asia",
              quoteType: "EQUITY",
              exchange: "JKT",
            },
          ],
        },
      })),
    });
    const [res] = await provider.search("bbca");
    expect(res.longName).toBe("Bank Central Asia");
  });

  it("supports equities/ETFs and gold spot, but not buyback gold", () => {
    const provider = new YahooFinanceProvider();
    expect(provider.supports("equity", "IDX")).toBe(true);
    expect(provider.supports("etf", "IDX")).toBe(true);
    expect(provider.supports("gold", "XAU")).toBe(true);
    // Spot only — the Antam/Galeri24 buyback markets belong to their own providers.
    expect(provider.supports("gold", "ANTAM")).toBe(false);
    expect(provider.supports("gold", "GALERI24")).toBe(false);
    expect(provider.supports("gold", "UBS")).toBe(false);
  });

  it("quotes a Xetra ETF via the .DE suffix, without double-suffixing", async () => {
    let calledUrl = "";
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        calledUrl = url;
        return { body: chartBody(50, "EUR") };
      }),
    });
    const xetra: InstrumentRef = {
      symbol: "AEMD",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
    };
    expect((await provider.getQuote(xetra))?.price).toBe("50");
    expect(calledUrl).toContain("/v8/finance/chart/AEMD.DE");

    // already-qualified symbol passes through unchanged (no .DE.DE)
    await provider.getQuote({ ...xetra, symbol: "AEMD.DE" });
    expect(calledUrl).toContain("/v8/finance/chart/AEMD.DE");
    expect(calledUrl).not.toContain("AEMD.DE.DE");
  });

  it("adopts meta.currency when the listing trades in a different currency than declared", async () => {
    // MWOF is declared EUR (Xetra execution currency) but Yahoo quotes it in USD —
    // the quote should reflect the real USD denomination so downstream FX can convert.
    const mwof: InstrumentRef = {
      symbol: "MWOF",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
    };
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({ body: chartBody(17.973, "USD") })),
    });
    const quote = await provider.getQuote(mwof);
    expect(quote?.currency).toBe("USD");
    expect(quote?.price).toBe("17.973");
    expect(quote?.previousClose).toBe("9000"); // previousClose also left in USD (÷1)
  });

  it("normalises GBp pence: divides price and previousClose by 100 and reports GBP", async () => {
    const gbEtf: InstrumentRef = {
      symbol: "VWRL",
      market: "XETRA",
      assetClass: "etf",
      currency: "GBP",
    };
    const gbpBody = chartBody(13549, "GBp"); // 13549p = £135.49; previousClose = 9000p = £90.00
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({ body: gbpBody })),
    });
    const quote = await provider.getQuote(gbEtf);
    expect(quote?.currency).toBe("GBP");
    expect(quote?.price).toBe("135.49");
    expect(quote?.previousClose).toBe("90");
  });

  it("leaves gold and crypto currency determined by the symbol pair, not meta.currency", async () => {
    const xau: InstrumentRef = {
      symbol: "XAU",
      market: "XAU",
      assetClass: "gold",
      currency: "EUR",
    };
    // meta.currency would say "EUR" from the XAUEUR=X pair; toGram conversion runs first
    const goldBody = {
      chart: {
        result: [
          {
            meta: {
              regularMarketPrice: 2800 * 31.1034768,
              currency: "EUR",
              regularMarketTime: 1738972800,
            },
            timestamp: [],
            indicators: { quote: [{ close: [] }] },
          },
        ],
      },
    };
    const provider = new YahooFinanceProvider({ fetch: mockFetch(() => ({ body: goldBody })) });
    const quote = await provider.getQuote(xau);
    expect(quote?.currency).toBe("EUR"); // ref.currency, not meta.currency (consistent)
    expect(Number(quote?.price)).toBeCloseTo(2800, 2); // per-gram
  });

  it("returns history candles with currency from meta, skipping null closes", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({ body: chartBody(9500) })),
    });
    const candles = await provider.getHistory(bbca, "1mo");
    expect(candles).toHaveLength(1); // second close is null → skipped
    expect(candles[0]).toMatchObject({ close: "9500", currency: "IDR" });
  });

  it("stamps candle currency from meta.currency (USD for USD-priced Xetra ETF)", async () => {
    const mwof: InstrumentRef = {
      symbol: "MWOF",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
    };
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({ body: chartBody(17.5, "USD") })),
    });
    const candles = await provider.getHistory(mwof, "1mo");
    expect(candles[0]).toMatchObject({ close: "17.5", currency: "USD" });
  });

  it("divides GBp candle closes by 100 and stamps GBP", async () => {
    const gbEtf: InstrumentRef = {
      symbol: "VWRL",
      market: "XETRA",
      assetClass: "etf",
      currency: "GBP",
    };
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({ body: chartBody(13549, "GBp") })),
    });
    const candles = await provider.getHistory(gbEtf, "1mo");
    expect(candles[0]).toMatchObject({ close: "135.49", currency: "GBP" });
  });

  it("omits currency from gold/crypto candles (encoded in the symbol pair)", async () => {
    const xau: InstrumentRef = {
      symbol: "XAU",
      market: "XAU",
      assetClass: "gold",
      currency: "EUR",
    };
    const goldHistBody = {
      chart: {
        result: [
          {
            meta: { regularMarketPrice: 0, currency: "EUR", regularMarketTime: 1738972800 },
            timestamp: [1738972800],
            indicators: { quote: [{ close: [2800 * 31.1034768] }] },
          },
        ],
      },
    };
    const provider = new YahooFinanceProvider({ fetch: mockFetch(() => ({ body: goldHistBody })) });
    const candles = await provider.getHistory(xau, "1mo");
    expect(candles[0].currency).toBeUndefined();
  });

  it("throws MarketDataError on a non-200 non-404 response", async () => {
    // Post-#749: providers throw on HTTP errors (except 404) so the backfill layer
    // can distinguish transient failures from legitimate "no data" results.
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    await expect(provider.getQuote(bbca)).rejects.toThrow(MarketDataError);
    await expect(provider.getHistory(bbca, "1mo")).rejects.toThrow(MarketDataError);
  });

  it("returns null / empty on a 404 (instrument not found)", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({ ok: false, status: 404, body: {} })),
    });
    expect(await provider.getQuote(bbca)).toBeNull();
    expect(await provider.getHistory(bbca, "1mo")).toEqual([]);
  });

  it("sends a browser User-Agent on chart and search requests", async () => {
    const seenHeaders: Array<Record<string, string>> = [];
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((_url, init) => {
        if (init?.headers) {
          seenHeaders.push(init.headers as Record<string, string>);
        }
        return { body: chartBody(9500) };
      }),
    });
    await provider.getQuote(bbca);
    expect(seenHeaders.length).toBeGreaterThan(0);
    expect(seenHeaders[0]["User-Agent"]).toMatch(/Mozilla/);
  });
});

describe("YahooFinanceProvider ISIN fallback", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const chartBody = (price: number | null) => ({
    chart: {
      result: [
        {
          meta:
            price === null
              ? {}
              : { regularMarketPrice: price, currency: "EUR", regularMarketTime: 1738972800 },
        },
      ],
    },
  });
  // A stale/unresolvable stored ticker → the direct `.DE` lookup misses, forcing the
  // ISIN search to find the real Yahoo symbol.
  const isinRef: InstrumentRef = {
    symbol: "OLDTICKER",
    market: "XETRA",
    assetClass: "etf",
    currency: "EUR",
    isin: "IE00B4L5Y983",
  };
  // Two cross-listings of the same ISIN: a GBP London line and the EUR Xetra (GER) line.
  const searchBody = {
    quotes: [
      { symbol: "AEMD.L", exchange: "LSE" }, // unknown venue → not market/currency match
      { symbol: "AEMD.DE", exchange: "GER" }, // GER → XETRA / EUR
    ],
  };

  it("resolves the ISIN to the market-matching listing when the direct symbol misses", async () => {
    const urls: string[] = [];
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        urls.push(url);
        if (url.includes("/v1/finance/search")) return { body: searchBody };
        // The first (direct) chart call has no price; the resolved one does.
        return { body: url.includes("AEMD.DE") ? chartBody(50) : chartBody(null) };
      }),
    });
    const quote = await provider.getQuote(isinRef);
    expect(quote).toMatchObject({ price: "50", currency: "EUR" });
    expect(urls.some((u) => u.includes("/v1/finance/search?q=IE00B4L5Y983"))).toBe(true);
    expect(urls.at(-1)).toContain("/v8/finance/chart/AEMD.DE");
  });

  it("memoises the ISIN resolution across calls", async () => {
    let searchCalls = 0;
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        if (url.includes("/v1/finance/search")) {
          searchCalls++;
          return { body: searchBody };
        }
        return { body: url.includes("AEMD.DE") ? chartBody(50) : chartBody(null) };
      }),
    });
    await provider.getQuote(isinRef);
    await provider.getQuote(isinRef);
    expect(searchCalls).toBe(1);
  });

  it("retries a failed ISIN search once the retry window has passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let searchCalls = 0;
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        if (url.includes("/v1/finance/search")) {
          searchCalls++;
          return searchCalls === 1 ? { ok: false, body: {} } : { body: searchBody };
        }
        return { body: url.includes("AEMD.DE") ? chartBody(50) : chartBody(null) };
      }),
    });
    expect(await provider.getQuote(isinRef)).toBeNull();
    expect(await provider.getQuote(isinRef)).toBeNull();
    expect(searchCalls).toBe(1); // within the window
    vi.advanceTimersByTime(LOOKUP_FAILURE_RETRY_MS);
    expect((await provider.getQuote(isinRef))?.price).toBe("50");
    expect(searchCalls).toBe(2);
  });

  it("does not search when no ISIN is known", async () => {
    let searched = false;
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        if (url.includes("/v1/finance/search")) searched = true;
        return { body: chartBody(null) };
      }),
    });
    const { isin: _omit, ...noIsin } = isinRef;
    expect(await provider.getQuote(noIsin)).toBeNull();
    expect(searched).toBe(false);
  });

  // A EUR holding whose only same-currency line is a Börse Stuttgart (STU) cross-listing,
  // alongside a USD London (LSE) line. Resolution must pick the EUR line by currency, not
  // the wrong-currency London one.
  it("prefers the currency-matching EU listing over a USD London cross-listing", async () => {
    const searchEuVsLondon = {
      quotes: [
        { symbol: "VWRA.L", exchange: "LSE" }, // USD London line (unmapped) — must be skipped
        { symbol: "IE00BK5BQT80.SG", exchange: "STU" }, // STU → EUR — the match
      ],
    };
    const urls: string[] = [];
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        urls.push(url);
        if (url.includes("/v1/finance/search")) return { body: searchEuVsLondon };
        return { body: url.includes("IE00BK5BQT80.SG") ? chartBody(110) : chartBody(null) };
      }),
    });
    const quote = await provider.getQuote(isinRef);
    expect(quote).toMatchObject({ price: "110", currency: "EUR" });
    expect(urls.at(-1)).toContain("/v8/finance/chart/IE00BK5BQT80.SG");
  });

  // When the only cross-listing is one we can't tie to the holding's market or currency
  // (e.g. a lone USD London line for a EUR holding), resolution returns no symbol rather
  // than pricing it and stamping the wrong currency — so getQuote yields null.
  it("returns null instead of pricing a wrong-currency-only cross-listing", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        if (url.includes("/v1/finance/search")) {
          return { body: { quotes: [{ symbol: "VWRA.L", exchange: "LSE" }] } };
        }
        return { body: chartBody(null) }; // direct symbol misses
      }),
    });
    expect(await provider.getQuote(isinRef)).toBeNull();
  });

  it("resolves an ISIN-as-symbol without suffixing it", async () => {
    const urls: string[] = [];
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        urls.push(url);
        if (url.includes("/v1/finance/search")) return { body: searchBody };
        return { body: url.includes("AEMD.DE") ? chartBody(50) : chartBody(null) };
      }),
    });
    const quote = await provider.getQuote({ ...isinRef, symbol: "IE00B4L5Y983" });
    expect(quote?.price).toBe("50");
    // the direct attempt is the bare ISIN, never IE00....DE
    expect(urls.some((u) => u.includes("/v8/finance/chart/IE00B4L5Y983?"))).toBe(true);
    expect(urls.some((u) => u.includes("IE00B4L5Y983.DE"))).toBe(false);
  });
});

describe("YahooFinanceProvider.search", () => {
  it("strips the .JK suffix for IDX and drops unknown venues", async () => {
    let seenUrl = "";
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        seenUrl = url;
        return {
          body: {
            quotes: [
              {
                symbol: "BBCA.JK",
                longname: "Bank Central Asia Tbk",
                quoteType: "EQUITY",
                exchange: "JKT",
              },
              { symbol: "MYSTERY", quoteType: "EQUITY", exchange: "ZZZ" }, // unknown → skip
            ],
          },
        };
      }),
    });
    const out = await provider.search("bca");
    expect(seenUrl).toContain("/v1/finance/search?q=bca");
    expect(out).toEqual([
      {
        symbol: "BBCA",
        name: "Bank Central Asia Tbk",
        longName: "Bank Central Asia Tbk",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        source: "yahoo",
      },
    ]);
  });

  it("returns [] on a non-ok response", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    expect(await provider.search("x")).toEqual([]);
  });
});

describe("YahooFinanceProvider.resolveName", () => {
  it("returns longname from autocomplete, even for a LSE-only listing (no exchange gate)", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({
        body: {
          quotes: [
            {
              symbol: "IWDA.L",
              longname: "iShares Core MSCI World UCITS ETF USD (Acc)",
              shortname: "iShares Core MSCI World",
              exchange: "LSE",
            },
          ],
        },
      })),
    });
    const name = await provider.resolveName("IE00B4L5Y983");
    expect(name).toBe("iShares Core MSCI World UCITS ETF USD (Acc)");
  });

  it("falls back to shortname when longname is absent", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({
        body: {
          quotes: [{ symbol: "BBCA.JK", shortname: "Bank Central Asia Tbk", exchange: "JKT" }],
        },
      })),
    });
    const name = await provider.resolveName("ID1000109507");
    expect(name).toBe("Bank Central Asia Tbk");
  });

  it("returns null when the API returns non-ok", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    expect(await provider.resolveName("IE00B4L5Y983")).toBeNull();
  });

  it("returns null when quotes array is empty", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({ body: { quotes: [] } })),
    });
    expect(await provider.resolveName("UNKNOWN")).toBeNull();
  });

  it("returns null when quotes have no symbol", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({
        body: { quotes: [{ longname: "Orphan Result" }] },
      })),
    });
    expect(await provider.resolveName("IE00B4L5Y983")).toBeNull();
  });

  it("prefers EQUITY/ETF/MUTUALFUND quoteType over OPTION/FUTURE/CURRENCY", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({
        body: {
          quotes: [
            {
              symbol: "ES=F",
              longname: "S&P 500 Futures",
              quoteType: "FUTURE",
            },
            {
              symbol: "IWDA.L",
              longname: "iShares Core MSCI World UCITS ETF USD (Acc)",
              quoteType: "ETF",
            },
          ],
        },
      })),
    });
    const name = await provider.resolveName("IE00B4L5Y983");
    expect(name).toBe("iShares Core MSCI World UCITS ETF USD (Acc)");
  });

  it("falls back to first-with-symbol when no preferred quoteType exists", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({
        body: {
          quotes: [
            { symbol: "ES=F", longname: "S&P 500 Futures", quoteType: "FUTURE" },
            { symbol: "CL=F", longname: "Crude Oil Futures", quoteType: "FUTURE" },
          ],
        },
      })),
    });
    const name = await provider.resolveName("IE00B4L5Y983");
    expect(name).toBe("S&P 500 Futures"); // first with symbol wins
  });

  it("prefers EQUITY over OPTION even when OPTION is listed first", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({
        body: {
          quotes: [
            { symbol: "AAPL250717C00250000", longname: "AAPL Call", quoteType: "OPTION" },
            { symbol: "AAPL", longname: "Apple Inc.", quoteType: "EQUITY" },
          ],
        },
      })),
    });
    const name = await provider.resolveName("US0378331005");
    expect(name).toBe("Apple Inc.");
  });
});

describe("YahooFinanceProvider crypto", () => {
  it("supports crypto and quotes via the <TICKER>-<CURRENCY> pair", async () => {
    let calledUrl = "";
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        calledUrl = url;
        return {
          body: {
            chart: {
              result: [
                {
                  meta: {
                    regularMarketPrice: 65000,
                    currency: "USD",
                    regularMarketTime: 1738972800,
                    previousClose: 64000,
                  },
                },
              ],
            },
          },
        };
      }),
    });
    expect(provider.supports("crypto", "CRYPTO")).toBe(true);
    const btc: InstrumentRef = {
      symbol: "BTC",
      market: "CRYPTO",
      assetClass: "crypto",
      currency: "USD",
    };
    const quote = await provider.getQuote(btc);
    expect(calledUrl).toContain("/v8/finance/chart/BTC-USD");
    expect(quote).toMatchObject({ price: "65000", currency: "USD", previousClose: "64000" });
  });
});

describe("YahooFinanceProvider gold spot", () => {
  const TROY_OUNCE_GRAMS = 31.1034768;
  const xauIdr: InstrumentRef = {
    symbol: "XAU",
    market: "XAU",
    assetClass: "gold",
    currency: "IDR",
  };

  it("quotes the XAU<CCY>=X pair, converting per-ounce to per-gram", async () => {
    let calledUrl = "";
    // Per-troy-ounce price/baseline in IDR; the provider returns per-gram.
    const perOunce = 40_000_000;
    const prevOunce = 39_000_000;
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        calledUrl = url;
        return {
          body: {
            chart: {
              result: [
                {
                  meta: {
                    regularMarketPrice: perOunce,
                    currency: "IDR",
                    regularMarketTime: 1738972800,
                    previousClose: prevOunce,
                  },
                },
              ],
            },
          },
        };
      }),
    });
    const quote = await provider.getQuote(xauIdr);
    expect(calledUrl).toContain(`/v8/finance/chart/${encodeURIComponent("XAUIDR=X")}`);
    expect(quote?.currency).toBe("IDR");
    expect(quote?.price).toBe(String(perOunce / TROY_OUNCE_GRAMS));
    expect(quote?.previousClose).toBe(String(prevOunce / TROY_OUNCE_GRAMS));
  });

  it("maps a USD gold ref to the XAUUSD=X pair", async () => {
    let calledUrl = "";
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        calledUrl = url;
        return { body: { chart: { result: [{ meta: { regularMarketPrice: 2600 } }] } } };
      }),
    });
    await provider.getQuote({ ...xauIdr, currency: "USD" });
    expect(calledUrl).toContain(`/v8/finance/chart/${encodeURIComponent("XAUUSD=X")}`);
  });

  it("converts history closes to per-gram", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({
        body: {
          chart: {
            result: [
              {
                timestamp: [1738972800, 1739059200],
                indicators: { quote: [{ close: [40_000_000, 41_000_000] }] },
              },
            ],
          },
        },
      })),
    });
    const candles = await provider.getHistory(xauIdr, "1mo");
    expect(candles).toEqual([
      {
        date: toDateKey(new Date(1738972800 * 1000)),
        close: String(40_000_000 / TROY_OUNCE_GRAMS),
      },
      {
        date: toDateKey(new Date(1739059200 * 1000)),
        close: String(41_000_000 / TROY_OUNCE_GRAMS),
      },
    ]);
  });
});

describe("YahooFinanceProvider.getDividends", () => {
  const divBody = {
    chart: {
      result: [
        {
          events: {
            dividends: {
              "1752624000": { amount: 1.25, date: 1752624000 }, // 2025-07-16
              "1734739200": { amount: 0.9, date: 1734739200 }, // 2024-12-21
            },
          },
        },
      ],
    },
  };

  it("fetches dividends from the chart events endpoint", async () => {
    let seenUrl = "";
    const provider = new YahooFinanceProvider({
      fetch: mockFetch((url) => {
        seenUrl = url;
        return { body: divBody };
      }),
    });
    const events = await provider.getDividends(bbca);
    expect(seenUrl).toContain("/v8/finance/chart/BBCA.JK");
    expect(seenUrl).toContain("events=dividends");
    expect(events).toHaveLength(2);
    // Should be sorted ascending by exDate
    expect(events[0].amountPerShare).toBe("0.9");
    expect(events[1].amountPerShare).toBe("1.25");
    expect(events[1].currency).toBe("IDR");
  });

  it("respects fromDate and excludes earlier events", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({ body: divBody })),
    });
    // fromDate after the Dec 2024 event but before the Jul 2025 one
    const from = toDateKey(new Date(1752624000 * 1000 - 1000));
    const events = await provider.getDividends(bbca, from);
    expect(events).toHaveLength(1);
    expect(events[0].amountPerShare).toBe("1.25");
  });

  it("returns [] for gold/crypto (no dividend concept) and on non-ok", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    expect(await provider.getDividends({ ...bbca, assetClass: "gold" })).toEqual([]);
    expect(await provider.getDividends(bbca)).toEqual([]);
  });

  it("returns [] when no dividend events in chart response", async () => {
    const provider = new YahooFinanceProvider({
      fetch: mockFetch(() => ({
        body: { chart: { result: [{ meta: { regularMarketPrice: 9500 } }] } },
      })),
    });
    expect(await provider.getDividends(bbca)).toEqual([]);
  });
});
