import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InstrumentRef } from "@portfolio/market-data";
import {
  createDemoMarketProvider,
  demoMarketProviderFromEnv,
} from "../src/services/market-data/demo-stub.js";
import { getMarketData, invalidateMarketData } from "../src/services/market-data.js";

const MSFT: InstrumentRef = {
  symbol: "MSFT",
  market: "US",
  assetClass: "equity",
  currency: "USD",
};
const provider = createDemoMarketProvider(async (ref) =>
  ref.symbol === "UNKNOWN" ? null : { price: "412.30", previousClose: "408.60" },
);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-15T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  invalidateMarketData();
});

describe("demo market provider", () => {
  it("ends the history today on the seeded price, after the seeded previous close", async () => {
    const history = await provider.getHistory!(MSFT, "1y");
    expect(history.slice(-2)).toEqual([
      { date: "2026-10-14", close: "408.60", currency: "USD" },
      { date: "2026-10-15", close: "412.30", currency: "USD" },
    ]);
    expect(history[0]!.date).toBe("2025-10-14");
    expect(history.every((c) => ![0, 6].includes(new Date(c.date).getUTCDay()))).toBe(true);
  });

  it("serves every range as the tail of one series, whenever it is asked", async () => {
    const year = await provider.getHistory!(MSFT, "1y");
    vi.setSystemTime(new Date("2026-10-15T23:59:00Z"));
    const month = await provider.getHistory!(MSFT, "1mo");
    expect(month).toEqual(year.slice(-month.length));
    expect((await provider.getHistory!(MSFT, "ytd"))[0]!.date).toBe("2026-01-01");
    expect((await provider.getHistoryFrom!(MSFT, "2026-10-13")).map((c) => c.date)).toEqual([
      "2026-10-13",
      "2026-10-14",
      "2026-10-15",
    ]);
  });

  it("has no history for retail bonds or an unseeded instrument", async () => {
    expect(await provider.getHistory!({ ...MSFT, assetClass: "bond" }, "1y")).toEqual([]);
    expect(await provider.getHistory!({ ...MSFT, symbol: "UNKNOWN" }, "1y")).toEqual([]);
    expect(await provider.getFundamentals!({ ...MSFT, symbol: "UNKNOWN" })).toBeNull();
    expect(await provider.getQuote({ ...MSFT, symbol: "UNKNOWN" })).toBeNull();
  });

  it("gives the same fundamentals and quote on every call", async () => {
    const first = await provider.getFundamentals!(MSFT);
    expect(await provider.getFundamentals!(MSFT)).toEqual(first);
    expect(first).toMatchObject({ currency: "USD", earningsDate: "2026-10-27" });
    expect(first!.epsHistory!.quarters.map((q) => q.period)).toEqual([
      "3Q2025",
      "4Q2025",
      "1Q2026",
      "2Q2026",
    ]);
    expect(await provider.getQuote(MSFT)).toMatchObject({
      price: "412.30",
      previousClose: "408.60",
    });
  });
});

describe("demo market gating", () => {
  it("is off without the flag and refused outside the embedded database", () => {
    expect(demoMarketProviderFromEnv({})).toBeNull();
    expect(() =>
      demoMarketProviderFromEnv({ DEMO_MARKET_STUB: "1", DATABASE_URL: "postgres://db/x" }),
    ).toThrow(/pglite/);
  });

  it("replaces the whole network chain when the flag is set", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEMO_MARKET_STUB", "1");
    vi.stubEnv("DATABASE_URL", "pglite://demo");
    invalidateMarketData();
    const service = await getMarketData();
    const names = (service as unknown as { providers: { name: string }[] }).providers.map(
      (p) => p.name,
    );
    expect(names).toEqual(["demo", "fixture"]);
  });
});
