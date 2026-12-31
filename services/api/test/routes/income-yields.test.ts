import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { summarizePortfolio, type CoreTransaction } from "@portfolio/core";
import { instruments } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { buildIncomeStats } from "../../src/routes/transactions/income-helpers.js";

// The yields table needs a market value AND a cost. The filter that guarantees both is a type
// predicate, which TypeScript asserts but does not check: this pins the behaviour, so dropping
// the null-cost clause later cannot slip through as a type that still compiles.

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";

let app: Awaited<ReturnType<typeof buildApp>>;
let privateKey: CryptoKey;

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

describe("buildIncomeStats yields", () => {
  it("lists a holding with a market value and a cost, and leaves out one with no display cost", async () => {
    const mk = async (symbol: string) =>
      (
        await app.db
          .insert(instruments)
          .values({
            symbol,
            market: "XETRA",
            assetClass: "equity",
            currency: "EUR",
            name: symbol,
          })
          .returning()
      )[0]!;
    const withCost = await mk("YLD-COST");
    const noCost = await mk("YLD-NOCOST");

    const depotId = randomUUID();
    const recent = new Date(Date.now() - 30 * 86_400_000);
    const dividend = (instrumentId: string): CoreTransaction => ({
      id: instrumentId,
      instrumentId,
      type: "dividend",
      quantity: "0",
      price: "20",
      fees: "0",
      currency: "EUR",
      executedAt: recent,
    });
    // A real, complete summary (both holdings priced, value 1000 and cost 800 each), then one
    // holding's display cost nulled. A value without a cost is not reachable from the route today
    // (a no-rate holding has neither), which is exactly why the filter clause is easy to delete
    // unnoticed. Typed end to end: `costBasisDisplay` is nullable, so no cast is needed.
    const buy = (instrumentId: string): CoreTransaction => ({
      instrumentId,
      type: "buy",
      quantity: "10",
      price: "80",
      fees: "0",
      currency: "EUR",
      executedAt: new Date("2025-01-10T10:00:00.000Z"),
    });
    const priced = summarizePortfolio({
      transactions: [buy(withCost.id), buy(noCost.id)],
      prices: {
        [withCost.id]: { price: "100", currency: "EUR" },
        [noCost.id]: { price: "100", currency: "EUR" },
      },
      displayCurrency: "EUR",
      fx: (from, to) => (from === to ? "1" : null),
    });
    const summary = {
      ...priced,
      holdings: priced.holdings.map((h) =>
        h.instrumentId === noCost.id ? { ...h, costBasisDisplay: null } : h,
      ),
    };

    const stats = await buildIncomeStats(
      app,
      [dividend(withCost.id), dividend(noCost.id)],
      summary,
      "EUR",
      () => depotId,
    );

    expect(stats.yields.map((y) => y.instrumentId)).toEqual([withCost.id]);
    // 20 trailing / 1000 value, and 20 / 800 cost.
    expect(Number(stats.yields[0]!.yield)).toBeCloseTo(0.02, 10);
    expect(Number(stats.yields[0]!.yieldOnCost)).toBeCloseTo(0.025, 10);
  });

  it("counts a per-unit dividend at its net amount, matching the response's events", async () => {
    const token = await new SignJWT({ email: "yield-per-unit@example.com" })
      .setProtectedHeader({ alg: "ES256" })
      .setSubject("yield-per-unit")
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(privateKey);
    const headers = { authorization: `Bearer ${token}` };
    const [instrument] = await app.db
      .insert(instruments)
      .values({
        symbol: "YLD-UNIT",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "YLD-UNIT",
      })
      .returning();
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers,
        payload: { name: "Yield", baseCurrency: "EUR" },
      })
    ).json().id;
    const recent = new Date(Date.now() - 30 * 86_400_000).toISOString();
    for (const tx of [
      { type: "buy", quantity: "100", price: "80", executedAt: "2025-01-10T10:00:00.000Z" },
      { type: "dividend", quantity: "100", price: "0.50", executedAt: recent },
    ]) {
      const res = await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers,
        payload: { ...tx, instrumentId: instrument!.id, currency: "EUR" },
      });
      expect(res.statusCode).toBe(201);
    }

    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/income`,
      headers,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      events: { instrumentId: string; amount: string }[];
      yields: { instrumentId: string; trailingIncome: string }[];
    }>();
    // The single dividend is recent, so every event of the instrument is inside the trailing year.
    const fromEvents = body.events
      .filter((e) => e.instrumentId === instrument!.id)
      .reduce((sum, e) => sum + Number(e.amount), 0);
    expect(fromEvents).toBe(50);
    expect(body.yields[0]!.instrumentId).toBe(instrument!.id);
    expect(Number(body.yields[0]!.trailingIncome)).toBe(fromEvents);
  });

  it("accepts ?costBasis=total_paid on the portfolio income route", async () => {
    const token = await new SignJWT({ email: "yield-cost-basis@example.com" })
      .setProtectedHeader({ alg: "ES256" })
      .setSubject("yield-cost-basis")
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(privateKey);
    const headers = { authorization: `Bearer ${token}` };
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers,
        payload: { name: "Yield cost basis", baseCurrency: "EUR" },
      })
    ).json().id;

    const plain = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/income`,
      headers,
    });
    expect(plain.statusCode).toBe(200);
    const withMode = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/income?costBasis=total_paid`,
      headers,
    });
    expect(withMode.statusCode).toBe(200);
    expect(Object.keys(withMode.json()).sort()).toEqual(Object.keys(plain.json()).sort());
  });
});
