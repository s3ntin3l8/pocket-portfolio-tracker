import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { instruments, lastPrices } from "@portfolio/db";
import { MAX_PRICE_CARRY_FORWARD_DAYS } from "@portfolio/core";
import {
  MarketDataService,
  type InstrumentRef,
  type MarketDataProvider,
  type Quote,
} from "@portfolio/market-data";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { overrideMarketData, invalidateMarketData } from "../../src/services/market-data.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;

async function token(sub: string) {
  return new SignJWT({ email: `${sub}@example.com` })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

function stubService(
  quotes: Record<string, Quote | null>,
  counter: { n: number },
): MarketDataService {
  const provider: MarketDataProvider = {
    name: "stub",
    supports: () => true,
    getQuote: async (ref: InstrumentRef) => {
      counter.n++;
      return quotes[ref.symbol] ?? null;
    },
  };
  return new MarketDataService([provider]);
}

describe("GET /quotes", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    app = await buildApp({ authKey: kp.publicKey });
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    invalidateMarketData();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
  });

  it("serves a fresh cached quote without calling the market-data provider", async () => {
    const symbol = `HIT-${crypto.randomUUID().slice(0, 8)}`;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol,
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Cache Hit Co",
      })
      .returning();

    const cachedAsOf = new Date(Date.now() - 60_000);
    await app.db.insert(lastPrices).values({
      instrumentId: inst.id,
      price: "10150",
      previousClose: "10025",
      currency: "IDR",
      asOf: cachedAsOf,
    });

    const counter = { n: 0 };
    overrideMarketData(
      stubService(
        {
          [symbol]: {
            price: "99999",
            currency: "IDR",
            asOf: new Date().toISOString(),
          },
        },
        counter,
      ),
    );

    const t = await token("quotes-hit");
    const res = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${symbol}&market=IDX&assetClass=equity&currency=IDR`,
      headers: auth(t),
    });

    expect(res.statusCode).toBe(200);
    expect(counter.n).toBe(0);
    expect(res.json()).toEqual({
      symbol,
      market: "IDX",
      assetClass: "equity",
      price: "10150",
      previousClose: "10025",
      currency: "IDR",
      asOf: cachedAsOf.toISOString(),
    });
  });

  it("returns 404 quote_unavailable for a stale cached quote (even within a large TTL)", async () => {
    const symbol = `STALE-${crypto.randomUUID().slice(0, 8)}`;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol,
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Stale Cache Co",
      })
      .returning();

    const staleAsOf = new Date(Date.now() - (MAX_PRICE_CARRY_FORWARD_DAYS + 2) * 86_400_000);
    await app.db.insert(lastPrices).values({
      instrumentId: inst.id,
      price: "5000",
      currency: "IDR",
      asOf: staleAsOf,
    });

    const counter = { n: 0 };
    overrideMarketData(
      stubService(
        {
          [symbol]: {
            price: "5000",
            currency: "IDR",
            asOf: staleAsOf.toISOString(),
          },
        },
        counter,
      ),
    );

    // Even if TTL is huge (e.g. demo mode), isStaleQuote rejects the cached row.
    const prevTtl = app.config.MARKET_DATA_TTL_MS;
    app.config.MARKET_DATA_TTL_MS = 30 * 86_400_000;
    try {
      const t = await token("quotes-stale");
      const res = await app.inject({
        method: "GET",
        url: `/quotes?symbol=${symbol}&market=IDX&assetClass=equity&currency=IDR`,
        headers: auth(t),
      });

      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: "quote_unavailable" });
    } finally {
      app.config.MARKET_DATA_TTL_MS = prevTtl;
    }
  });

  it("fetches on a cache miss, writes to last_prices, and serves the next call from cache", async () => {
    const symbol = `MISS-${crypto.randomUUID().slice(0, 8)}`;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol,
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Cache Miss Co",
      })
      .returning();

    const providerAsOf = new Date().toISOString();
    const counter = { n: 0 };
    overrideMarketData(
      stubService(
        {
          [symbol]: {
            price: "4850",
            previousClose: "4780",
            currency: "IDR",
            asOf: providerAsOf,
          },
        },
        counter,
      ),
    );

    const t = await token("quotes-miss");
    const first = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${symbol}&market=IDX&assetClass=equity&currency=IDR`,
      headers: auth(t),
    });

    expect(first.statusCode).toBe(200);
    expect(counter.n).toBe(1);
    expect(first.json()).toEqual({
      symbol,
      market: "IDX",
      assetClass: "equity",
      price: "4850",
      previousClose: "4780",
      currency: "IDR",
      asOf: providerAsOf,
    });

    const cachedRows = await app.db
      .select()
      .from(lastPrices)
      .where(eq(lastPrices.instrumentId, inst.id));
    expect(cachedRows).toHaveLength(1);
    expect(cachedRows[0]!.price).toBe("4850");

    // Second call within TTL hits the cache without calling the provider again.
    const second = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${symbol}&market=IDX&assetClass=equity&currency=IDR`,
      headers: auth(t),
    });
    expect(second.statusCode).toBe(200);
    expect(counter.n).toBe(1);
    expect(second.json().price).toBe("4850");
  });

  it("rejects a stale provider quote with 404 even when the instrument is not in the catalog", async () => {
    const symbol = `UNCAT-${crypto.randomUUID().slice(0, 8)}`;
    const staleAsOf = new Date(
      Date.now() - (MAX_PRICE_CARRY_FORWARD_DAYS + 1) * 86_400_000,
    ).toISOString();
    const counter = { n: 0 };
    overrideMarketData(
      stubService(
        {
          [symbol]: {
            price: "100",
            currency: "IDR",
            asOf: staleAsOf,
          },
        },
        counter,
      ),
    );

    const t = await token("quotes-uncataloged-stale");
    const res = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${symbol}&market=IDX&assetClass=equity&currency=IDR`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "quote_unavailable" });
    expect(counter.n).toBe(1);
  });
});
