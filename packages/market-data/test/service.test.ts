import { describe, it, expect } from "vitest";
import {
  FixtureProvider,
  MarketDataService,
  type Candle,
  type InstrumentSearchResult,
  type MarketDataProvider,
} from "../src/index.js";
import { bbca } from "./helpers.js";

describe("FixtureProvider", () => {
  const provider = new FixtureProvider();

  it("returns null for all symbols (no fixture prices configured)", async () => {
    expect(await provider.getQuote(bbca)).toBeNull();
    expect(await provider.getQuote({ ...bbca, symbol: "UNKNOWN" })).toBeNull();
  });

  it("supports any asset class / market", () => {
    expect(provider.supports("gold", "XAU")).toBe(true);
  });

  it("returns null for gold spot (no fixture gold price — prefer no data over a stale value)", async () => {
    const goldRef = {
      symbol: "GOLD",
      market: "XAU",
      assetClass: "gold",
    } as const;
    expect(await provider.getQuote({ ...goldRef, currency: "IDR" })).toBeNull();
    expect(await provider.getQuote({ ...goldRef, currency: "EUR" })).toBeNull();
  });

  it("searches its catalogue by symbol, name, or ISIN", async () => {
    expect((await provider.search("bbca"))[0]).toMatchObject({
      symbol: "BBCA",
      name: "Bank Central Asia Tbk",
      assetClass: "equity",
      currency: "IDR",
    });
    expect(await provider.search("telkom")).toHaveLength(1);
    expect(await provider.search("ID1000109507")).toHaveLength(1); // by ISIN
    expect(await provider.search("   ")).toEqual([]);
    expect(await provider.search("nope")).toEqual([]);
  });

  it("resolves a known ISIN and rejects malformed ones", async () => {
    expect(await provider.resolveISIN("ID1000109507")).toMatchObject({
      symbol: "BBCA",
      exchange: "IDX",
    });
    expect(await provider.resolveISIN("not-an-isin")).toBeNull();
    expect(await provider.resolveISIN("US0000000000")).toBeNull(); // valid shape, unknown
  });
});

describe("MarketDataService", () => {
  it("routes to the first supporting provider", async () => {
    const goldOnly: MarketDataProvider = {
      name: "gold",
      supports: (ac) => ac === "gold",
      getQuote: async (ref) => ({
        price: "1200000",
        currency: ref.currency,
        asOf: "2026-02-08T00:00:00.000Z",
      }),
    };
    const fixture = new FixtureProvider({ BBCA: "9500" });
    const svc = new MarketDataService([goldOnly, fixture]);

    // equity → falls through gold-only to the fixture provider
    expect((await svc.getQuote(bbca))?.price).toBe("9500");
    // gold → the gold provider wins
    const gold = await svc.getQuote({
      symbol: "GOLD",
      market: "XAU",
      assetClass: "gold",
      currency: "IDR",
    });
    expect(gold?.price).toBe("1200000");
  });

  it("batch-quotes by id and drops misses", async () => {
    const svc = new MarketDataService([new FixtureProvider({ BBCA: "9500" })]);
    const quotes = await svc.getQuotes([
      { id: "i1", ref: bbca },
      { id: "i2", ref: { ...bbca, symbol: "MISSING" } },
    ]);
    expect(quotes.i1.price).toBe("9500");
    expect(quotes.i2).toBeUndefined();
  });

  it("falls through to the next supporting provider when the primary returns null", async () => {
    const primary: MarketDataProvider = {
      name: "primary",
      supports: (ac) => ac === "equity",
      getQuote: async () => null, // rate-limited / not found
      getHistory: async () => [],
    };
    const fallback: MarketDataProvider = {
      name: "fallback",
      supports: (ac) => ac === "equity",
      getQuote: async (ref) => ({
        price: "9999",
        currency: ref.currency,
        asOf: "2026-02-08T00:00:00.000Z",
      }),
      getHistory: async () => [{ date: "2026-02-08", close: "9999" }],
    };
    const svc = new MarketDataService([primary, fallback]);
    expect((await svc.getQuote(bbca))?.price).toBe("9999");
    expect((await svc.getHistory(bbca, "1mo"))[0].close).toBe("9999");
  });

  it("falls through to the next provider when the primary throws (e.g. a network timeout)", async () => {
    const flaky: MarketDataProvider = {
      name: "flaky",
      supports: (ac) => ac === "equity",
      getQuote: async () => {
        throw new Error("fetch failed: Connect Timeout Error");
      },
    };
    const fallback: MarketDataProvider = {
      name: "fallback",
      supports: (ac) => ac === "equity",
      getQuote: async (ref) => ({
        price: "9999",
        currency: ref.currency,
        asOf: "2026-02-08T00:00:00.000Z",
      }),
    };
    const svc = new MarketDataService([flaky, fallback]);
    expect((await svc.getQuote(bbca))?.price).toBe("9999");
  });

  it("fires onProviderError when a provider throws but a fallback succeeds (#749)", async () => {
    // Without onProviderError, a primary Yahoo outage covered by a fallback is
    // invisible — the caller sees only the successful fallback result and never
    // knows the primary was down. The hook is the place to log at warn level or
    // increment an operational counter.
    const flaky: MarketDataProvider = {
      name: "flaky",
      supports: (ac) => ac === "equity",
      getHistory: async () => {
        throw new Error("fetch failed: 503 Service Unavailable");
      },
      getHistoryFrom: async () => {
        throw new Error("fetch failed: 503 Service Unavailable");
      },
    };
    const fallback: MarketDataProvider = {
      name: "fallback",
      supports: (ac) => ac === "equity",
      getHistory: async () => [{ date: "2026-02-08", close: "9999" }],
      getHistoryFrom: async () => [{ date: "2026-02-08", close: "9999" }],
    };
    const errors: { provider: string; method: string; error: unknown }[] = [];
    const svc = new MarketDataService([flaky, fallback], {
      onProviderError: (provider, method, error) => errors.push({ provider, method, error }),
    });

    expect((await svc.getHistory(bbca, "1mo"))[0].close).toBe("9999");
    expect(errors).toEqual([{ provider: "flaky", method: "getHistory", error: expect.any(Error) }]);

    expect((await svc.getHistoryFrom(bbca, "2026-02-08"))[0].close).toBe("9999");
    expect(errors).toHaveLength(2);
    expect(errors[1]).toEqual({
      provider: "flaky",
      method: "getHistoryFrom",
      error: expect.any(Error),
    });
  });

  it("getQuotes drops a throwing instrument instead of rejecting the whole batch", async () => {
    const flaky: MarketDataProvider = {
      name: "flaky",
      supports: (ac) => ac === "equity",
      getQuote: async (ref) => {
        if (ref.symbol === "BBCA") throw new Error("fetch failed: Connect Timeout Error");
        return { price: "9500", currency: ref.currency, asOf: "2026-02-08T00:00:00.000Z" };
      },
    };
    const svc = new MarketDataService([flaky]);
    const quotes = await svc.getQuotes([
      { id: "i1", ref: bbca },
      { id: "i2", ref: { ...bbca, symbol: "TLKM" } },
    ]);
    expect(quotes.i1).toBeUndefined();
    expect(quotes.i2.price).toBe("9500");
  });

  const result = (over: Partial<InstrumentSearchResult>): InstrumentSearchResult => ({
    symbol: "BBCA",
    name: "Bank Central Asia",
    market: "IDX",
    assetClass: "equity",
    currency: "IDR",
    source: "primary",
    ...over,
  });

  it("merges search results across providers and dedupes by market:symbol (first wins)", async () => {
    const primary: MarketDataProvider = {
      name: "primary",
      supports: () => false,
      getQuote: async () => null,
      search: async () => [result({ name: "Primary BCA" })],
    };
    const secondary: MarketDataProvider = {
      name: "secondary",
      supports: () => false,
      getQuote: async () => null,
      // duplicate BBCA (dropped) + a fresh symbol (kept)
      search: async () => [
        result({ name: "Secondary BCA", source: "secondary" }),
        result({ symbol: "TLKM", name: "Telkom", source: "secondary" }),
      ],
    };
    const svc = new MarketDataService([primary, secondary]);
    const out = await svc.search("b");
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ symbol: "BBCA", name: "Primary BCA" }); // first wins
    expect(out[1]).toMatchObject({ symbol: "TLKM", source: "secondary" });
  });

  it("routes ISIN queries to resolveISIN and tolerates a throwing provider", async () => {
    const flaky: MarketDataProvider = {
      name: "flaky",
      supports: () => false,
      getQuote: async () => null,
      resolveISIN: async () => {
        throw new Error("rate limited");
      },
    };
    const figi: MarketDataProvider = {
      name: "figi",
      supports: () => false,
      getQuote: async () => null,
      resolveISIN: async () => ({
        symbol: "AAPL",
        exchange: "US",
        name: "Apple Inc",
        type: "Common Stock",
      }),
      // search must NOT be consulted for an ISIN query
      search: async () => [result({ symbol: "WRONG" })],
    };
    const svc = new MarketDataService([flaky, figi]);
    const out = await svc.search("US0378331005");
    expect(out).toEqual([
      {
        symbol: "AAPL",
        name: "Apple Inc",
        market: "US",
        assetClass: "equity",
        currency: "USD",
        isin: "US0378331005",
        source: "figi",
      },
    ]);
  });

  it("returns [] for a blank query and caps the result count", async () => {
    const many: MarketDataProvider = {
      name: "many",
      supports: () => false,
      getQuote: async () => null,
      search: async () => Array.from({ length: 25 }, (_, i) => result({ symbol: `SYM${i}` })),
    };
    const svc = new MarketDataService([many]);
    expect(await svc.search("  ")).toEqual([]);
    expect(await svc.search("x")).toHaveLength(10);
  });

  it("merges getProfile results from multiple providers", async () => {
    const sectorProvider: MarketDataProvider = {
      name: "sector",
      supports: (ac) => ac === "etf",
      getQuote: async () => null,
      getProfile: async () => ({
        sectorWeights: { Technology: 0.3, Financials: 0.2 },
      }),
    };
    const countryProvider: MarketDataProvider = {
      name: "country",
      supports: (ac) => ac === "etf",
      getQuote: async () => null,
      getProfile: async () => ({
        countryWeights: { "United States": 0.5, Japan: 0.12 },
      }),
    };
    const svc = new MarketDataService([sectorProvider, countryProvider]);
    const profile = await svc.getProfile({
      symbol: "VWCE",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
    });
    expect(profile).toEqual({
      sectorWeights: { Technology: 0.3, Financials: 0.2 },
      countryWeights: { "United States": 0.5, Japan: 0.12 },
    });
  });

  it("getProfile returns null when all providers return null", async () => {
    const noop: MarketDataProvider = {
      name: "noop",
      supports: (ac) => ac === "etf",
      getQuote: async () => null,
      getProfile: async () => null,
    };
    const svc = new MarketDataService([noop]);
    expect(
      await svc.getProfile({
        symbol: "VWCE",
        market: "XETRA",
        assetClass: "etf",
        currency: "EUR",
      }),
    ).toBeNull();
  });

  describe("getHistoryFrom gap-fill across providers", () => {
    const etf = { symbol: "MWOF", market: "XETRA", assetClass: "etf" as const, currency: "EUR" };
    const day = (n: number) => new Date(Date.UTC(2026, 7, n)).toISOString().slice(0, 10);

    const primary: MarketDataProvider = {
      name: "primary",
      supports: () => true,
      // Aug 1–5, then a 25-day hole, then Aug 31 – Sep 2. Native USD.
      getHistoryFrom: async () =>
        [1, 2, 3, 4, 5, 31, 32, 33].map((n) => ({ date: day(n), close: "100", currency: "USD" })),
    };
    const fallback = (calls: string[], stamp?: string): MarketDataProvider => ({
      name: "fallback",
      supports: () => true,
      getHistoryFrom: async (r, from) => {
        calls.push(`${from}|${r.currency}`);
        // Covers everything, including days the primary already has (must not override).
        return Array.from({ length: 33 }, (_, i) => ({
          date: day(i + 1),
          close: "7",
          currency: stamp ?? r.currency,
        })).filter((c) => c.date >= from);
      },
    });

    it("patches a hole longer than gapFillDays from a later provider, primary wins on overlap", async () => {
      const calls: string[] = [];
      const svc = new MarketDataService([primary, fallback(calls)]);
      const candles = await svc.getHistoryFrom(etf, day(1), { gapFillDays: 10 });
      const byDate = new Map(candles.map((c) => [c.date, c]));
      // The hole (Aug 6 – Aug 30) is filled by the fallback, in the primary's currency…
      expect(byDate.get(day(6))).toMatchObject({ close: "7", currency: "USD" });
      expect(byDate.get(day(30))).toMatchObject({ close: "7", currency: "USD" });
      // …and the primary's candles are untouched.
      expect(byDate.get(day(3))).toMatchObject({ close: "100", currency: "USD" });
      expect(byDate.get(day(31))).toMatchObject({ close: "100", currency: "USD" });
      expect(calls).toEqual([`${day(6)}|USD`]); // asked only from the first hole, in USD
      expect(candles.map((c) => c.date)).toEqual([...candles.map((c) => c.date)].sort());
    });

    it("fills the stretch before the primary's first candle back to fromDate", async () => {
      const calls: string[] = [];
      const from = "2026-07-01";
      const early: MarketDataProvider = {
        name: "early",
        supports: () => true,
        getHistoryFrom: async (r, f) => {
          calls.push(`${f}|${r.currency}`);
          return ["2026-07-01", "2026-07-15", day(3)].map((date) => ({
            date,
            close: "7",
            currency: r.currency,
          }));
        },
      };
      const svc = new MarketDataService([primary, early]);
      const candles = await svc.getHistoryFrom(etf, from, { gapFillDays: 10 });
      const byDate = new Map(candles.map((c) => [c.date, c]));
      expect(byDate.get("2026-07-15")).toMatchObject({ close: "7", currency: "USD" });
      expect(byDate.get(day(3))).toMatchObject({ close: "100", currency: "USD" }); // primary wins
      expect(calls[0]).toBe(`${from}|USD`);
    });

    it("does not treat a short lead-in before the first candle as a gap", async () => {
      const calls: string[] = [];
      const svc = new MarketDataService([primary, fallback(calls)]);
      // fromDate 5 days before the primary's first candle: within the window, no fill.
      const from = new Date(Date.parse(`${day(1)}T00:00:00Z`) - 5 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      await svc.getHistoryFrom(etf, from, { gapFillDays: 10 });
      expect(calls[0]).toBe(`${day(6)}|USD`);
    });

    it("does nothing without gapFillDays or when the primary has no long hole", async () => {
      const calls: string[] = [];
      const svc = new MarketDataService([primary, fallback(calls)]);
      expect(await svc.getHistoryFrom(etf, day(1))).toHaveLength(8);
      expect(calls).toEqual([]);
      // A threshold above the 26-day hole (and today is far past Sep 2, so the trailing
      // stretch is also a "gap" — use a huge threshold to ignore both).
      expect(await svc.getHistoryFrom(etf, day(1), { gapFillDays: 10_000 })).toHaveLength(8);
      expect(calls).toEqual([]);
    });

    it("drops fallback candles in a different currency so the series stays single-currency", async () => {
      const svc = new MarketDataService([primary, fallback([], "EUR")]);
      const candles = await svc.getHistoryFrom(etf, day(1), { gapFillDays: 10 });
      expect(candles).toHaveLength(8);
      expect(new Set(candles.map((c) => c.currency))).toEqual(new Set(["USD"]));
    });

    it("does not re-ask a fallback that added nothing for the same hole", async () => {
      const calls: string[] = [];
      const empty: MarketDataProvider = {
        name: "empty",
        supports: () => true,
        getHistoryFrom: async (_r, from) => {
          calls.push(from);
          return [];
        },
      };
      const svc = new MarketDataService([primary, empty]);
      await svc.getHistoryFrom(etf, day(1), { gapFillDays: 10 });
      await svc.getHistoryFrom(etf, day(1), { gapFillDays: 10 });
      expect(calls).toEqual([day(6)]);
    });

    it("backs off a fallback that throws instead of re-asking it on every call", async () => {
      let asks = 0;
      const blocked: MarketDataProvider = {
        name: "blocked",
        supports: () => true,
        getHistoryFrom: async () => {
          asks++;
          throw new Error("429");
        },
      };
      const errors: string[] = [];
      const svc = new MarketDataService([primary, blocked], {
        onProviderError: (p) => errors.push(p),
      });
      await svc.getHistoryFrom(etf, day(1), { gapFillDays: 10 });
      await svc.getHistoryFrom(etf, day(1), { gapFillDays: 10 });
      expect(asks).toBe(1);
      expect(errors).toEqual(["blocked"]);
    });

    it("returns the primary series when the fallback throws", async () => {
      const boom: MarketDataProvider = {
        name: "boom",
        supports: () => true,
        getHistoryFrom: async () => {
          throw new Error("503");
        },
      };
      const errors: string[] = [];
      const svc = new MarketDataService([primary, boom], {
        onProviderError: (p) => errors.push(p),
      });
      expect(await svc.getHistoryFrom(etf, day(1), { gapFillDays: 10 })).toHaveLength(8);
      expect(errors).toContain("boom");
    });
  });

  describe("getHistoryFrom max-range fallback (#737)", () => {
    // A provider that implements getHistoryFrom but returns nothing for the requested
    // window — the exact shape a permanently dead (or merely quiet) feed produces.
    function makeQuietProvider(maxCandles: () => Candle[]): MarketDataProvider {
      return {
        name: "quiet",
        supports: () => true,
        getQuote: async () => null,
        getHistoryFrom: async () => [],
        getHistory: async () => maxCandles(),
      };
    }

    it("falls back to getHistory('max') by default when getHistoryFrom returns nothing", async () => {
      const svc = new MarketDataService([
        makeQuietProvider(() => [{ date: "2020-01-01", close: "100", currency: "USD" }]),
      ]);
      const candles = await svc.getHistoryFrom(bbca, "2026-06-01");
      expect(candles).toEqual([{ date: "2020-01-01", close: "100", currency: "USD" }]);
    });

    it("does NOT fall back when allowMaxFallback: false — a tail-only heal treats an empty window as 'nothing new', not 'fetch everything'", async () => {
      let maxCallCount = 0;
      const svc = new MarketDataService([
        makeQuietProvider(() => {
          maxCallCount++;
          return [{ date: "2020-01-01", close: "100", currency: "USD" }];
        }),
      ]);
      const candles = await svc.getHistoryFrom(bbca, "2026-06-01", { allowMaxFallback: false });
      expect(candles).toEqual([]);
      expect(maxCallCount).toBe(0);
    });
  });
});

describe("MarketDataService onCall hook", () => {
  it("fires with the provider name for each provider it invokes", async () => {
    const calls: string[] = [];
    const primary: MarketDataProvider = {
      name: "primary",
      supports: (ac) => ac === "equity",
      getQuote: async () => null, // miss → service tries the next supporter
    };
    const fallback: MarketDataProvider = {
      name: "fallback",
      supports: (ac) => ac === "equity",
      getQuote: async (ref) => ({
        price: "1",
        currency: ref.currency,
        asOf: "2026-02-08T00:00:00.000Z",
      }),
    };
    const svc = new MarketDataService([primary, fallback], {
      onCall: (name) => calls.push(name),
    });
    await svc.getQuote(bbca);
    expect(calls).toEqual(["primary", "fallback"]);
  });

  it("fires during search for providers that can search/resolve", async () => {
    const calls: string[] = [];
    const searcher: MarketDataProvider = {
      name: "searcher",
      supports: () => false,
      getQuote: async () => null,
      search: async () => [],
    };
    const svc = new MarketDataService([searcher], {
      onCall: (name) => calls.push(name),
    });
    await svc.search("BBCA");
    expect(calls).toEqual(["searcher"]);
  });

  it("fires during getDividends and falls through to the next supporting provider", async () => {
    const calls: string[] = [];
    const miss: MarketDataProvider = {
      name: "miss",
      supports: (ac) => ac === "equity",
      getQuote: async () => null,
      getDividends: async () => [],
    };
    const hit: MarketDataProvider = {
      name: "hit",
      supports: (ac) => ac === "equity",
      getQuote: async () => null,
      getDividends: async () => [{ exDate: "2026-07-15", amountPerShare: "100", currency: "IDR" }],
    };
    const svc = new MarketDataService([miss, hit], { onCall: (n) => calls.push(n) });
    const events = await svc.getDividends(bbca);
    expect(calls).toEqual(["miss", "hit"]);
    expect(events).toHaveLength(1);
    expect(events[0].exDate).toBe("2026-07-15");
  });

  it("returns [] from getDividends when no provider implements it", async () => {
    const svc = new MarketDataService([new FixtureProvider()]);
    expect(await svc.getDividends(bbca)).toEqual([]);
  });
});

describe("MarketDataService.resolveName", () => {
  it("fans out to providers, returning the first non-null result", async () => {
    const noop: MarketDataProvider = {
      name: "noop",
      supports: () => false,
      getQuote: async () => null,
      resolveName: async () => null,
    };
    const answer: MarketDataProvider = {
      name: "answer",
      supports: () => false,
      getQuote: async () => null,
      resolveName: async () => "iShares Core MSCI World UCITS ETF USD (Acc)",
    };
    const svc = new MarketDataService([noop, answer]);
    expect(await svc.resolveName("IE00B4L5Y983")).toBe(
      "iShares Core MSCI World UCITS ETF USD (Acc)",
    );
  });

  it("skips providers without resolveName and returns null when none implement it", async () => {
    const plain: MarketDataProvider = {
      name: "plain",
      supports: () => false,
      getQuote: async () => null,
    };
    const svc = new MarketDataService([plain]);
    expect(await svc.resolveName("IE00B4L5Y983")).toBeNull();
  });

  it("returns null for an empty query", async () => {
    const named: MarketDataProvider = {
      name: "named",
      supports: () => false,
      getQuote: async () => null,
      resolveName: async () => "ignored",
    };
    const svc = new MarketDataService([named]);
    expect(await svc.resolveName("  ")).toBeNull();
    expect(await svc.resolveName("")).toBeNull();
  });

  it("tolerates a throwing provider and falls through to the next", async () => {
    const flaky: MarketDataProvider = {
      name: "flaky",
      supports: () => false,
      getQuote: async () => null,
      resolveName: async () => {
        throw new Error("timeout");
      },
    };
    const steady: MarketDataProvider = {
      name: "steady",
      supports: () => false,
      getQuote: async () => null,
      resolveName: async () => "Nice Name",
    };
    const svc = new MarketDataService([flaky, steady]);
    expect(await svc.resolveName("IE00B4L5Y983")).toBe("Nice Name");
  });

  it("fires the onCall hook for providers that implement resolveName", async () => {
    const calls: string[] = [];
    const provider: MarketDataProvider = {
      name: "resolver",
      supports: () => false,
      getQuote: async () => null,
      resolveName: async () => "Name",
    };
    const svc = new MarketDataService([provider], { onCall: (n) => calls.push(n) });
    await svc.resolveName("IE00B4L5Y983");
    expect(calls).toEqual(["resolver"]);
  });
});

describe("MarketDataService WKN branch", () => {
  const wknProvider: MarketDataProvider = {
    name: "figi",
    supports: () => false,
    getQuote: async () => null,
    resolveWKN: async (wkn) =>
      wkn === "A1T8FV" ? { symbol: "DPW", exchange: "GER", name: "Deutsche Post AG" } : null,
  };

  it("routes a 6-char WKN query to resolveWKN and echoes wkn into the result", async () => {
    const svc = new MarketDataService([wknProvider]);
    const out = await svc.search("A1T8FV");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ symbol: "DPW", wkn: "A1T8FV", source: "figi" });
  });

  it("falls through to name/ticker search when an alphanumeric WKN resolves nothing", async () => {
    const searchProvider: MarketDataProvider = {
      name: "search",
      supports: () => false,
      getQuote: async () => null,
      search: async () => [
        {
          symbol: "XYZ",
          name: "Some Stock",
          market: "IDX",
          assetClass: "equity",
          currency: "IDR",
          source: "search",
        },
      ],
    };
    const emptyWkn: MarketDataProvider = {
      name: "figi",
      supports: () => false,
      getQuote: async () => null,
      resolveWKN: async () => null, // resolves nothing
    };
    const svc = new MarketDataService([emptyWkn, searchProvider]);
    // "A1T8FV" looks like a WKN but doesn't resolve; should fall through to search
    const out = await svc.search("A1T8FV");
    expect(out[0]).toMatchObject({ symbol: "XYZ" });
  });
});

describe("FixtureProvider quote timestamp", () => {
  it("stamps quotes with the serve time unless a fixed asOf is given (audit B13)", async () => {
    const before = Date.now();
    const q = await new FixtureProvider({ BBCA: "9500" }).getQuote(bbca);
    expect(Date.parse(q!.asOf)).toBeGreaterThanOrEqual(before);
    const fixed = await new FixtureProvider({ BBCA: "9500" }, "2026-02-08T00:00:00.000Z").getQuote(
      bbca,
    );
    expect(fixed!.asOf).toBe("2026-02-08T00:00:00.000Z");
  });
});
