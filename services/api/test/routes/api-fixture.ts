import { generateKeyPair, SignJWT, exportJWK, type JWK } from "jose";
import { instruments } from "@portfolio/db";
import { FixtureProvider, MarketDataService } from "@portfolio/market-data";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { overrideMarketData, invalidateMarketData } from "../../src/services/market-data.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";
const ADMIN_GROUP = "Admins";

type App = Awaited<ReturnType<typeof buildApp>>;

export let app: App;
let privateKey: CryptoKey;
export let publicJwk: JWK;

export async function token(sub: string, email = `${sub}@example.com`, groups?: string[]) {
  return new SignJWT({ email, ...(groups ? { groups } : {}) })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}

// A token whose `groups` claim includes the configured admin group — for
// requireAdmin-gated routes (instrument PATCH, corporate-actions writes).
export async function adminToken(sub: string) {
  return token(sub, `${sub}@example.com`, [ADMIN_GROUP]);
}

export const auth = (t: string) => ({ authorization: `Bearer ${t}` });

export async function mintReadPat(owner: string) {
  const res = await app.inject({
    method: "POST",
    url: "/me/tokens",
    headers: auth(owner),
    payload: { name: "test read token", scope: "read" },
  });
  if (res.statusCode !== 201) throw new Error(`mint read PAT failed: ${res.body}`);
  return res.json().token as string;
}

// Call from each suite's own beforeAll/afterAll, so every test file gets its own app.
export async function setupApiApp() {
  const kp = await generateKeyPair("ES256");
  privateKey = kp.privateKey;
  publicJwk = await exportJWK(kp.publicKey);
  process.env.AUTHENTIK_ISSUER = ISSUER;
  process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
  process.env.AUTHENTIK_ADMIN_GROUP = ADMIN_GROUP;
  // This suite shares one app across many requests in a single rate-limit window.
  process.env.RATE_LIMIT_MAX = "10000";
  app = await buildApp({ authKey: kp.publicKey });
  overrideMarketData(
    new MarketDataService([new FixtureProvider({ BBCA: "9500" }, undefined, { BBCA: "9000" })]),
  );
}

export async function teardownApiApp() {
  await app.close();
  await closeDb();
  invalidateMarketData();
  delete process.env.AUTHENTIK_ISSUER;
  delete process.env.AUTHENTIK_AUDIENCE;
  delete process.env.AUTHENTIK_ADMIN_GROUP;
  delete process.env.RATE_LIMIT_MAX;
}

// Cases read `user-a`'s first portfolio. The single-file suite created it in an
// earlier case; a suite without that case seeds it here.
export async function seedUserAPortfolio() {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(await token("user-a")),
    payload: { name: "Stockbit", baseCurrency: "idr", brokerage: "Stockbit" },
  });
  if (res.statusCode !== 201) throw new Error(`seed portfolio failed: ${res.body}`);
}

// The BBCA position (100 @ 9500) "records a transaction and derives holdings" left behind.
export async function seedUserAHolding() {
  const headers = auth(await token("user-a"));
  const portfolioId = (await app.inject({ method: "GET", url: "/portfolios", headers })).json()[0]
    .id;
  const [bbca] = await app.db
    .insert(instruments)
    .values({ symbol: "BBCA", market: "IDX", assetClass: "equity", currency: "IDR", name: "BCA" })
    .returning();
  const res = await app.inject({
    method: "POST",
    url: `/portfolios/${portfolioId}/transactions`,
    headers,
    payload: {
      type: "buy",
      instrumentId: bbca.id,
      quantity: "100",
      price: "9500",
      currency: "IDR",
      executedAt: "2026-01-15T03:00:00.000Z",
    },
  });
  if (res.statusCode !== 201) throw new Error(`seed transaction failed: ${res.body}`);
}
