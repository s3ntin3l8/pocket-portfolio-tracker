import { describe, it, expect, vi, afterEach } from "vitest";
import { toDateKey } from "@portfolio/core";
import { CoinGeckoProvider, type InstrumentRef } from "../src/index.js";
import { LOOKUP_FAILURE_RETRY_MS } from "../src/lookup-failures.js";
import { mockFetch } from "./helpers.js";

describe("CoinGeckoProvider", () => {
  const btc: InstrumentRef = {
    symbol: "BTC",
    market: "CRYPTO",
    assetClass: "crypto",
    currency: "USD",
  };
  const searchBody = {
    coins: [
      { id: "binance-peg-bitcoin", symbol: "BTCB", name: "Binance-Peg BTC" },
      { id: "bitcoin", symbol: "BTC", name: "Bitcoin" },
    ],
  };

  it("supports crypto and gold spot (XAU), not other asset classes or markets", () => {
    const p = new CoinGeckoProvider();
    expect(p.supports("crypto", "CRYPTO")).toBe(true);
    expect(p.supports("gold", "XAU")).toBe(true);
    expect(p.supports("gold", "ANTAM")).toBe(false); // buyback ≠ spot
    expect(p.supports("equity", "IDX")).toBe(false);
  });

  it("resolves the ticker to a coin id and quotes with a previous close", async () => {
    const urls: string[] = [];
    const p = new CoinGeckoProvider({
      fetch: mockFetch((url) => {
        urls.push(url);
        if (url.includes("/search")) return { body: searchBody };
        return {
          body: {
            bitcoin: { usd: 65000, usd_24h_change: 4, last_updated_at: 1738972800 },
          },
        };
      }),
    });
    const quote = await p.getQuote(btc);
    // picks the exact-symbol match (bitcoin), not the peg coin listed first
    expect(urls.some((u) => u.includes("ids=bitcoin&vs_currencies=usd"))).toBe(true);
    expect(quote?.price).toBe("65000");
    expect(quote?.currency).toBe("USD");
    // previousClose = 65000 / (1 + 4/100) = 62500
    expect(quote?.previousClose).toBe("62500");
    expect(quote?.asOf).toBe(new Date(1738972800 * 1000).toISOString());
  });

  it("honours the instrument currency via vs_currency", async () => {
    let priceUrl = "";
    const p = new CoinGeckoProvider({
      fetch: mockFetch((url) => {
        if (url.includes("/search")) return { body: searchBody };
        priceUrl = url;
        return { body: { bitcoin: { idr: 1_000_000_000 } } };
      }),
    });
    const quote = await p.getQuote({ ...btc, currency: "IDR" });
    expect(priceUrl).toContain("vs_currencies=idr");
    expect(quote?.price).toBe("1000000000");
    expect(quote?.previousClose).toBeNull(); // no 24h change in the payload
  });

  describe("failed id lookup", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    function flakyProvider() {
      const calls = { search: 0 };
      const provider = new CoinGeckoProvider({
        fetch: mockFetch((url) => {
          if (url.includes("/search")) {
            calls.search++;
            return calls.search === 1 ? { ok: false, status: 429, body: {} } : { body: searchBody };
          }
          return { body: { bitcoin: { usd: 65000 } } };
        }),
      });
      return { provider, calls };
    }

    it("is retried once the retry window has passed", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const { provider, calls } = flakyProvider();
      expect(await provider.getQuote(btc)).toBeNull();
      vi.advanceTimersByTime(LOOKUP_FAILURE_RETRY_MS);
      expect((await provider.getQuote(btc))?.price).toBe("65000");
      expect(calls.search).toBe(2);
    });

    it("is not repeated within the retry window", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const { provider, calls } = flakyProvider();
      await provider.getQuote(btc);
      vi.advanceTimersByTime(LOOKUP_FAILURE_RETRY_MS - 1);
      expect(await provider.getQuote(btc)).toBeNull();
      expect(calls.search).toBe(1);
    });
  });

  it("memoises the ticker→id resolution across calls", async () => {
    let searchCalls = 0;
    const p = new CoinGeckoProvider({
      fetch: mockFetch((url) => {
        if (url.includes("/search")) {
          searchCalls++;
          return { body: searchBody };
        }
        return { body: { bitcoin: { usd: 65000 } } };
      }),
    });
    await p.getQuote(btc);
    await p.getQuote(btc);
    expect(searchCalls).toBe(1);
  });

  it("maps market_chart prices to candles, translating the range to days", async () => {
    let historyUrl = "";
    const p = new CoinGeckoProvider({
      fetch: mockFetch((url) => {
        if (url.includes("/search")) return { body: searchBody };
        historyUrl = url;
        return {
          body: {
            prices: [
              [1738972800000, 64000],
              [1739059200000, 65000],
            ],
          },
        };
      }),
    });
    const candles = await p.getHistory(btc, "1y");
    expect(historyUrl).toContain("/coins/bitcoin/market_chart");
    expect(historyUrl).toContain("days=365");
    expect(candles).toHaveLength(2);
    expect(candles[0]).toMatchObject({
      date: toDateKey(new Date(1738972800000)),
      close: "64000",
    });
  });

  it("discovers crypto by ticker/name as CRYPTO/USD results", async () => {
    const p = new CoinGeckoProvider({
      fetch: mockFetch(() => ({ body: searchBody })),
    });
    const results = await p.search("btc");
    expect(results).toContainEqual({
      symbol: "BTC",
      name: "Bitcoin",
      market: "CRYPTO",
      assetClass: "crypto",
      currency: "USD",
      source: "coingecko",
    });
  });

  it("returns null/empty when the coin can't be resolved or the API errors", async () => {
    const unknown = new CoinGeckoProvider({
      fetch: mockFetch(() => ({ body: { coins: [] } })),
    });
    expect(await unknown.getQuote(btc)).toBeNull();
    expect(await unknown.getHistory(btc, "1y")).toEqual([]);

    const down = new CoinGeckoProvider({
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    expect(await down.search("btc")).toEqual([]);
  });

  it("sends the demo api-key header when configured", async () => {
    let header: string | undefined;
    const p = new CoinGeckoProvider({
      apiKey: "demo-key",
      fetch: mockFetch((_url, init) => {
        header = (init?.headers as Record<string, string> | undefined)?.["x-cg-demo-api-key"];
        return { body: { coins: [] } };
      }),
    });
    await p.search("btc");
    expect(header).toBe("demo-key");
  });
});

describe("CoinGeckoProvider gold spot (PAXG)", () => {
  const TROY_OUNCE_GRAMS = 31.1034768;
  const goldEur: InstrumentRef = {
    symbol: "GOLD",
    market: "XAU",
    assetClass: "gold",
    currency: "EUR",
  };

  it("quotes gold via pax-gold without a search call, converting oz→g", async () => {
    const urls: string[] = [];
    const perOz = 3719.8;
    const p = new CoinGeckoProvider({
      fetch: mockFetch((url) => {
        urls.push(url);
        return {
          body: {
            "pax-gold": {
              eur: perOz,
              eur_24h_change: 2,
              last_updated_at: 1738972800,
            },
          },
        };
      }),
    });
    const quote = await p.getQuote(goldEur);
    // No search call — coin id is a fixed constant, not resolved from the symbol
    expect(urls.every((u) => !u.includes("/search"))).toBe(true);
    expect(urls.some((u) => u.includes("ids=pax-gold"))).toBe(true);
    expect(urls.some((u) => u.includes("vs_currencies=eur"))).toBe(true);
    // Price is per-gram, not per-ounce
    const perGram = perOz / TROY_OUNCE_GRAMS;
    expect(quote?.price).toBe(String(perGram));
    expect(quote?.currency).toBe("EUR");
    // previousClose = perGram / (1 + 2/100)
    expect(quote?.previousClose).toBe(String(perGram / (1 + 2 / 100)));
    expect(quote?.asOf).toBe(new Date(1738972800 * 1000).toISOString());
  });

  it("prices gold in any currency via vs_currency (IDR, USD, EUR)", async () => {
    const perOzIdr = 76_667_539;
    let priceUrl = "";
    const p = new CoinGeckoProvider({
      fetch: mockFetch((url) => {
        priceUrl = url;
        return { body: { "pax-gold": { idr: perOzIdr } } };
      }),
    });
    const quote = await p.getQuote({ ...goldEur, currency: "IDR" });
    expect(priceUrl).toContain("vs_currencies=idr");
    expect(quote?.price).toBe(String(perOzIdr / TROY_OUNCE_GRAMS));
    expect(quote?.currency).toBe("IDR");
  });

  it("converts history closes from per-oz to per-gram", async () => {
    const p = new CoinGeckoProvider({
      fetch: mockFetch(() => ({
        body: {
          prices: [
            [1738972800000, 3700],
            [1739059200000, 3720],
          ],
        },
      })),
    });
    const candles = await p.getHistory(goldEur, "1mo");
    expect(candles).toHaveLength(2);
    expect(candles[0].close).toBe(String(3700 / TROY_OUNCE_GRAMS));
    expect(candles[1].close).toBe(String(3720 / TROY_OUNCE_GRAMS));
  });

  it("returns null when the pax-gold row is absent from the response", async () => {
    const p = new CoinGeckoProvider({
      fetch: mockFetch(() => ({ body: {} })),
    });
    expect(await p.getQuote(goldEur)).toBeNull();
  });
});
