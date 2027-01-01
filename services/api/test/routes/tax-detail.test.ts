import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { networthTaxDetailResponseSchema, taxYearDetailResponseSchema } from "@portfolio/schema";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

// Helpers for seeding transactions via inject
async function seedTransaction(
  app: Awaited<ReturnType<typeof buildApp>>,
  portfolioId: string,
  headers: Record<string, string>,
  payload: Record<string, unknown>,
) {
  const res = await app.inject({
    method: "POST",
    url: `/portfolios/${portfolioId}/transactions`,
    headers,
    payload,
  });
  if (res.statusCode !== 201) throw new Error(`seed tx failed: ${res.body}`);
  return res.json();
}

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

async function createPortfolio(t: string, opts: Record<string, unknown> = {}) {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name: "Test Portfolio", baseCurrency: "EUR", ...opts },
  });
  return res.json().id as string;
}

async function createHolder(t: string, opts: Record<string, unknown> = {}): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/account-holders",
    headers: auth(t),
    payload: { name: "Test Holder", type: "self", ...opts },
  });
  return res.json().id as string;
}

/** Show the user's books in EUR — the currency the German allowance is denominated in, so
 *  no FX rate is needed (a missing EUR rate is never read 1:1, see the FX suite below). */
async function useEurDisplay(t: string) {
  await app.inject({ method: "GET", url: "/me", headers: auth(t) });
  await app.inject({
    method: "PATCH",
    url: "/me",
    headers: auth(t),
    payload: { displayCurrency: "EUR" },
  });
}

describe("tax year detail routes", () => {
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

  async function seedInterest(t: string, portfolioId: string) {
    await seedTransaction(app, portfolioId, auth(t), {
      type: "interest",
      price: "12.5",
      currency: "EUR",
      executedAt: "2025-03-01T10:00:00.000Z",
    });
  }
  const get = (t: string, url: string) => app.inject({ method: "GET", url, headers: auth(t) });

  it("answers both routes in their schemas, without needing an allowance", async () => {
    const t = await token("tax-detail-1");
    await useEurDisplay(t);
    const holderId = await createHolder(t);
    const portfolioId = await createPortfolio(t, { accountHolderId: holderId });
    await seedInterest(t, portfolioId);

    const one = await get(t, `/portfolios/${portfolioId}/tax/detail?year=2025`);
    expect(one.statusCode).toBe(200);
    expect(taxYearDetailResponseSchema.parse(one.json()).dividendRows).toHaveLength(1);

    const held = await get(t, `/networth/tax/detail?year=2025&holderId=${holderId}`);
    expect(held.statusCode).toBe(200);
    const [entry] = networthTaxDetailResponseSchema.parse(held.json());
    expect(entry!.holderId).toBe(holderId);
    expect(entry!.dividendTotalsByCurrency).toEqual([
      { currency: "EUR", gross: "12.50", tax: "0.00", net: "12.50" },
    ]);

    // Without a holder, DE lists only holders with an allowance.
    expect((await get(t, "/networth/tax/detail?year=2025")).json()).toEqual([]);
  });

  it("answers one all-depots entry under ID, unallocated depots included", async () => {
    const t = await token("tax-detail-2");
    await useEurDisplay(t);
    await app.inject({
      method: "PUT",
      url: "/me/preferences",
      headers: auth(t),
      payload: { taxRegime: "ID" },
    });
    await seedInterest(t, await createPortfolio(t));
    await seedInterest(t, await createPortfolio(t));

    const res = await get(t, "/networth/tax/detail?year=2025");
    expect(res.statusCode).toBe(200);
    const body = networthTaxDetailResponseSchema.parse(res.json());
    expect(body.map((e) => e.holderId)).toEqual([null]);
    expect(body[0]!.dividendRows).toHaveLength(2);
  });

  it("never serves another user's holder or depot", async () => {
    const owner = await token("tax-detail-3");
    const holderId = await createHolder(owner);
    const portfolioId = await createPortfolio(owner, { accountHolderId: holderId });
    await seedInterest(owner, portfolioId);
    const other = await token("tax-detail-4");
    await app.inject({ method: "GET", url: "/me", headers: auth(other) });

    const byHolder = await get(other, `/networth/tax/detail?holderId=${holderId}`);
    expect(byHolder.statusCode).toBe(404);
    expect(byHolder.json().error).toBe("holder_not_found");
    expect((await get(other, `/portfolios/${portfolioId}/tax/detail`)).statusCode).toBe(404);
    expect((await get(other, "/networth/tax/detail?year=2025")).json()).toEqual([]);
  });

  it("rejects a non-four-digit ?year= with invalid_year on both detail routes", async () => {
    const t = await token("tax-detail-invalid-year");
    const holderId = await createHolder(t);
    const portfolioId = await createPortfolio(t, { accountHolderId: holderId });
    for (const url of [`/portfolios/${portfolioId}/tax/detail`, "/networth/tax/detail"]) {
      for (const year of ["abc", "99999999999"]) {
        const res = await get(t, `${url}?year=${year}`);
        expect(res.statusCode, `${url}?year=${year}`).toBe(400);
        expect(res.json()).toEqual({ error: "invalid_year" });
      }
    }
  });

  it("is readable by a read-scoped token", async () => {
    const t = await token("tax-detail-5");
    const portfolioId = await createPortfolio(t);
    const created = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(t),
      payload: { name: "reader", scope: "read" },
    });
    const pat = created.json().token as string;
    expect((await get(pat, `/portfolios/${portfolioId}/tax/detail`)).statusCode).toBe(200);
    expect((await get(pat, "/networth/tax/detail")).statusCode).toBe(200);
  });
});
