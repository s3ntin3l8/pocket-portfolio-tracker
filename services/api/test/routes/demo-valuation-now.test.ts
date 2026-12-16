import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { instruments, portfolioSnapshots, users } from "@portfolio/db";
import { FixtureProvider, MarketDataService } from "@portfolio/market-data";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { clearDerivationCache } from "../../src/lib/derivation-cache.js";
import { overrideMarketData, invalidateMarketData } from "../../src/services/market-data.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";
const DEMO_NOW = "2026-10-15T10:00:00Z";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;
let authorization: string;
let portfolioId: string;

async function get(url: string) {
  clearDerivationCache(); // a cached answer would be equal whatever the clock says
  const res = await app.inject({ method: "GET", url, headers: { authorization } });
  expect(res.statusCode).toBe(200);
  return res.json();
}

/** Every annualized figure the API dates with "now", `minutes` after DEMO_NOW. */
async function figures(minutes: number) {
  vi.setSystemTime(new Date(Date.parse(DEMO_NOW) + minutes * 60_000));
  return {
    openTrade: (await get(`/portfolios/${portfolioId}/trades`)).trades[0].annualizedPct,
    performance: (await get(`/portfolios/${portfolioId}/performance`)).xirr,
    netWorth: (await get("/networth")).xirr,
    // The period figures weight each flow by its distance to "now".
    periodXirr: (await get("/networth?period=ytd")).periodXirr,
    periodPnLPct: (await get("/networth?period=ytd")).periodPnLPct,
    contributions: (await get(`/portfolios/${portfolioId}/contributions`)).xirr,
  };
}

describe("annualized returns in the demo", () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(DEMO_NOW));
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
    overrideMarketData(new MarketDataService([new FixtureProvider({ DEMOXIRR: "130" })]));
    authorization = `Bearer ${await new SignJWT({ email: "demo-clock@example.com" })
      .setProtectedHeader({ alg: "ES256" })
      .setSubject("demo-clock")
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("2h")
      .sign(privateKey)}`;
    const headers = { authorization };
    await app.inject({ method: "GET", url: "/me", headers });
    await app.db.update(users).set({ displayCurrency: "EUR" });
    portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers,
        payload: { name: "Depot", baseCurrency: "EUR", cashCounted: false },
      })
    ).json().id;
    const [instrument] = await app.db
      .insert(instruments)
      .values({
        symbol: "DEMOXIRR",
        market: "XETRA",
        assetClass: "etf",
        currency: "EUR",
        name: "DEMOXIRR",
      })
      .returning();
    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers,
      payload: {
        type: "buy",
        instrumentId: instrument.id,
        quantity: "10",
        price: "100",
        currency: "EUR",
        executedAt: "2025-01-02T00:00:00.000Z",
      },
    });
    expect(res.statusCode).toBe(201);
    // The opening value of the year, and a second buy inside it for the weighting to act on.
    await app.db
      .insert(portfolioSnapshots)
      .values({ portfolioId, date: "2026-01-02", netWorth: "1100", currency: "EUR" });
    const later = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers,
      payload: {
        type: "buy",
        instrumentId: instrument.id,
        quantity: "5",
        price: "120",
        currency: "EUR",
        executedAt: "2026-06-01T00:00:00.000Z",
      },
    });
    expect(later.statusCode).toBe(201);
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    await app.close();
    await closeDb();
    invalidateMarketData();
  });

  it("don't move with the demo's uptime", async () => {
    vi.stubEnv("DEMO_MARKET_STUB", "1");
    vi.stubEnv("DEMO_NOW", DEMO_NOW);
    const early = await figures(1);
    for (const value of Object.values(early))
      expect(Number.parseFloat(String(value))).not.toBeNaN();
    expect(await figures(40)).toEqual(early);
  });

  it("end on the current time outside the demo, whatever DEMO_NOW says", async () => {
    vi.stubEnv("DEMO_MARKET_STUB", "");
    vi.stubEnv("DEMO_NOW", DEMO_NOW);
    const early = await figures(1);
    const late = await figures(40);
    for (const key of Object.keys(early) as (keyof typeof early)[])
      expect(late[key], key).not.toBe(early[key]);
  });
});
