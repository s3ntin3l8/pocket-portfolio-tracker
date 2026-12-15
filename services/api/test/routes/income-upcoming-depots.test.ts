import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT, exportJWK } from "jose";
import { dividendEvents, instruments } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;

let app: App;
let privateKey: CryptoKey;
let singleId: string;
let multiId: string;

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

function futureDate(daysAhead: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

describe("upcoming payment portfolioIds (#1461)", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    await exportJWK(kp.publicKey);
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });

    const [insSingle] = await app.db
      .insert(instruments)
      .values({
        symbol: "ONE1",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Single Depot Corp",
      })
      .returning();
    singleId = insSingle.id;

    const [insMulti] = await app.db
      .insert(instruments)
      .values({
        symbol: "TWO2",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Multi Depot Corp",
      })
      .returning();
    multiId = insMulti.id;

    const exDate = futureDate(30);
    await app.db.insert(dividendEvents).values([
      {
        instrumentId: singleId,
        exDate,
        payDate: exDate,
        amountPerShare: "1.25",
        currency: "EUR",
        status: "announced",
        source: "test",
      },
      {
        instrumentId: multiId,
        exDate,
        payDate: exDate,
        amountPerShare: "2.00",
        currency: "EUR",
        status: "announced",
        source: "test",
      },
    ]);
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("attributes upcoming payments to the depot(s) holding the instrument", async () => {
    const t = await token("income-upcoming-depots");
    await app.inject({ method: "GET", url: "/me", headers: auth(t) });

    const createPortfolio = async (name: string) => {
      const res = await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name, baseCurrency: "EUR" },
      });
      expect(res.statusCode).toBe(201);
      return res.json().id as string;
    };

    const depotA = await createPortfolio("Depot A");
    const depotB = await createPortfolio("Depot B");
    const depotSoldOut = await createPortfolio("Depot Sold");

    const postTx = async (portfolioId: string, payload: Record<string, unknown>) => {
      const res = await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload,
      });
      expect(res.statusCode).toBe(201);
    };

    // Single-depot instrument held only in Depot A.
    await postTx(depotA, {
      type: "buy",
      instrumentId: singleId,
      quantity: "10",
      price: "50",
      currency: "EUR",
      executedAt: "2025-01-10T00:00:00.000Z",
    });

    // Multi-depot instrument held in Depot A (10) and Depot B (5), sold out in Depot Sold.
    await postTx(depotA, {
      type: "buy",
      instrumentId: multiId,
      quantity: "10",
      price: "40",
      currency: "EUR",
      executedAt: "2025-01-10T00:00:00.000Z",
    });
    await postTx(depotB, {
      type: "buy",
      instrumentId: multiId,
      quantity: "5",
      price: "42",
      currency: "EUR",
      executedAt: "2025-02-10T00:00:00.000Z",
    });
    await postTx(depotSoldOut, {
      type: "buy",
      instrumentId: multiId,
      quantity: "4",
      price: "40",
      currency: "EUR",
      executedAt: "2025-01-10T00:00:00.000Z",
    });
    await postTx(depotSoldOut, {
      type: "sell",
      instrumentId: multiId,
      quantity: "4",
      price: "45",
      currency: "EUR",
      executedAt: "2025-03-10T00:00:00.000Z",
    });

    const nwRes = await app.inject({
      method: "GET",
      url: "/networth/income",
      headers: auth(t),
    });
    expect(nwRes.statusCode).toBe(200);
    const upcoming = nwRes.json().upcoming as {
      instrumentId: string;
      amount: string;
      quantity?: string;
      portfolioIds: string[];
    }[];

    const singleRows = upcoming.filter((u) => u.instrumentId === singleId);
    expect(singleRows).toHaveLength(1);
    expect(singleRows[0]!.portfolioIds).toEqual([depotA]);
    expect(singleRows[0]!.quantity).toBe("10");
    expect(Number(singleRows[0]!.amount)).toBe(12.5);

    // One combined row for the multi-depot instrument, naming both active depots only.
    const multiRows = upcoming.filter((u) => u.instrumentId === multiId);
    expect(multiRows).toHaveLength(1);
    expect(new Set(multiRows[0]!.portfolioIds)).toEqual(new Set([depotA, depotB]));
    expect(multiRows[0]!.portfolioIds).not.toContain(depotSoldOut);
    expect(multiRows[0]!.quantity).toBe("15");
    expect(Number(multiRows[0]!.amount)).toBe(30);

    // Per-portfolio income endpoint names only that depot.
    const pfARes = await app.inject({
      method: "GET",
      url: `/portfolios/${depotA}/income`,
      headers: auth(t),
    });
    expect(pfARes.statusCode).toBe(200);
    const pfAMulti = (pfARes.json().upcoming as typeof upcoming).filter(
      (u) => u.instrumentId === multiId,
    );
    expect(pfAMulti).toHaveLength(1);
    expect(pfAMulti[0]!.portfolioIds).toEqual([depotA]);
    expect(pfAMulti[0]!.quantity).toBe("10");
    expect(Number(pfAMulti[0]!.amount)).toBe(20);
  });
});
