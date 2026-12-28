import { describe, it, expect, beforeAll, afterAll, vi, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { toDateKey, toMonthKey } from "@portfolio/core";
import { providerUsage } from "@portfolio/db";
import {
  PROVIDER_REGISTRY,
  resolveProviderConfig,
  goldSources,
  getMarketData,
  invalidateMarketData,
  configureMarketData,
  marketDataConfig,
  flushUsage,
  getProviderUsage,
  type ProviderDescriptor,
} from "../../src/services/market-data.js";
import { ensureDb, getDb, closeDb } from "../../src/db/client.js";
import {
  ANTAM_BUYBACK_KEY,
  GALERI24_BUYBACK_KEY,
  UBS_BUYBACK_KEY,
  navKey,
  upsertScrapedQuote,
} from "../../src/services/scrapers/store.js";

const unconfigured = marketDataConfig();
const configure = (overrides: Partial<typeof unconfigured>) =>
  configureMarketData({ ...unconfigured, ...overrides });

// A deterministic registry so the merge can be tested without touching env/network.
const REGISTRY: ProviderDescriptor[] = [
  {
    id: "alpha",
    label: "Alpha",
    defaultPriority: 1,
    configured: () => true,
    create: () => ({}) as never,
  },
  {
    id: "beta",
    label: "Beta",
    defaultPriority: 2,
    configured: () => false, // e.g. missing API key
    create: () => ({}) as never,
  },
];

describe("resolveProviderConfig", () => {
  it("returns registry defaults (enabled, registration order) with no DB rows", () => {
    const resolved = resolveProviderConfig([], REGISTRY);
    expect(resolved).toEqual([
      { id: "alpha", label: "Alpha", configured: true, enabled: true, priority: 1 },
      { id: "beta", label: "Beta", configured: false, enabled: true, priority: 2 },
    ]);
  });

  it("applies a DB row that disables a provider", () => {
    const resolved = resolveProviderConfig(
      [{ provider: "alpha", enabled: false, priority: 1 }],
      REGISTRY,
    );
    expect(resolved.find((r) => r.id === "alpha")?.enabled).toBe(false);
  });

  it("reorders by the DB priority override (lower first)", () => {
    const resolved = resolveProviderConfig(
      [{ provider: "beta", enabled: true, priority: 0 }],
      REGISTRY,
    );
    expect(resolved.map((r) => r.id)).toEqual(["beta", "alpha"]);
  });

  it("reports configured=false for providers whose env key/url is absent", () => {
    expect(resolveProviderConfig([], REGISTRY).find((r) => r.id === "beta")?.configured).toBe(
      false,
    );
  });
});

describe("provider keys from the injected config", () => {
  afterEach(() => configure({}));

  it.each([
    ["twelvedata", "TWELVEDATA_API_KEY"],
    ["goldapi", "GOLDAPI_KEY"],
    ["eodhd", "EODHD_API_KEY"],
  ] as const)("marks %s configured with no DB credential", (id, key) => {
    const configured = () => resolveProviderConfig([]).find((p) => p.id === id)?.configured;
    configure({});
    expect(configured()).toBe(false);
    configure({ [key]: "from-config" }); // pragma: allowlist secret
    expect(configured()).toBe(true);
  });
});

describe("goldSources", () => {
  // alpha & gamma are gold sources; gamma is unconfigured, delta has no goldMarket.
  const GOLD_REGISTRY: ProviderDescriptor[] = [
    {
      id: "alpha",
      label: "Alpha buyback",
      defaultPriority: 1,
      goldMarket: "ALPHA",
      configured: () => true,
      create: () => ({}) as never,
    },
    {
      id: "gamma",
      label: "Gamma buyback",
      defaultPriority: 2,
      goldMarket: "GAMMA",
      configured: () => false, // env not set yet
      create: () => ({}) as never,
    },
    {
      id: "delta",
      label: "Delta spot",
      defaultPriority: 3,
      configured: () => true,
      create: () => ({}) as never,
    },
  ];

  it("returns only configured, enabled providers that declare a goldMarket", () => {
    expect(goldSources([], GOLD_REGISTRY)).toEqual([{ market: "ALPHA", label: "Alpha buyback" }]);
  });

  it("omits a gold source disabled via a DB row", () => {
    const rows = [{ provider: "alpha", enabled: false, priority: 1 }];
    expect(goldSources(rows, GOLD_REGISTRY)).toEqual([]);
  });

  it("orders sources by the effective priority", () => {
    const configuredGamma: ProviderDescriptor[] = GOLD_REGISTRY.map((d) =>
      d.id === "gamma" ? { ...d, configured: () => true } : d,
    );
    const rows = [{ provider: "gamma", enabled: true, priority: 0 }];
    expect(goldSources(rows, configuredGamma).map((s) => s.market)).toEqual(["GAMMA", "ALPHA"]);
  });

  it("exposes the real Antam, Galeri24 and UBS buyback sources (default registry)", () => {
    const sources = goldSources([]);
    expect(sources).toContainEqual({ market: "ANTAM", label: "Antam buyback" });
    expect(sources).toContainEqual({ market: "GALERI24", label: "Galeri24 buyback" });
    expect(sources).toContainEqual({ market: "UBS", label: "UBS buyback (via Galeri24)" });
  });
});

describe("getMarketData / invalidateMarketData", () => {
  it("caches the service and rebuilds after invalidation", async () => {
    const a = await getMarketData();
    const b = await getMarketData();
    expect(a).toBe(b);

    invalidateMarketData();
    const c = await getMarketData();
    expect(c).not.toBe(a);
  });
});

describe("default scraped-quote providers", () => {
  const antamRef = {
    symbol: "ANTAM",
    market: "ANTAM",
    assetClass: "gold" as const,
    currency: "IDR",
  };
  const galeri24Ref = {
    symbol: "GALERI24",
    market: "GALERI24",
    assetClass: "gold" as const,
    currency: "IDR",
  };
  const ubsRef = {
    symbol: "UBS",
    market: "UBS",
    assetClass: "gold" as const,
    currency: "IDR",
  };
  const navRef = {
    symbol: "RDPU",
    market: "ID",
    assetClass: "mutual_fund" as const,
    currency: "IDR",
  };

  beforeAll(async () => {
    await ensureDb();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    configure({});
  });

  afterAll(async () => {
    await closeDb();
  });

  it("reads Antam, Galeri24, and NAV defaults from scraped_quotes without HTTP", async () => {
    await upsertScrapedQuote(getDb(), ANTAM_BUYBACK_KEY, 2591100, "harga-emas");
    await upsertScrapedQuote(getDb(), GALERI24_BUYBACK_KEY, 2549000, "galeri24");
    await upsertScrapedQuote(getDb(), UBS_BUYBACK_KEY, 2348000, "galeri24-ubs");
    await upsertScrapedQuote(getDb(), navKey("RDPU"), 1234.56, "bibit");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const antam = PROVIDER_REGISTRY.find((p) => p.id === "antam")!.create();
    const galeri24 = PROVIDER_REGISTRY.find((p) => p.id === "galeri24")!.create();
    const ubs = PROVIDER_REGISTRY.find((p) => p.id === "ubs")!.create();
    const nav = PROVIDER_REGISTRY.find((p) => p.id === "nav")!.create();

    expect((await antam.getQuote(antamRef))?.price).toBe("2591100");
    expect((await galeri24.getQuote(galeri24Ref))?.price).toBe("2549000");
    expect((await ubs.getQuote(ubsRef))?.price).toBe("2348000");
    expect(ubs.supports("gold", "GALERI24")).toBe(false);
    expect(ubs.supports("gold", "UBS")).toBe(true);
    expect((await nav.getQuote(navRef))?.price).toBe("1234.56");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps external URL overrides on the HTTP provider path", async () => {
    configure({
      ANTAM_BUYBACK_URL: "https://example.test/antam",
      GALERI24_BUYBACK_URL: "https://example.test/galeri24",
      UBS_BUYBACK_URL: "https://example.test/ubs",
      NAV_BASE_URL: "https://example.test/nav",
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const href = String(url);
      return {
        ok: true,
        json: async () => (href.includes("/nav/") ? { nav: 1000.5 } : { buyback: 1234567 }),
      } as Response;
    });

    const antam = PROVIDER_REGISTRY.find((p) => p.id === "antam")!.create();
    const galeri24 = PROVIDER_REGISTRY.find((p) => p.id === "galeri24")!.create();
    const ubs = PROVIDER_REGISTRY.find((p) => p.id === "ubs")!.create();
    const nav = PROVIDER_REGISTRY.find((p) => p.id === "nav")!.create();

    expect((await antam.getQuote(antamRef))?.price).toBe("1234567");
    expect((await galeri24.getQuote(galeri24Ref))?.price).toBe("1234567");
    expect((await ubs.getQuote(ubsRef))?.price).toBe("1234567");
    expect((await nav.getQuote(navRef))?.price).toBe("1000.5");
    expect(fetchSpy).toHaveBeenCalledWith("https://example.test/antam", {
      signal: expect.any(AbortSignal),
    });
    expect(fetchSpy).toHaveBeenCalledWith("https://example.test/galeri24", {
      signal: expect.any(AbortSignal),
    });
    expect(fetchSpy).toHaveBeenCalledWith("https://example.test/ubs", {
      signal: expect.any(AbortSignal),
    });
    expect(fetchSpy).toHaveBeenCalledWith("https://example.test/nav/RDPU", {
      signal: expect.any(AbortSignal),
    });
  });
});

describe("usage tracking", () => {
  beforeAll(async () => {
    await ensureDb();
  });

  afterAll(async () => {
    await closeDb();
  });

  it("flushUsage counts the service's provider calls, rolling stale windows over", async () => {
    const db = getDb();
    // A stale row from a prior day/month should reset before this flush's counts are added.
    await db
      .insert(providerUsage)
      .values({
        provider: "fixture",
        day: "2000-01-01",
        callsDay: 999,
        month: "2000-01",
        callsMonth: 999,
      })
      .onConflictDoNothing();

    const svc = await getMarketData(); // fixture-only in tests, with the onCall hook wired
    const ref = {
      symbol: "BBCA",
      market: "IDX",
      assetClass: "equity" as const,
      currency: "IDR",
    };
    await svc.getQuote(ref);
    await svc.getQuote(ref);
    await flushUsage();

    const [row] = await db
      .select()
      .from(providerUsage)
      .where(eq(providerUsage.provider, "fixture"));
    const today = toDateKey(new Date());
    expect(row?.day).toBe(today);
    expect(row?.callsDay).toBe(2); // reset from the stale 999, then +2
    expect(row?.callsMonth).toBe(2);
  });

  it("getProviderUsage falls back to the local counter for providers without a usage endpoint", async () => {
    configure({ ANTAM_BUYBACK_URL: "https://example.test/antam" });
    try {
      const now = new Date();
      const day = toDateKey(now);
      const month = toMonthKey(now);
      await getDb()
        .insert(providerUsage)
        .values({ provider: "antam", day, callsDay: 5, month, callsMonth: 5 })
        .onConflictDoUpdate({
          target: providerUsage.provider,
          set: { day, callsDay: 5, month, callsMonth: 5 },
        });

      invalidateMarketData(); // drop the 60s usage cache so this read recomputes
      const usage = await getProviderUsage();
      // Antam has no getUsage(), so it surfaces the local month counter (no plan limit).
      expect(usage.antam).toEqual({
        source: "local",
        window: "month",
        used: 5,
        limit: null,
      });
    } finally {
      configure({});
      invalidateMarketData();
    }
  });
});
