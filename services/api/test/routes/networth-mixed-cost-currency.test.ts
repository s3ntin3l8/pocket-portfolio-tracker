import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { instruments } from "@portfolio/db";
import { netWorthResponseSchema } from "@portfolio/schema";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

// #1302: two depots buy one instrument in different currencies; the merged row must not claim
// one cost currency, while each depot row keeps its own.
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

interface Row {
  instrumentId: string;
  costCurrency: string | null;
  costCurrencyMixed?: boolean;
}

describe("GET /networth with mixed cost currencies (#1302)", () => {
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

  it("flags the merged row and keeps each depot's own cost currency", async () => {
    const h = { authorization: `Bearer ${await token("mixed-cost-user")}` };
    await app.inject({ method: "GET", url: "/me", headers: h });
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "MIXCC",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Mixed cost",
      })
      .returning();
    const mkDepot = async (name: string) =>
      (
        await app.inject({
          method: "POST",
          url: "/portfolios",
          headers: h,
          payload: { name, baseCurrency: "EUR", cashCounted: false },
        })
      ).json().id as string;
    const pfEur = await mkDepot("Depot EUR");
    const pfUsd = await mkDepot("Depot USD");
    const buy = async (pf: string, currency: string) => {
      const res = await app.inject({
        method: "POST",
        url: `/portfolios/${pf}/transactions`,
        headers: h,
        payload: {
          type: "buy",
          instrumentId: inst!.id,
          quantity: "10",
          price: "10",
          currency,
          executedAt: "2025-02-01T00:00:00.000Z",
        },
      });
      expect(res.statusCode).toBe(201);
    };
    await buy(pfEur, "EUR");
    await buy(pfUsd, "USD");

    const res = await app.inject({ method: "GET", url: "/networth", headers: h });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      holdings: Row[];
      byPortfolio: { portfolioId: string; holdings: Row[] }[];
    };
    netWorthResponseSchema.parse(body);

    const merged = body.holdings.find((r) => r.instrumentId === inst!.id)!;
    expect(merged.costCurrencyMixed).toBe(true);
    expect(merged.costCurrency).toBeNull();

    const depot = (id: string) => body.byPortfolio.find((d) => d.portfolioId === id)!.holdings[0]!;
    expect(depot(pfEur).costCurrency).toBe("EUR");
    expect(depot(pfUsd).costCurrency).toBe("USD");
    expect(depot(pfEur)).not.toHaveProperty("costCurrencyMixed");
    expect(depot(pfUsd)).not.toHaveProperty("costCurrencyMixed");
  });
});
