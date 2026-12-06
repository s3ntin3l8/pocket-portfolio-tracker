import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { feesResponseSchema } from "@portfolio/schema";
import { users } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

// GET /networth/fees and /portfolios/:id/fees — the routes' edges. The figures are pinned by the
// `fees` golden ledger (test/integrity/ledgers/fees.ts).

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

async function token(sub: string) {
  const t = await new SignJWT({ email: `${sub}@example.com` })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
  await app.inject({ method: "GET", url: "/me", headers: auth(t) });
  await app.db.update(users).set({ displayCurrency: "EUR" }).where(eq(users.authSub, sub));
  return t;
}

async function holderWithDepot(t: string, name: string) {
  const h = await app.inject({
    method: "POST",
    url: "/account-holders",
    headers: auth(t),
    payload: { name, type: "self" },
  });
  expect(h.statusCode).toBe(201);
  const holderId = h.json().id as string;
  const p = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name: `${name} depot`, baseCurrency: "EUR", accountHolderId: holderId },
  });
  expect(p.statusCode).toBe(201);
  const portfolioId = p.json().id as string;
  const fee = await app.inject({
    method: "POST",
    url: `/portfolios/${portfolioId}/transactions`,
    headers: auth(t),
    payload: {
      type: "fee",
      quantity: "0",
      price: "7",
      currency: "EUR",
      executedAt: "2025-06-01T00:00:00.000Z",
    },
  });
  expect(fee.statusCode).toBe(201);
  return { holderId, portfolioId };
}

describe("GET /networth/fees and /portfolios/:id/fees", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
  });

  afterAll(async () => {
    await app.close();
    closeDb();
  });

  it("requires authentication", async () => {
    expect((await app.inject({ method: "GET", url: "/networth/fees" })).statusCode).toBe(401);
  });

  it("filters by holder, and 404s on another user's holder or portfolio", async () => {
    const t = await token("fees-holders");
    const a = await holderWithDepot(t, "Alpha");
    await holderWithDepot(t, "Beta");
    const all = feesResponseSchema.parse(
      (await app.inject({ method: "GET", url: "/networth/fees", headers: auth(t) })).json(),
    );
    expect(all.total.account).toBe("14");
    const one = feesResponseSchema.parse(
      (
        await app.inject({
          method: "GET",
          url: `/networth/fees?holderId=${a.holderId}`,
          headers: auth(t),
        })
      ).json(),
    );
    expect(one.total.account).toBe("7");
    expect(one.byPortfolio.map((p) => p.portfolioId)).toEqual([a.portfolioId]);
    // Nothing traded: the share is null, never 0.
    expect(one.tradingCostShare).toBeNull();
    expect(one.byYear[0]!.tradingCostShare).toBeNull();

    const other = await token("fees-other");
    const res = await app.inject({
      method: "GET",
      url: `/networth/fees?holderId=${a.holderId}`,
      headers: auth(other),
    });
    expect(res.statusCode).toBe(404);
    const pf = await app.inject({
      method: "GET",
      url: `/portfolios/${a.portfolioId}/fees`,
      headers: auth(other),
    });
    expect(pf.statusCode).toBe(404);
  });

  it("an account with no portfolios: empty fees, and the integrity check still runs", async () => {
    const t = await token("fees-empty");
    const fees = feesResponseSchema.parse(
      (await app.inject({ method: "GET", url: "/networth/fees", headers: auth(t) })).json(),
    );
    expect(fees.total.total).toBe("0");
    expect(fees.byPortfolio).toEqual([]);
    const integrity = await app.inject({ method: "GET", url: "/me/integrity", headers: auth(t) });
    expect(integrity.statusCode).toBe(200);
  });

  it("answers one portfolio in its base currency", async () => {
    const t = await token("fees-portfolio");
    const { portfolioId } = await holderWithDepot(t, "Solo");
    const body = feesResponseSchema.parse(
      (
        await app.inject({
          method: "GET",
          url: `/portfolios/${portfolioId}/fees`,
          headers: auth(t),
        })
      ).json(),
    );
    expect(body.currency).toBe("EUR");
    expect(body.byInstrument).toEqual([
      {
        instrumentId: null,
        order: "0",
        savingsPlan: "0",
        account: "7",
        financing: "0",
        other: "0",
        total: "7",
      },
    ]);
  });
});
