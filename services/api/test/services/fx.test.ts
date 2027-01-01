import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { toDateKey } from "@portfolio/core";
import { and, eq } from "drizzle-orm";
import { fxRates, instruments, portfolios, transactions, users } from "@portfolio/db";
import type { MarketDataService } from "@portfolio/market-data";
import { clearValuationCache, valuePortfolioCached } from "../../src/services/valuation.js";
import { ensureDb, getDb, closeDb } from "../../src/db/client.js";
import {
  getFxRates,
  getFxRatesForDates,
  clearFxNegativeCache,
  makeFxRateFn,
  HttpFxProvider,
  FrankfurterFxProvider,
  configureFx,
  getFxProvider,
  type FxProvider,
} from "../../src/services/fx.js";

describe("makeFxRateFn", () => {
  it("returns 1 for same currency and known foreign rates to base", () => {
    const fx = makeFxRateFn({ USD: "16000" }, "IDR");
    expect(fx("IDR", "IDR")).toBe("1");
    expect(fx("USD", "IDR")).toBe("16000");
  });

  it("returns null (never 1:1) for an unknown pair (audit B2)", () => {
    const fx = makeFxRateFn({ USD: "16000" }, "IDR");
    expect(fx("EUR", "IDR")).toBeNull();
    expect(fx("IDR", "USD")).toBeNull(); // only foreign → base is known
  });
});

describe("getFxProvider with injected config", () => {
  afterAll(() => configureFx({ FX_PROVIDER: "", FX_BASE_URL: "" }));

  it("returns an HttpFxProvider for FX_BASE_URL", () => {
    configureFx({ FX_PROVIDER: "", FX_BASE_URL: "https://fx.example/latest" });
    expect(getFxProvider()).toBeInstanceOf(HttpFxProvider);
  });

  it("returns null for FX_PROVIDER=none, even with a base URL", () => {
    configureFx({ FX_PROVIDER: "none", FX_BASE_URL: "https://fx.example/latest" });
    expect(getFxProvider()).toBeNull();
  });

  it("creates no provider under test when nothing is set", () => {
    configureFx({ FX_PROVIDER: "", FX_BASE_URL: "" });
    expect(getFxProvider()).toBeNull();
  });
});

describe("HttpFxProvider", () => {
  it("reads rates.<to> from the response", async () => {
    const fetchMock = (async () =>
      ({ ok: true, json: async () => ({ rates: { IDR: 16500 } }) }) as Response) as typeof fetch;
    const p = new HttpFxProvider("https://fx.example/latest", fetchMock);
    expect(await p.getRate("USD", "IDR")).toBe(16500);
  });

  it("returns null on a failed request", async () => {
    const fetchMock = (async () => ({ ok: false }) as Response) as typeof fetch;
    const p = new HttpFxProvider("https://fx.example/latest", fetchMock);
    expect(await p.getRate("USD", "IDR")).toBeNull();
  });
});

// Node's native AbortSignal.timeout is not driven by Vitest's fake timers; route it
// through a faked setTimeout so the advance below triggers the abort deterministically.
function fakeAbortTimeouts() {
  return vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(
      () =>
        controller.abort(
          new DOMException("The operation was aborted due to timeout", "TimeoutError"),
        ),
      ms,
    );
    return controller.signal;
  });
}

describe("FrankfurterFxProvider", () => {
  it("reads the rate from the flat-array latest response", async () => {
    const fetchMock = (async () =>
      ({
        ok: true,
        json: async () => [{ date: "2026-06-16", base: "USD", quote: "IDR", rate: 16500 }],
      }) as Response) as typeof fetch;
    const p = new FrankfurterFxProvider("https://fx.example/v2", fetchMock);
    expect(await p.getRate("USD", "IDR")).toBe(16500);
  });

  it("maps a time-series response to { date: rate }", async () => {
    const fetchMock = (async () =>
      ({
        ok: true,
        json: async () => [
          { date: "2026-05-01", base: "USD", quote: "IDR", rate: 16000 },
          { date: "2026-05-02", base: "USD", quote: "IDR", rate: 16100 },
        ],
      }) as Response) as typeof fetch;
    const p = new FrankfurterFxProvider("https://fx.example/v2", fetchMock);
    expect(await p.getRateHistory("USD", "IDR", "2026-05-01", "2026-05-02")).toEqual({
      "2026-05-01": 16000,
      "2026-05-02": 16100,
    });
  });

  it("returns {} for a history request that errors", async () => {
    const fetchMock = (async () => ({ ok: false }) as Response) as typeof fetch;
    const p = new FrankfurterFxProvider("https://fx.example/v2", fetchMock);
    expect(await p.getRateHistory("USD", "IDR", "2026-05-01", "2026-05-02")).toEqual({});
  });

  it("times out a hanging getRate to null after 10s", async () => {
    vi.useFakeTimers();
    try {
      const timeout = fakeAbortTimeouts();
      const hang = ((_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
        })) as unknown as typeof fetch;
      const p = new FrankfurterFxProvider("https://fx.example/v2", hang);
      const assertion = expect(p.getRate("USD", "IDR")).resolves.toBeNull();
      await vi.advanceTimersByTimeAsync(10_000);
      await assertion;
      expect(timeout).toHaveBeenCalledWith(10_000);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it("times out a hanging getRateHistory to {} after 10s", async () => {
    vi.useFakeTimers();
    try {
      const timeout = fakeAbortTimeouts();
      const hang = ((_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
        })) as unknown as typeof fetch;
      const p = new FrankfurterFxProvider("https://fx.example/v2", hang);
      const assertion = expect(
        p.getRateHistory("USD", "IDR", "2026-05-01", "2026-05-02"),
      ).resolves.toEqual({});
      await vi.advanceTimersByTimeAsync(10_000);
      await assertion;
      expect(timeout).toHaveBeenCalledWith(10_000);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });
});

describe("getFxRates", () => {
  beforeAll(async () => {
    await ensureDb();
  });
  afterAll(async () => {
    await closeDb();
  });

  const today = toDateKey(new Date());
  const provider = (rate: number): FxProvider => ({
    getRate: async () => rate,
  });

  it("returns an empty map when every currency is the base", async () => {
    const out = await getFxRates(getDb(), ["IDR", "IDR"], "IDR", new Date(), null);
    expect(out).toEqual({});
  });

  it("serves a cached rate without calling the provider", async () => {
    const db = getDb();
    await db.insert(fxRates).values({ base: "USD", quote: "IDR", rate: "16000", date: today });
    let called = false;
    const out = await getFxRates(db, ["USD"], "IDR", new Date(), {
      getRate: async () => {
        called = true;
        return 1;
      },
    });
    expect(out.USD).toBe("16000");
    expect(called).toBe(false);
  });

  it("back-fills a missing rate via the provider and caches it", async () => {
    const db = getDb();
    const out = await getFxRates(db, ["EUR"], "IDR", new Date(), provider(17500));
    expect(out.EUR).toBe("17500");
    const [row] = await db.select().from(fxRates);
    expect(
      (await db.select().from(fxRates)).some(
        (r) => r.base === "EUR" && r.quote === "IDR" && r.rate === "17500",
      ),
    ).toBe(true);
    expect(row).toBeDefined();
  });

  it("carries forward the latest cached rate on or before today when the provider fails (audit B2)", async () => {
    const db = getDb();
    const now = new Date("2026-05-06T08:00:00.000Z");
    await db.insert(fxRates).values([
      { base: "NOK", quote: "IDR", rate: "11900", date: "2026-05-01" },
      { base: "NOK", quote: "IDR", rate: "12000", date: "2026-05-04" },
      // A future-dated row must never be used for "today".
      { base: "NOK", quote: "IDR", rate: "99999", date: "2026-05-09" },
    ]);
    const out = await getFxRates(db, ["NOK"], "IDR", now, { getRate: async () => null });
    expect(out.NOK).toBe("12000");
  });

  it("treats a cached rate older than FX_MAX_CARRY_FORWARD_DAYS as missing, not as today's", async () => {
    const db = getDb();
    const now = new Date("2026-05-20T08:00:00.000Z");
    // 2026-05-06 is exactly 14 days back (still usable); 2026-05-05 is 15 days back.
    await db.insert(fxRates).values([
      { base: "SEK", quote: "IDR", rate: "1500", date: "2026-05-05" },
      { base: "DKK", quote: "IDR", rate: "2300", date: "2026-05-05" },
      { base: "DKK", quote: "IDR", rate: "2310", date: "2026-05-06" },
    ]);
    const out = await getFxRates(db, ["SEK", "DKK"], "IDR", now, { getRate: async () => null });
    expect(out.SEK).toBeUndefined();
    expect(out.DKK).toBe("2310");
  });

  it("omits a currency with no cached rate at all and no provider", async () => {
    const out = await getFxRates(getDb(), ["CHF"], "IDR", new Date(), null);
    expect(out.CHF).toBeUndefined();
  });

  it("bounds carry-forward when the caller passes a now past the window", async () => {
    const db = getDb();
    await db
      .insert(fxRates)
      .values({ base: "GBP", quote: "IDR", rate: "19000", date: "2026-08-01" });
    const out = await getFxRates(db, ["GBP"], "IDR", new Date("2026-08-20T08:00:00.000Z"), null);
    expect(out.GBP).toBeUndefined();
  });

  it("follows the pinned demo clock when DEMO_MARKET_STUB=1, and the process clock without it", async () => {
    const db = getDb();
    await db
      .insert(fxRates)
      .values({ base: "GBP", quote: "IDR", rate: "19000", date: "2026-08-01" })
      .onConflictDoNothing();
    vi.useFakeTimers({ toFake: ["Date"] });
    // The process clock is 19 days past the last seeded FX row.
    vi.setSystemTime(new Date("2026-08-20T08:00:00.000Z"));
    try {
      vi.stubEnv("DEMO_MARKET_STUB", "1");
      vi.stubEnv("DEMO_NOW", "2026-08-01T08:00:00.000Z");
      const demo = await getFxRates(db, ["GBP"], "IDR", undefined, null);
      expect(demo.GBP).toBe("19000");

      // Without DEMO_MARKET_STUB the default stays the real process clock.
      vi.stubEnv("DEMO_MARKET_STUB", "");
      const outsideDemo = await getFxRates(db, ["GBP"], "IDR", undefined, null);
      expect(outsideDemo.GBP).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    }
  });
});

describe("valuation FX read path in the demo", () => {
  beforeAll(async () => {
    await ensureDb();
  });
  afterAll(async () => {
    clearValuationCache();
    await closeDb();
  });

  it("values with the pinned DEMO_NOW past the FX window (hero path), and uses the process clock outside the demo", async () => {
    const db = getDb();
    const [u] = await db
      .insert(users)
      .values({ authSub: `fx-demo-${randomUUID()}`, email: `${randomUUID()}@example.com` })
      .returning();
    const [p] = await db
      .insert(portfolios)
      .values({ userId: u.id, name: "CAD depot", baseCurrency: "IDR", cashCounted: false })
      .returning();
    const [inst] = await db
      .insert(instruments)
      .values({
        symbol: `CAD-${randomUUID().slice(0, 8)}`,
        market: "XETRA",
        assetClass: "equity",
        currency: "CAD",
        name: "CAD fund",
      })
      .returning();
    await db.insert(transactions).values({
      portfolioId: p.id,
      instrumentId: inst.id,
      type: "buy",
      quantity: "1",
      price: "100",
      currency: "CAD",
      executedAt: new Date("2026-07-01T00:00:00.000Z"),
    });
    await db
      .insert(fxRates)
      .values({ base: "CAD", quote: "IDR", rate: "11500", date: "2026-08-01" });

    const marketData = {
      getQuotes: async (refs: Array<{ id: string }>) =>
        Object.fromEntries(
          refs.map((r) => [
            r.id,
            { price: "100", currency: "CAD", asOf: "2026-08-01T00:00:00.000Z" },
          ]),
        ),
    } as unknown as MarketDataService;

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-20T08:00:00.000Z"));
    try {
      vi.stubEnv("DEMO_MARKET_STUB", "1");
      vi.stubEnv("DEMO_NOW", "2026-08-01T08:00:00.000Z");
      clearValuationCache();
      const demo = await valuePortfolioCached(db, marketData, 0, p.id, "IDR", undefined, false);
      expect(demo.fxRates.CAD).toBe("11500");

      vi.stubEnv("DEMO_MARKET_STUB", "");
      clearValuationCache();
      const outsideDemo = await valuePortfolioCached(
        db,
        marketData,
        0,
        p.id,
        "IDR",
        undefined,
        false,
      );
      expect(outsideDemo.fxRates.CAD).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    }
  });
});

describe("getFxRatesForDates", () => {
  beforeAll(async () => {
    await ensureDb();
  });
  afterAll(async () => {
    await closeDb();
  });

  it("back-fills the range, persists it, and carries rates forward and back", async () => {
    const db = getDb();
    const wanted = ["2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05"];
    let calls = 0;
    const fxProvider: FxProvider = {
      getRate: async () => null,
      // Only the two middle days are returned (leading/trailing dates are gaps).
      getRateHistory: async () => {
        calls++;
        return { "2026-03-03": 16000, "2026-03-04": 16100 };
      },
    };

    const out = await getFxRatesForDates(db, ["SGD"], "IDR", wanted, fxProvider);
    expect(calls).toBe(1);
    expect(out.get("2026-03-02")?.SGD).toBe("16000"); // carry-back to earliest
    expect(out.get("2026-03-03")?.SGD).toBe("16000");
    expect(out.get("2026-03-04")?.SGD).toBe("16100");
    expect(out.get("2026-03-05")?.SGD).toBe("16100"); // carry-forward from last

    // The fetched days are persisted to fx_rates.
    const persisted = await db
      .select()
      .from(fxRates)
      .where(and(eq(fxRates.base, "SGD"), eq(fxRates.quote, "IDR")));
    expect(persisted.map((r) => r.date).sort()).toEqual(["2026-03-03", "2026-03-04"]);
  });

  it("serves fully-cached dates without calling the provider", async () => {
    const db = getDb();
    await db.insert(fxRates).values([
      { base: "JPY", quote: "IDR", rate: "105", date: "2026-04-01" },
      { base: "JPY", quote: "IDR", rate: "106", date: "2026-04-02" },
    ]);
    let called = false;
    const fxProvider: FxProvider = {
      getRate: async () => null,
      getRateHistory: async () => {
        called = true;
        return {};
      },
    };
    const out = await getFxRatesForDates(
      db,
      ["JPY"],
      "IDR",
      ["2026-04-01", "2026-04-02"],
      fxProvider,
    );
    expect(called).toBe(false);
    expect(out.get("2026-04-01")?.JPY).toBe("105");
    expect(out.get("2026-04-02")?.JPY).toBe("106");
  });

  it("a weekend-only gap triggers no provider call (audit D3)", async () => {
    const db = getDb();
    // Fri 2026-05-01 has a row; Sat/Sun have none (ECB publishes no weekend rows).
    await db
      .insert(fxRates)
      .values({ base: "PLN", quote: "IDR", rate: "1500", date: "2026-05-01" });
    let calls = 0;
    const fxProvider: FxProvider = {
      getRate: async () => null,
      getRateHistory: async () => {
        calls++;
        return {};
      },
    };
    const out = await getFxRatesForDates(
      db,
      ["PLN"],
      "IDR",
      ["2026-05-01", "2026-05-02", "2026-05-03"],
      fxProvider,
    );
    expect(calls).toBe(0);
    expect(out.get("2026-05-03")?.PLN).toBe("1500");
  });

  it("only fetches the unsatisfied tail, not the whole range (audit D3)", async () => {
    const db = getDb();
    await db
      .insert(fxRates)
      .values({ base: "DKK", quote: "IDR", rate: "2300", date: "2026-06-01" });
    const ranges: string[] = [];
    const fxProvider: FxProvider = {
      getRate: async () => null,
      getRateHistory: async (_f, _t, start, end) => {
        ranges.push(`${start}..${end}`);
        return { "2026-06-30": 2400 };
      },
    };
    // 06-01 satisfied; 06-02..06-15 satisfied by carry-forward (<=14d); 06-30 is not.
    await getFxRatesForDates(
      db,
      ["DKK"],
      "IDR",
      ["2026-06-01", "2026-06-10", "2026-06-30"],
      fxProvider,
    );
    expect(ranges).toEqual(["2026-06-30..2026-06-30"]);
  });

  it("remembers a negative lookup for the day (audit D3)", async () => {
    clearFxNegativeCache();
    const db = getDb();
    let calls = 0;
    const fxProvider: FxProvider = {
      getRate: async () => null,
      getRateHistory: async () => {
        calls++;
        return {};
      },
    };
    await getFxRatesForDates(db, ["XYZ"], "IDR", ["2026-07-01"], fxProvider);
    await getFxRatesForDates(db, ["XYZ"], "IDR", ["2026-07-01"], fxProvider);
    expect(calls).toBe(1);
  });

  it("returns empty per-date maps when every currency is the base", async () => {
    const out = await getFxRatesForDates(getDb(), ["IDR"], "IDR", ["2026-04-01"], null);
    expect(out.get("2026-04-01")).toEqual({});
  });
});
