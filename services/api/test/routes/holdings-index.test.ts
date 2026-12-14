import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { instruments } from "@portfolio/db";
import { holdingsIndexResponseSchema } from "@portfolio/schema";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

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

async function createPortfolio(t: string, name: string) {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name, baseCurrency: "EUR" },
  });
  expect(res.statusCode).toBe(201);
  return (res.json() as { id: string }).id;
}

async function makeInstrument(symbol: string) {
  const [i] = await app.db
    .insert(instruments)
    .values({ symbol, market: "XETRA", assetClass: "etf", currency: "EUR", name: symbol })
    .returning();
  return i!.id;
}

async function tx(
  t: string,
  pf: string,
  body: {
    type: "buy" | "sell";
    instrumentId: string;
    quantity: string;
    price: string;
    executedAt: string;
  },
) {
  const res = await app.inject({
    method: "POST",
    url: `/portfolios/${pf}/transactions`,
    headers: auth(t),
    payload: { ...body, currency: "EUR" },
  });
  expect(res.statusCode).toBe(201);
}

describe("GET /holdings/index", () => {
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
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("indexes open holdings per depot, excludes sold/other users, follows mergers, and allows read PATs", async () => {
    const owner = await token("index-owner");
    const other = await token("index-other");

    const p1 = await createPortfolio(owner, "Alpha");
    const p2 = await createPortfolio(owner, "Beta");
    const pOther = await createPortfolio(other, "Other");

    const shared = await makeInstrument("SHRD");
    const sold = await makeInstrument("SOLD");
    const oldMerger = await makeInstrument("OLDM");
    const newMerger = await makeInstrument("NEWM");
    const otherOnly = await makeInstrument("OTHR");

    // 1. Two depots holding one instrument.
    await tx(owner, p1, {
      type: "buy",
      instrumentId: shared,
      quantity: "10",
      price: "50",
      executedAt: "2024-01-10T00:00:00.000Z",
    });
    await tx(owner, p2, {
      type: "buy",
      instrumentId: shared,
      quantity: "5",
      price: "52",
      executedAt: "2024-02-10T00:00:00.000Z",
    });

    // 2. Fully sold instrument (absent).
    await tx(owner, p1, {
      type: "buy",
      instrumentId: sold,
      quantity: "4",
      price: "20",
      executedAt: "2024-01-15T00:00:00.000Z",
    });
    await tx(owner, p1, {
      type: "sell",
      instrumentId: sold,
      quantity: "4",
      price: "25",
      executedAt: "2024-03-01T00:00:00.000Z",
    });

    // 3. Merger-renamed instrument (old absent, new present).
    await tx(owner, p1, {
      type: "buy",
      instrumentId: oldMerger,
      quantity: "8",
      price: "100",
      executedAt: "2024-01-20T00:00:00.000Z",
    });
    const mergerRes = await app.inject({
      method: "POST",
      url: `/portfolios/${p1}/mergers`,
      headers: auth(owner),
      payload: {
        fromInstrumentId: oldMerger,
        toInstrumentId: newMerger,
        outQty: "8",
        inQty: "16",
        executedAt: "2024-04-01T00:00:00.000Z",
        taxable: false,
      },
    });
    expect(mergerRes.statusCode).toBe(201);

    // 4. Another user's portfolio (absent from owner's index).
    await tx(other, pOther, {
      type: "buy",
      instrumentId: otherOnly,
      quantity: "3",
      price: "40",
      executedAt: "2024-01-05T00:00:00.000Z",
    });
    await tx(other, pOther, {
      type: "buy",
      instrumentId: shared,
      quantity: "7",
      price: "50",
      executedAt: "2024-01-05T00:00:00.000Z",
    });

    const res = await app.inject({
      method: "GET",
      url: "/holdings/index",
      headers: auth(owner),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(holdingsIndexResponseSchema.safeParse(body).success).toBe(true);
    expect(body).toEqual({
      byInstrument: {
        [shared]: [p1, p2],
        [newMerger]: [p1],
      },
    });
    expect(body.byInstrument[sold]).toBeUndefined();
    expect(body.byInstrument[oldMerger]).toBeUndefined();
    expect(body.byInstrument[otherOnly]).toBeUndefined();

    // 5. Read-scoped PAT is allowed.
    const patRes = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(owner),
      payload: { name: "read-index", scope: "read" },
    });
    expect(patRes.statusCode).toBe(201);
    const pat = (patRes.json() as { token: string }).token;

    const readRes = await app.inject({
      method: "GET",
      url: "/holdings/index",
      headers: auth(pat),
    });
    expect(readRes.statusCode).toBe(200);
    expect(readRes.json()).toEqual(body);
  });
});
