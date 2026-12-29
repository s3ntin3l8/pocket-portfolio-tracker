import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { toDateKey } from "@portfolio/core";
import { and, eq } from "drizzle-orm";
import { fxRates } from "@portfolio/db";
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
