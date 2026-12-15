import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { eq } from "drizzle-orm";
import { transactions } from "@portfolio/db";
import {
  paginatedTransactionsResponseSchema,
  paginatedNetworthTransactionsResponseSchema,
} from "@portfolio/schema";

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

describe("transactions list — monthCounts", () => {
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

  async function createPortfolio(t: string, name: string, cashCounted = true) {
    const res = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name, baseCurrency: "EUR", cashCounted },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  async function postTx(
    t: string,
    portfolioId: string,
    payload: Record<string, unknown>,
    status?: "draft" | "archived",
  ) {
    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload,
    });
    expect(res.statusCode).toBe(201);
    const txId = res.json().id as string;
    if (status) {
      await app.db.update(transactions).set({ status }).where(eq(transactions.id, txId));
    }
    return txId;
  }

  it("returns full per-month counts across pages and honours filters on /portfolios/:id/transactions", async () => {
    const t = await token("month-counts-portfolio-user");
    const portfolioId = await createPortfolio(t, "Main");

    // 3 in 2026-11 (one draft, one archived, one normal) + 1 in 2026-10
    await postTx(t, portfolioId, {
      type: "interest",
      quantity: "0",
      price: "10",
      currency: "EUR",
      executedAt: "2026-11-20T00:00:00.000Z",
    });
    await postTx(
      t,
      portfolioId,
      {
        type: "interest",
        quantity: "0",
        price: "20",
        currency: "EUR",
        executedAt: "2026-11-15T00:00:00.000Z",
      },
      "draft",
    );
    await postTx(
      t,
      portfolioId,
      {
        type: "interest",
        quantity: "0",
        price: "30",
        currency: "EUR",
        executedAt: "2026-11-05T00:00:00.000Z",
      },
      "archived",
    );
    await postTx(t, portfolioId, {
      type: "interest",
      quantity: "0",
      price: "40",
      currency: "EUR",
      executedAt: "2026-10-10T00:00:00.000Z",
    });

    // Page 1 with pageSize=2: 2026-11 straddles the page boundary, yet monthCounts has all 3.
    const page1Res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/transactions?page=1&pageSize=2`,
      headers: auth(t),
    });
    expect(page1Res.statusCode).toBe(200);
    const page1 = paginatedTransactionsResponseSchema.parse(page1Res.json());
    expect(page1.rows).toHaveLength(2);
    expect(page1.total).toBe(4);
    expect(page1.monthCounts).toEqual({ "2026-11": 3, "2026-10": 1 });

    // status=draft narrows monthCounts to drafts only (same conditions as total).
    const draftRes = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/transactions?page=1&pageSize=25&status=draft`,
      headers: auth(t),
    });
    expect(draftRes.statusCode).toBe(200);
    const drafts = paginatedTransactionsResponseSchema.parse(draftRes.json());
    expect(drafts.total).toBe(1);
    expect(drafts.monthCounts).toEqual({ "2026-11": 1 });
  });

  it("returns monthCounts on /networth/transactions and {} when the user has no portfolios", async () => {
    const emptyUser = await token("month-counts-empty-user");
    const emptyRes = await app.inject({
      method: "GET",
      url: "/networth/transactions?page=1&pageSize=25",
      headers: auth(emptyUser),
    });
    expect(emptyRes.statusCode).toBe(200);
    const emptyBody = paginatedNetworthTransactionsResponseSchema.parse(emptyRes.json());
    expect(emptyBody.monthCounts).toEqual({});

    const t = await token("month-counts-networth-user");
    const p1 = await createPortfolio(t, "Cash In", true);
    const p2 = await createPortfolio(t, "Cash Out", false);

    // Cash-in portfolio deposit: visible & counted.
    await postTx(t, p1, {
      type: "deposit",
      quantity: "0",
      price: "100",
      currency: "EUR",
      executedAt: "2026-11-12T00:00:00.000Z",
    });
    // Cash-out portfolio confirmed deposit: hidden by cash boundary, not in total or monthCounts.
    await postTx(t, p2, {
      type: "deposit",
      quantity: "0",
      price: "200",
      currency: "EUR",
      executedAt: "2026-11-11T00:00:00.000Z",
    });
    // Cash-out portfolio draft deposit: stays visible so user can confirm/discard.
    await postTx(
      t,
      p2,
      {
        type: "deposit",
        quantity: "0",
        price: "50",
        currency: "EUR",
        executedAt: "2026-11-10T00:00:00.000Z",
      },
      "draft",
    );
    // Interest in 2026-09.
    await postTx(t, p2, {
      type: "interest",
      quantity: "0",
      price: "15",
      currency: "EUR",
      executedAt: "2026-09-01T00:00:00.000Z",
    });

    const res = await app.inject({
      method: "GET",
      url: "/networth/transactions?page=1&pageSize=2",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = paginatedNetworthTransactionsResponseSchema.parse(res.json());
    expect(body.rows).toHaveLength(2);
    expect(body.total).toBe(3);
    expect(body.monthCounts).toEqual({ "2026-11": 2, "2026-09": 1 });
  });
});
