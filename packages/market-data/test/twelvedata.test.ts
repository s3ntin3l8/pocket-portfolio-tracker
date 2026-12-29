import { describe, it, expect } from "vitest";
import { MarketDataError, TwelveDataProvider } from "../src/index.js";
import { bbca, mockFetch } from "./helpers.js";

describe("TwelveDataProvider", () => {
  it("supports IDX/US equities & gold spot, but not EU venues", () => {
    const provider = new TwelveDataProvider("key");
    expect(provider.supports("equity", "IDX")).toBe(true);
    expect(provider.supports("etf", "US")).toBe(true);
    expect(provider.supports("gold", "XAU")).toBe(true);
    expect(provider.supports("etf", "XETRA")).toBe(false);
  });

  it("quotes an IDX equity with the exchange param + previous close", async () => {
    let seenUrl = "";
    const provider = new TwelveDataProvider("key", {
      fetch: mockFetch((url) => {
        seenUrl = url;
        return { body: { close: "9500", previous_close: "9000" } };
      }),
    });
    const quote = await provider.getQuote(bbca);
    expect(quote?.price).toBe("9500");
    expect(quote?.previousClose).toBe("9000");
    expect(seenUrl).toContain("/quote?");
    expect(seenUrl).toContain("symbol=BBCA");
    expect(seenUrl).toContain("exchange=IDX");
  });

  const thirtyDaysAgo = Math.floor(Date.now() / 1000) - 30 * 86_400;
  const quoteWith = (times: { last_quote_at?: number; timestamp?: number }) =>
    new TwelveDataProvider("key", {
      fetch: mockFetch(() => ({ body: { close: "9500", ...times } })),
    }).getQuote(bbca);

  it("uses last_quote_at (Unix seconds) as asOf", async () => {
    const quote = await quoteWith({
      last_quote_at: thirtyDaysAgo,
      timestamp: thirtyDaysAgo - 3600,
    });
    expect(quote?.asOf).toBe(new Date(thirtyDaysAgo * 1000).toISOString());
  });

  it("falls back to timestamp when last_quote_at is absent or 0", async () => {
    const expected = new Date(thirtyDaysAgo * 1000).toISOString();
    expect((await quoteWith({ timestamp: thirtyDaysAgo }))?.asOf).toBe(expected);
    expect((await quoteWith({ last_quote_at: 0, timestamp: thirtyDaysAgo }))?.asOf).toBe(expected);
  });

  it("stamps the fetch time when the response has no usable time", async () => {
    for (const times of [{}, { last_quote_at: 0, timestamp: 1e20 }]) {
      const before = Date.now();
      const asOf = Date.parse((await quoteWith(times))!.asOf);
      expect(asOf).toBeGreaterThanOrEqual(before);
      expect(asOf).toBeLessThanOrEqual(Date.now());
    }
  });

  it("converts gold (per-ounce) to a per-gram price, incl. previous close", async () => {
    const provider = new TwelveDataProvider("key", {
      fetch: mockFetch(() => ({
        body: { close: "31103.4768", previous_close: "31103.4768" },
      })),
    });
    const quote = await provider.getQuote({
      symbol: "XAU",
      market: "XAU",
      assetClass: "gold",
      currency: "IDR",
    });
    expect(quote?.price).toBe("1000"); // 31103.4768 / 31.1034768
    expect(quote?.previousClose).toBe("1000");
  });

  it("returns null on a non-ok response", async () => {
    const provider = new TwelveDataProvider("key", {
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    expect(await provider.getQuote(bbca)).toBeNull();
  });

  it("maps history candles (equity passthrough, gold converted)", async () => {
    const eqProvider = new TwelveDataProvider("key", {
      fetch: mockFetch(() => ({
        body: { values: [{ datetime: "2026-02-08", close: "9500" }] },
      })),
    });
    expect(await eqProvider.getHistory(bbca)).toEqual([{ date: "2026-02-08", close: "9500" }]);

    const goldProvider = new TwelveDataProvider("key", {
      fetch: mockFetch(() => ({
        body: { values: [{ datetime: "2026-02-08", close: "31103.4768" }] },
      })),
    });
    const gold = await goldProvider.getHistory({
      symbol: "XAU",
      market: "XAU",
      assetClass: "gold",
      currency: "IDR",
    });
    expect(gold[0].close).toBe("1000");
  });

  it("throws MarketDataError on a non-200 non-404 history response (#749)", async () => {
    const provider = new TwelveDataProvider("key", {
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    await expect(provider.getHistory(bbca)).rejects.toThrow(MarketDataError);
  });
});

describe("TwelveDataProvider.search", () => {
  it("maps symbol_search results, deriving market/asset class and skipping currency-less rows", async () => {
    let seenUrl = "";
    const provider = new TwelveDataProvider("key", {
      fetch: mockFetch((url) => {
        seenUrl = url;
        return {
          body: {
            data: [
              {
                symbol: "BBCA",
                instrument_name: "Bank Central Asia",
                exchange: "IDX",
                mic_code: "XIDX",
                currency: "IDR",
                instrument_type: "Common Stock",
              },
              {
                symbol: "QQQ",
                instrument_name: "Invesco QQQ Trust",
                exchange: "NASDAQ",
                currency: "USD",
                instrument_type: "ETF",
              },
              { symbol: "NOPE", instrument_name: "No currency" }, // skipped
            ],
          },
        };
      }),
    });
    const out = await provider.search("ba");
    expect(seenUrl).toContain("/symbol_search?symbol=ba");
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      symbol: "BBCA",
      market: "IDX",
      assetClass: "equity",
      currency: "IDR",
      source: "twelvedata",
    });
    expect(out[1]).toMatchObject({ symbol: "QQQ", market: "US", assetClass: "etf" });
  });

  it("returns [] on a non-ok response", async () => {
    const provider = new TwelveDataProvider("key", {
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    expect(await provider.search("x")).toEqual([]);
  });
});

describe("TwelveDataProvider.getDividends", () => {
  it("fetches dividends and passes amountPerShare through", async () => {
    let seenUrl = "";
    const provider = new TwelveDataProvider("key", {
      fetch: mockFetch((url) => {
        seenUrl = url;
        return {
          body: {
            dividends: [
              {
                ex_dividend_date: "2026-07-15",
                payment_date: "2026-07-30",
                dividend_amount: "100",
              },
              { ex_dividend_date: "2025-12-10", payment_date: "2025-12-20", dividend_amount: 80 },
            ],
          },
        };
      }),
    });
    const events = await provider.getDividends(bbca, "2025-01-01");
    expect(seenUrl).toContain("/dividends?");
    expect(seenUrl).toContain("symbol=BBCA");
    expect(seenUrl).toContain("exchange=IDX");
    expect(seenUrl).toContain("start_date=2025-01-01");
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      exDate: "2026-07-15",
      payDate: "2026-07-30",
      amountPerShare: "100",
      currency: "IDR",
    });
    expect(events[1]).toMatchObject({ exDate: "2025-12-10", amountPerShare: "80" });
  });

  it("returns [] for gold (no dividends) and on non-ok", async () => {
    const provider = new TwelveDataProvider("key", {
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    expect(await provider.getDividends({ ...bbca, assetClass: "gold" })).toEqual([]);
    expect(await provider.getDividends(bbca)).toEqual([]);
  });

  it("skips entries missing ex_dividend_date or amount", async () => {
    const provider = new TwelveDataProvider("key", {
      fetch: mockFetch(() => ({
        body: {
          dividends: [
            { ex_dividend_date: "2026-07-15", dividend_amount: "100" },
            { payment_date: "2026-07-30", dividend_amount: "50" }, // no ex_dividend_date
            { ex_dividend_date: "2026-06-01" }, // no amount
          ],
        },
      })),
    });
    const events = await provider.getDividends(bbca);
    expect(events).toHaveLength(1);
    expect(events[0].exDate).toBe("2026-07-15");
  });
});
