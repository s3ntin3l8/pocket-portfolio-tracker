import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { instruments, transactions, users } from "@portfolio/db";
import { taxYearSummaryResponseSchema } from "@portfolio/schema";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

// GET /networth/tax/summary — the route's edges. The figures themselves are pinned by the
// de-tax-summary golden ledgers (test/integrity/ledgers/de-tax-summary.ts).

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;

async function token(sub: string) {
  const t = await jwt(sub);
  // Shown in EUR, so the EUR allowance and transactions need no rate.
  await app.inject({ method: "GET", url: "/me", headers: auth(t) });
  await app.db.update(users).set({ displayCurrency: "EUR" }).where(eq(users.authSub, sub));
  return t;
}

async function jwt(sub: string) {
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

async function holderWithDepot(t: string, name: string) {
  const h = await app.inject({
    method: "POST",
    url: "/account-holders",
    headers: auth(t),
    payload: { name, type: "self", taxAllowanceAnnual: "1000" },
  });
  expect(h.statusCode).toBe(201);
  const holderId = h.json().id as string;
  const p = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: {
      name: `${name} depot`,
      baseCurrency: "EUR",
      accountHolderId: holderId,
      taxAllowanceAnnual: "1000",
    },
  });
  expect(p.statusCode).toBe(201);
  const portfolioId = p.json().id as string;
  const tx = await app.inject({
    method: "POST",
    url: `/portfolios/${portfolioId}/transactions`,
    headers: auth(t),
    payload: {
      type: "interest",
      quantity: "0",
      price: "1500",
      currency: "EUR",
      executedAt: "2025-06-01T00:00:00.000Z",
    },
  });
  expect(tx.statusCode).toBe(201);
  return { holderId, portfolioId };
}

describe("GET /networth/tax/summary", () => {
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
    const res = await app.inject({ method: "GET", url: "/networth/tax/summary" });
    expect(res.statusCode).toBe(401);
  });

  it("returns one entry per holder, filters by holderId, and carries no holder name", async () => {
    const t = await token("tax-summary-holders");
    const a = await holderWithDepot(t, "Alpha");
    await holderWithDepot(t, "Beta");
    const all = await app.inject({
      method: "GET",
      url: "/networth/tax/summary?year=2025",
      headers: auth(t),
    });
    expect(all.statusCode).toBe(200);
    const body = taxYearSummaryResponseSchema.parse(all.json());
    expect(body).toHaveLength(2);
    expect(JSON.stringify(body)).not.toMatch(/Alpha|Beta/);

    const one = await app.inject({
      method: "GET",
      url: `/networth/tax/summary?year=2025&holderId=${a.holderId}`,
      headers: auth(t),
    });
    const [entry] = taxYearSummaryResponseSchema.parse(one.json());
    expect(entry!.holder.id).toBe(a.holderId);
    if (entry!.regime !== "DE") throw new Error("expected DE");
    // 1,500 of interest, allowance 1,000: excess 500 at 26.375% = 131.875 → 131.88.
    expect(entry.summary.income.interest).toBe("1500.00");
    expect(entry.allowanceUsage.estimatedTax).toBe("131.88");
    expect(entry.summary.estimatedTax.total).toBe("131.88");
    expect(entry.distribution.depots.map((d) => d.portfolioId)).toEqual([a.portfolioId]);
    // No harvest suggestions: the summary route is the figures for a past year.
    expect("harvestSuggestions" in entry).toBe(false);
  });

  it("does not count an Indonesian sales tax as German tax withheld", async () => {
    const t = await token("tax-summary-idx-sale");
    const { holderId, portfolioId } = await holderWithDepot(t, "Idx");
    const [idx] = await app.db
      .insert(instruments)
      .values({
        symbol: "TYS-IDXSALE",
        market: "IDX",
        assetClass: "equity",
        currency: "EUR",
        name: "IDX share",
      })
      .returning();
    await app.db.insert(transactions).values([
      {
        portfolioId,
        instrumentId: idx!.id,
        type: "buy",
        quantity: "10",
        price: "100",
        currency: "EUR",
        executedAt: new Date("2025-02-01"),
      },
      {
        portfolioId,
        instrumentId: idx!.id,
        type: "sell",
        quantity: "10",
        price: "100",
        tax: "1",
        currency: "EUR",
        executedAt: new Date("2025-03-01"),
      },
    ]);
    const res = await app.inject({
      method: "GET",
      url: `/networth/tax/summary?year=2025&holderId=${holderId}`,
      headers: auth(t),
    });
    const [entry] = taxYearSummaryResponseSchema.parse(res.json());
    if (entry!.regime !== "DE") throw new Error("expected DE");
    // The 0.1% levy (1.00) is withheld but not German tax.
    expect(entry.summary.withheld.notItemised).toBe("1.00");
    expect(entry.summary.withheldVsEstimated.germanTaxWithheld).toBe("0.00");
    expect(entry.summary.withheldVsEstimated.includesNotItemised).toBe(false);
  });

  it("404s on another user's holder", async () => {
    const owner = await token("tax-summary-owner");
    const { holderId } = await holderWithDepot(owner, "Owner");
    const other = await token("tax-summary-other");
    const res = await app.inject({
      method: "GET",
      url: `/networth/tax/summary?holderId=${holderId}`,
      headers: auth(other),
    });
    expect(res.statusCode).toBe(404);
  });

  it("says the summary is unavailable under the Indonesian regime", async () => {
    const t = await token("tax-summary-id");
    const { holderId } = await holderWithDepot(t, "Indo");
    const pref = await app.inject({
      method: "PUT",
      url: "/me/preferences",
      headers: auth(t),
      payload: { taxRegime: "ID" },
    });
    expect(pref.statusCode).toBe(200);
    const res = await app.inject({
      method: "GET",
      url: "/networth/tax/summary?year=2025",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const [entry] = taxYearSummaryResponseSchema.parse(res.json());
    expect(entry).toMatchObject({
      regime: "ID",
      holder: { id: holderId },
      summary: null,
      summaryUnavailable: "regime_not_de",
    });
  });

  it("leaves another depot's tax figures unchanged by a merger", async () => {
    const t = await token("tax-summary-merger");
    const a = await holderWithDepot(t, "MergeA");
    const b = await holderWithDepot(t, "MergeB");
    const [from, to] = await app.db
      .insert(instruments)
      .values(
        ["TYS-MRGX", "TYS-MRGY"].map((symbol) => ({
          symbol,
          market: "XETRA",
          assetClass: "equity" as const,
          currency: "EUR",
          name: symbol,
        })),
      )
      .returning();
    for (const depot of [a, b]) {
      const buy = await app.inject({
        method: "POST",
        url: `/portfolios/${depot.portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "buy",
          instrumentId: from!.id,
          quantity: "10",
          price: "100",
          currency: "EUR",
          executedAt: "2025-01-02T00:00:00.000Z",
        },
      });
      expect(buy.statusCode).toBe(201);
    }
    const summaryOfB = async () => {
      const res = await app.inject({
        method: "GET",
        url: `/networth/tax/summary?year=2025&holderId=${b.holderId}`,
        headers: auth(t),
      });
      expect(res.statusCode).toBe(200);
      return res.json();
    };
    const before = await summaryOfB();

    const merger = await app.inject({
      method: "POST",
      url: `/portfolios/${a.portfolioId}/mergers`,
      headers: auth(t),
      payload: {
        fromInstrumentId: from!.id,
        toInstrumentId: to!.id,
        outQty: "10",
        inQty: "5",
        executedAt: "2025-07-01T00:00:00.000Z",
        taxable: true,
        marketValue: "5000",
      },
    });
    expect(merger.statusCode).toBe(201);

    expect(await summaryOfB()).toEqual(before);
  });
});
