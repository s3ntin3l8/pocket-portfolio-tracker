import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomBytes } from "node:crypto";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { apiTokens, instruments, lastPrices, users } from "@portfolio/db";
import { MAX_PRICE_CARRY_FORWARD_DAYS } from "@portfolio/core";
import {
  MarketDataService,
  type InstrumentRef,
  type MarketDataProvider,
  type Quote,
} from "@portfolio/market-data";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { hashToken } from "../../src/plugins/auth.js";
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

/** Quotes in whatever currency the ref asks for, as TwelveData does, recording each ref. */
function echoService(refs: InstrumentRef[]): MarketDataService {
  const provider: MarketDataProvider = {
    name: "echo",
    supports: () => true,
    getQuote: async (ref: InstrumentRef) => {
      refs.push(ref);
      return { price: "7000", currency: ref.currency, asOf: new Date().toISOString() };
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

    const providerAsOf = new Date(Date.now() - 86_400_000).toISOString();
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
    expect(cachedRows[0]!.quoteAsOf?.toISOString()).toBe(providerAsOf);
    // Fetch time (`as_of`) is stamped with `now`, distinct from the provider's `quote_as_of`.
    expect(cachedRows[0]!.asOf.getTime()).toBeGreaterThan(Date.parse(providerAsOf));

    // Second call within TTL hits the cache without calling the provider again and
    // preserves the provider's quote timestamp instead of the cache-write time.
    const second = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${symbol}&market=IDX&assetClass=equity&currency=IDR`,
      headers: auth(t),
    });
    expect(second.statusCode).toBe(200);
    expect(counter.n).toBe(1);
    expect(second.json().price).toBe("4850");
    expect(second.json().asOf).toBe(providerAsOf);
  });

  it("rejects a cached row whose quote_as_of is older than MAX_PRICE_CARRY_FORWARD_DAYS even if as_of is recent", async () => {
    const symbol = `STALEQ-${crypto.randomUUID().slice(0, 8)}`;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol,
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Stale Quote Timestamp Co",
      })
      .returning();

    const fetchedAt = new Date(Date.now() - 60_000);
    const quoteAsOf = new Date(Date.now() - (MAX_PRICE_CARRY_FORWARD_DAYS + 2) * 86_400_000);
    await app.db.insert(lastPrices).values({
      instrumentId: inst.id,
      price: "5000",
      currency: "IDR",
      asOf: fetchedAt,
      quoteAsOf,
    });

    const counter = { n: 0 };
    overrideMarketData(
      stubService(
        {
          [symbol]: {
            price: "5000",
            currency: "IDR",
            asOf: quoteAsOf.toISOString(),
          },
        },
        counter,
      ),
    );

    const prevTtl = app.config.MARKET_DATA_TTL_MS;
    app.config.MARKET_DATA_TTL_MS = 30 * 86_400_000;
    try {
      const t = await token("quotes-stale-quote-as-of");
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

  it("normalizes symbol and market casing/whitespace before catalog lookup", async () => {
    const symbol = `NORM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol,
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Norm Co",
      })
      .returning();

    const quoteAsOf = new Date(Date.now() - 120_000);
    await app.db.insert(lastPrices).values({
      instrumentId: inst.id,
      price: "2500",
      currency: "IDR",
      asOf: new Date(),
      quoteAsOf,
    });

    const counter = { n: 0 };
    overrideMarketData(stubService({}, counter));

    const t = await token("quotes-norm");
    const res = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${encodeURIComponent(` ${symbol.toLowerCase()} `)}&market=idx&assetClass=equity&currency=IDR`,
      headers: auth(t),
    });

    expect(res.statusCode).toBe(200);
    expect(counter.n).toBe(0);
    expect(res.json()).toEqual({
      symbol,
      market: "IDX",
      assetClass: "equity",
      price: "2500",
      currency: "IDR",
      asOf: quoteAsOf.toISOString(),
    });
  });

  it("falls back to normalized catalog lookup when stored symbol/market has mixed casing or whitespace", async () => {
    const rawSymbol = ` norm-${crypto.randomUUID().slice(0, 8).toLowerCase()} `;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: rawSymbol,
        market: " idx ",
        assetClass: "equity",
        currency: "IDR",
        name: "Norm Fallback Co",
      })
      .returning();

    const quoteAsOf = new Date(Date.now() - 120_000);
    await app.db.insert(lastPrices).values({
      instrumentId: inst.id,
      price: "2600",
      currency: "IDR",
      asOf: new Date(),
      quoteAsOf,
    });

    const counter = { n: 0 };
    overrideMarketData(stubService({}, counter));

    const t = await token("quotes-norm-fallback");
    const res = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${rawSymbol.trim().toUpperCase()}&market=IDX&assetClass=equity&currency=IDR`,
      headers: auth(t),
    });

    expect(res.statusCode).toBe(200);
    expect(counter.n).toBe(0);
    expect(res.json()).toEqual({
      symbol: rawSymbol,
      market: " idx ",
      assetClass: "equity",
      price: "2600",
      currency: "IDR",
      asOf: quoteAsOf.toISOString(),
    });
  });

  it("keeps read-scoped PAT requests cache-only (no provider fetch, no last_prices write)", async () => {
    const [user] = await app.db
      .insert(users)
      .values({
        authSub: `quotes-ro-${crypto.randomUUID().slice(0, 8)}`,
        email: `${randomBytes(6).toString("hex")}@test.example`,
      })
      .returning();
    const pat = `pt_${randomBytes(24).toString("base64url")}`;
    await app.db.insert(apiTokens).values({
      userId: user.id,
      name: "read-only",
      scope: "read",
      tokenHash: hashToken(pat),
      tokenPrefix: pat.slice(0, 12),
    });

    const hitSymbol = `ROHIT-${crypto.randomUUID().slice(0, 8)}`;
    const [hitInst] = await app.db
      .insert(instruments)
      .values({
        symbol: hitSymbol,
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Read Only Hit Co",
      })
      .returning();
    const hitAsOf = new Date(Date.now() - 60_000);
    await app.db.insert(lastPrices).values({
      instrumentId: hitInst.id,
      price: "3300",
      currency: "IDR",
      asOf: hitAsOf,
      quoteAsOf: hitAsOf,
    });

    const missSymbol = `ROMISS-${crypto.randomUUID().slice(0, 8)}`;
    const [missInst] = await app.db
      .insert(instruments)
      .values({
        symbol: missSymbol,
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Read Only Miss Co",
      })
      .returning();

    const counter = { n: 0 };
    overrideMarketData(
      stubService(
        {
          [missSymbol]: { price: "4400", currency: "IDR", asOf: new Date().toISOString() },
        },
        counter,
      ),
    );

    const hitRes = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${hitSymbol}&market=IDX&assetClass=equity&currency=IDR`,
      headers: auth(pat),
    });
    expect(hitRes.statusCode).toBe(200);
    expect(hitRes.json().price).toBe("3300");
    expect(counter.n).toBe(0);

    const missRes = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${missSymbol}&market=IDX&assetClass=equity&currency=IDR`,
      headers: auth(pat),
    });
    expect(missRes.statusCode).toBe(404);
    expect(missRes.json()).toEqual({ error: "quote_unavailable" });
    expect(counter.n).toBe(0);

    const rows = await app.db
      .select()
      .from(lastPrices)
      .where(eq(lastPrices.instrumentId, missInst.id));
    expect(rows).toHaveLength(0);

    // A TTL-expired cached row within MAX_PRICE_CARRY_FORWARD_DAYS is still served to a
    // read-scoped PAT (only isStaleQuote gates cache-only reads).
    const ttlExpiredSymbol = `ROEXP-${crypto.randomUUID().slice(0, 8)}`;
    const [ttlExpiredInst] = await app.db
      .insert(instruments)
      .values({
        symbol: ttlExpiredSymbol,
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Read Only TTL Expired Co",
      })
      .returning();
    const oneHourAgo = new Date(Date.now() - 3_600_000);
    await app.db.insert(lastPrices).values({
      instrumentId: ttlExpiredInst.id,
      price: "3450",
      currency: "IDR",
      asOf: oneHourAgo,
      quoteAsOf: oneHourAgo,
    });

    const ttlExpiredRes = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${ttlExpiredSymbol}&market=IDX&assetClass=equity&currency=IDR`,
      headers: auth(pat),
    });
    expect(ttlExpiredRes.statusCode).toBe(200);
    expect(ttlExpiredRes.json().price).toBe("3450");
    expect(counter.n).toBe(0);

    // A row older than MAX_PRICE_CARRY_FORWARD_DAYS is still rejected with 404.
    const tooOldSymbol = `ROOLD-${crypto.randomUUID().slice(0, 8)}`;
    const [tooOldInst] = await app.db
      .insert(instruments)
      .values({
        symbol: tooOldSymbol,
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Read Only Stale Co",
      })
      .returning();
    const tooOldAsOf = new Date(Date.now() - (MAX_PRICE_CARRY_FORWARD_DAYS + 2) * 86_400_000);
    await app.db.insert(lastPrices).values({
      instrumentId: tooOldInst.id,
      price: "3550",
      currency: "IDR",
      asOf: tooOldAsOf,
      quoteAsOf: tooOldAsOf,
    });

    const tooOldRes = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${tooOldSymbol}&market=IDX&assetClass=equity&currency=IDR`,
      headers: auth(pat),
    });
    expect(tooOldRes.statusCode).toBe(404);
    expect(tooOldRes.json()).toEqual({ error: "quote_unavailable" });
    expect(counter.n).toBe(0);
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

  it("prices a catalog instrument with its own asset class and currency, not the query's", async () => {
    const symbol = `OWN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol,
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Own Currency Co",
      })
      .returning();

    const refs: InstrumentRef[] = [];
    overrideMarketData(echoService(refs));

    const t = await token("quotes-own-currency");
    const res = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${symbol}&market=IDX&assetClass=crypto&currency=USD`,
      headers: auth(t),
    });

    expect(res.statusCode).toBe(200);
    expect(refs).toEqual([{ symbol, market: "IDX", assetClass: "equity", currency: "IDR" }]);
    expect(res.json()).toMatchObject({ assetClass: "equity", currency: "IDR" });
    const rows = await app.db.select().from(lastPrices).where(eq(lastPrices.instrumentId, inst.id));
    expect(rows.map((r) => r.currency)).toEqual(["IDR"]);
  });

  it("passes the query's asset class and currency when no catalog instrument matches", async () => {
    const symbol = `FREE-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const refs: InstrumentRef[] = [];
    overrideMarketData(echoService(refs));

    const t = await token("quotes-uncataloged-ref");
    const res = await app.inject({
      method: "GET",
      url: `/quotes?symbol=${symbol}&market=CRYPTO&assetClass=crypto&currency=USD`,
      headers: auth(t),
    });

    expect(res.statusCode).toBe(200);
    expect(refs).toEqual([{ symbol, market: "CRYPTO", assetClass: "crypto", currency: "USD" }]);
    expect(res.json()).toMatchObject({ assetClass: "crypto", currency: "USD" });
  });
});
