import { describe, it, expect } from "vitest";
import {
  TwelveDataProvider,
  GoldApiProvider,
  BuybackProvider,
  NavProvider,
  EodhdProvider,
  CoinGeckoProvider,
  type InstrumentRef,
} from "../src/index.js";
import { mockFetch } from "./helpers.js";

describe("GoldApiProvider", () => {
  it("returns the per-gram gold price and sends the access token", async () => {
    let token: string | undefined;
    const provider = new GoldApiProvider("gold-key", {
      fetch: mockFetch((_url, init) => {
        token = (init?.headers as Record<string, string>)["x-access-token"];
        return { body: { price_gram_24k: 1150000 } };
      }),
    });
    const quote = await provider.getQuote({
      symbol: "GOLD",
      market: "XAU",
      assetClass: "gold",
      currency: "IDR",
    });
    expect(quote?.price).toBe("1150000");
    expect(token).toBe("gold-key");
    expect(provider.supports("gold", "XAU")).toBe(true);
    expect(provider.supports("gold", "ANTAM")).toBe(false); // buyback ≠ spot
    expect(provider.supports("equity", "IDX")).toBe(false);
  });

  const goldRef: InstrumentRef = {
    symbol: "GOLD",
    market: "XAU",
    assetClass: "gold",
    currency: "IDR",
  };

  it("falls back to the per-ounce price when price_gram_24k is absent", async () => {
    const provider = new GoldApiProvider("k", {
      fetch: mockFetch(() => ({ body: { price: 31103.4768 } })),
    });
    expect((await provider.getQuote(goldRef))?.price).toBe("1000");
  });

  it("returns null when no price field is present", async () => {
    const provider = new GoldApiProvider("k", {
      fetch: mockFetch(() => ({ body: {} })),
    });
    expect(await provider.getQuote(goldRef)).toBeNull();
  });

  const quoteAt = (timestamp?: number) =>
    new GoldApiProvider("k", {
      fetch: mockFetch(() => ({ body: { price_gram_24k: 1150000, timestamp } })),
    }).getQuote(goldRef);

  it("uses the provider timestamp as asOf, in seconds or milliseconds", async () => {
    const expected = "2026-04-24T04:42:45.000Z";
    expect((await quoteAt(1777005765))?.asOf).toBe(expected);
    expect((await quoteAt(1777005765000))?.asOf).toBe(expected);
  });

  it("stamps the fetch time when there is no usable timestamp", async () => {
    for (const timestamp of [undefined, 0]) {
      const before = Date.now();
      const asOf = Date.parse((await quoteAt(timestamp))!.asOf);
      expect(asOf).toBeGreaterThanOrEqual(before);
      expect(asOf).toBeLessThanOrEqual(Date.now());
    }
  });
});

describe("BuybackProvider", () => {
  const antamRef: InstrumentRef = {
    symbol: "GOLD",
    market: "ANTAM",
    assetClass: "gold",
    currency: "IDR",
  };
  const galeri24Ref: InstrumentRef = {
    symbol: "GOLD",
    market: "GALERI24",
    assetClass: "gold",
    currency: "IDR",
  };

  it("supports only its own gold buyback market, not spot or other brands", () => {
    const antam = new BuybackProvider({
      name: "antam",
      market: "ANTAM",
      baseUrl: "https://x",
      fetch: mockFetch(() => ({ body: {} })),
    });
    expect(antam.supports("gold", "ANTAM")).toBe(true);
    expect(antam.supports("gold", "GALERI24")).toBe(false); // a different brand
    expect(antam.supports("gold", "XAU")).toBe(false); // buyback ≠ spot
    expect(antam.supports("equity", "IDX")).toBe(false);

    const galeri24 = new BuybackProvider({
      name: "galeri24",
      market: "GALERI24",
      baseUrl: "https://x",
      fetch: mockFetch(() => ({ body: {} })),
    });
    expect(galeri24.supports("gold", "GALERI24")).toBe(true);
    expect(galeri24.supports("gold", "ANTAM")).toBe(false);
  });

  it("reads the per-gram buyback price (incl. nested under data)", async () => {
    const top = new BuybackProvider({
      name: "antam",
      market: "ANTAM",
      baseUrl: "https://x",
      fetch: mockFetch(() => ({ body: { buyback: 1120000 } })),
    });
    expect((await top.getQuote(antamRef))?.price).toBe("1120000");

    const nested = new BuybackProvider({
      name: "galeri24",
      market: "GALERI24",
      baseUrl: "https://x",
      fetch: mockFetch(() => ({ body: { data: { harga_buyback: 2549000 } } })),
    });
    expect((await nested.getQuote(galeri24Ref))?.price).toBe("2549000");
  });

  it("returns null on an unrecognised shape or a failed request", async () => {
    const bad = new BuybackProvider({
      name: "antam",
      market: "ANTAM",
      baseUrl: "https://x",
      fetch: mockFetch(() => ({ body: { something: "else" } })),
    });
    expect(await bad.getQuote(antamRef)).toBeNull();

    const down = new BuybackProvider({
      name: "antam",
      market: "ANTAM",
      baseUrl: "https://x",
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    expect(await down.getQuote(antamRef)).toBeNull();
  });
});

describe("NavProvider", () => {
  const fundRef: InstrumentRef = {
    symbol: "RDPU",
    market: "IDX",
    assetClass: "mutual_fund",
    currency: "IDR",
  };

  it("supports mutual funds only", () => {
    const p = new NavProvider({ baseUrl: "https://x", fetch: mockFetch(() => ({ body: {} })) });
    expect(p.supports("mutual_fund", "IDX")).toBe(true);
    expect(p.supports("equity", "IDX")).toBe(false);
    expect(p.supports("gold", "XAU")).toBe(false);
  });

  it("fetches NAV per unit by fund symbol", async () => {
    let calledUrl = "";
    const p = new NavProvider({
      baseUrl: "https://funds.example/nav/",
      fetch: mockFetch((url) => {
        calledUrl = url;
        return { body: { nav: 1234.56 } };
      }),
    });
    expect((await p.getQuote(fundRef))?.price).toBe("1234.56");
    expect(calledUrl).toBe("https://funds.example/nav/RDPU"); // trailing slash trimmed
  });

  it("returns null when NAV is absent or the request fails", async () => {
    const absent = new NavProvider({
      baseUrl: "https://x",
      fetch: mockFetch(() => ({ body: {} })),
    });
    expect(await absent.getQuote(fundRef)).toBeNull();
  });
});

describe("provider usage (getUsage)", () => {
  it("Twelve Data reports the daily window, falling back to per-minute", async () => {
    let seenUrl = "";
    const daily = new TwelveDataProvider("key", {
      fetch: mockFetch((url) => {
        seenUrl = url;
        return {
          body: {
            current_usage: 3,
            plan_limit: 8,
            daily_usage: 120,
            plan_daily_limit: 800,
          },
        };
      }),
    });
    expect(await daily.getUsage()).toEqual({ window: "day", used: 120, limit: 800 });
    expect(seenUrl).toContain("/api_usage?apikey=key");

    const minute = new TwelveDataProvider("key", {
      fetch: mockFetch(() => ({ body: { current_usage: 3, plan_limit: 8 } })),
    });
    expect(await minute.getUsage()).toEqual({ window: "minute", used: 3, limit: 8 });
  });

  it("EODHD reports the daily window and folds in extraLimit", async () => {
    let seenUrl = "";
    const p = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch((url) => {
        seenUrl = url;
        return { body: { apiRequests: 42, dailyRateLimit: 100000, extraLimit: 500 } };
      }),
    });
    expect(await p.getUsage()).toEqual({ window: "day", used: 42, limit: 100500 });
    expect(seenUrl).toContain("/user?api_token=k");
  });

  it("GoldAPI reports the month's used count against the free-tier limit, via the access-token header", async () => {
    let token: string | undefined;
    const p = new GoldApiProvider("gold-key", {
      fetch: mockFetch((_url, init) => {
        token = (init?.headers as Record<string, string>)["x-access-token"];
        return { body: { requests_month: 73 } };
      }),
    });
    expect(await p.getUsage()).toEqual({ window: "month", used: 73, limit: 100 });
    expect(token).toBe("gold-key");
  });

  it("CoinGecko reports the month's credit usage via the /key endpoint, keyed by the demo header", async () => {
    let seenUrl = "";
    let header: string | undefined;
    const p = new CoinGeckoProvider({
      apiKey: "demo-key",
      fetch: mockFetch((url, init) => {
        seenUrl = url;
        header = (init?.headers as Record<string, string> | undefined)?.["x-cg-demo-api-key"];
        return {
          body: { monthly_call_credit: 10000, current_total_monthly_calls: 104 },
        };
      }),
    });
    expect(await p.getUsage()).toEqual({ window: "month", used: 104, limit: 10000 });
    expect(seenUrl).toContain("/key");
    expect(header).toBe("demo-key");
  });

  it("CoinGecko has no live usage when keyless (falls back to the local counter)", async () => {
    let called = false;
    const p = new CoinGeckoProvider({
      fetch: mockFetch(() => {
        called = true;
        return { body: {} };
      }),
    });
    expect(await p.getUsage()).toBeNull();
    expect(called).toBe(false); // no key → no /key request at all
  });

  it("returns null on an HTTP error or a shape with no usage fields", async () => {
    const down = new TwelveDataProvider("key", {
      fetch: mockFetch(() => ({ ok: false, body: {} })),
    });
    expect(await down.getUsage()).toBeNull();
    const empty = new EodhdProvider({
      apiKey: "k",
      fetch: mockFetch(() => ({ body: { name: "x" } })),
    });
    expect(await empty.getUsage()).toBeNull();
  });
});
