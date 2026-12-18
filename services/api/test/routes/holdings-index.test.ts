import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { corporateActions, instruments } from "@portfolio/db";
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

  it("GET /holdings/as-of: the quantity on the ex-date, before later buys and with earlier splits applied", async () => {
    const owner = await token("asof-owner");
    const other = await token("asof-other");
    const p1 = await createPortfolio(owner, "AsOf A");
    const p2 = await createPortfolio(owner, "AsOf B");
    const pOther = await createPortfolio(other, "AsOf Other");
    const inst = await makeInstrument("ASOF");
    const get = (t: string, instrumentId: string, date: string) =>
      app.inject({
        method: "GET",
        url: `/holdings/as-of?instrumentId=${instrumentId}&date=${date}`,
        headers: auth(t),
      });

    // 40 before the ex-date, 60 after it; p2 only bought after; another user's depot is never read.
    await tx(owner, p1, {
      type: "buy",
      instrumentId: inst,
      quantity: "40",
      price: "10",
      executedAt: "2024-01-10T00:00:00.000Z",
    });
    await tx(owner, p1, {
      type: "buy",
      instrumentId: inst,
      quantity: "60",
      price: "12",
      executedAt: "2024-06-10T00:00:00.000Z",
    });
    await tx(owner, p2, {
      type: "buy",
      instrumentId: inst,
      quantity: "5",
      price: "12",
      executedAt: "2024-06-10T00:00:00.000Z",
    });
    await tx(other, pOther, {
      type: "buy",
      instrumentId: inst,
      quantity: "7",
      price: "10",
      executedAt: "2024-01-10T00:00:00.000Z",
    });

    const res = await get(owner, inst, "2024-03-01");
    expect(res.statusCode).toBe(200);
    // 40 before the ex-date; the 60 bought later are not part of the event, so the split's 2×
    // takes 40 → 80 (the web multiplies the ratio onto this figure).
    expect(res.json()).toEqual({ positions: [{ portfolioId: p1, quantity: "40" }] });

    // An existing split before the date is already in force in that day's share terms.
    await app.db
      .insert(corporateActions)
      .values({ instrumentId: inst, type: "split", ratio: "2", exDate: "2024-02-01" });
    expect((await get(owner, inst, "2024-03-01")).json()).toEqual({
      positions: [{ portfolioId: p1, quantity: "80" }],
    });
    // A later date also sees the 60 (and p2's 5), a split after the date is not applied yet.
    expect((await get(owner, inst, "2024-01-20")).json()).toEqual({
      positions: [{ portfolioId: p1, quantity: "40" }],
    });
    expect((await get(owner, inst, "2024-07-01")).json()).toEqual({
      positions: [
        { portfolioId: p1, quantity: "140" },
        { portfolioId: p2, quantity: "5" },
      ],
    });
    // A midnight-stamped buy on the ex-date is processed before the action (as the fold does).
    expect((await get(owner, inst, "2024-06-10")).json()).toEqual({
      positions: [
        { portfolioId: p1, quantity: "140" },
        { portfolioId: p2, quantity: "5" },
      ],
    });

    // Read-scoped PAT may call it; bad input is a 400.
    const patRes = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(owner),
      payload: { name: "read-asof", scope: "read" },
    });
    const pat = (patRes.json() as { token: string }).token;
    expect((await get(pat, inst, "2024-03-01")).statusCode).toBe(200);
    expect((await get(owner, inst, "not-a-date")).statusCode).toBe(400);
    expect((await get(owner, inst, "2023-02-29")).statusCode).toBe(400);
  });
});
