import { describe, it, expect, expectTypeOf, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { fxRates, instruments, loans, transactions } from "@portfolio/db";
import { FixtureProvider, MarketDataService } from "@portfolio/market-data";
import type { GoldHoldingRow as ClientGoldHoldingRow } from "@portfolio/api-client";
import { buildApp } from "../../src/app.js";
import type { GoldHoldingRow } from "../../src/routes/transactions/gold.js";
import { closeDb } from "../../src/db/client.js";
import { overrideMarketData, invalidateMarketData } from "../../src/services/market-data.js";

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

async function createPortfolio(t: string, name: string): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name, baseCurrency: "idr", cashCounted: false },
  });
  return res.json().id as string;
}

// n1 paid (booked below), n2 unpaid and long past due → overdue, n3 far in the future.
const SCHEDULE = [
  {
    n: 1,
    dueDate: "2026-01-13",
    pokok: "1000",
    sewaModal: "100",
    angsuran: "1100",
    sisaPokok: "2000",
  },
  {
    n: 2,
    dueDate: "2026-02-13",
    pokok: "1000",
    sewaModal: "100",
    angsuran: "1100",
    sisaPokok: "1000",
  },
  {
    n: 3,
    dueDate: "2099-03-13",
    pokok: "1000",
    sewaModal: "100",
    angsuran: "1100",
    sisaPokok: "0",
  },
];

describe("gold report", () => {
  let owner: string;
  let ownerPf: string;
  let planInstrumentId: string;
  let loanId: string;

  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
    // 1 g = 1200 for the financed bar; the loose bar has no quote → valued at cost.
    overrideMarketData(
      new MarketDataService([
        new FixtureProvider({
          "G24:PLAN-1": "1200",
          BBCA: "9500",
          "G24:IDRBAR": "1200",
          "G24:USDBAR": "60",
        }),
      ]),
    );

    owner = await token("gold-owner");
    await app.inject({ method: "GET", url: "/me", headers: auth(owner) }); // upsert user
    ownerPf = await createPortfolio(owner, "Gold");

    const [plan, loose, equity] = await app.db
      .insert(instruments)
      .values([
        {
          symbol: "G24:PLAN-1",
          market: "GALERI24",
          assetClass: "gold",
          currency: "IDR",
          unit: "grams",
          name: "LM 3 Gram",
        },
        {
          symbol: "G24:LOOSE",
          market: "UBS",
          assetClass: "gold",
          currency: "IDR",
          unit: "grams",
          name: "UBS 2 Gram",
        },
        { symbol: "BBCA", market: "IDX", assetClass: "equity", currency: "IDR", name: "BCA" },
      ])
      .returning();
    planInstrumentId = plan.id;

    const [loan] = await app.db
      .insert(loans)
      .values({
        portfolioId: ownerPf,
        instrumentId: plan.id,
        contractNo: "PLAN-1",
        provider: "GALERI24",
        purchasePrice: "3500",
        downPayment: "500",
        principal: "3000",
        marginTotal: "300",
        tenorMonths: 3,
        monthlyInstallment: "1100",
        startDate: "2025-12-13",
        schedule: SCHEDULE,
        currency: "IDR",
      })
      .returning();
    loanId = loan.id;

    const base = { portfolioId: ownerPf, currency: "IDR", source: "manual" as const };
    await app.db.insert(transactions).values([
      {
        ...base,
        instrumentId: plan.id,
        type: "buy",
        quantity: "3",
        price: "1166.66",
        fees: "0.02",
        executedAt: new Date("2025-12-13T00:00:00Z"),
        loanId,
        externalId: "g1",
      },
      {
        ...base,
        instrumentId: null,
        type: "loan_drawdown",
        quantity: "0",
        price: "3000",
        fees: "0",
        executedAt: new Date("2025-12-13T00:00:00Z"),
        loanId,
        externalId: "g2",
      },
      {
        ...base,
        instrumentId: null,
        type: "loan_repayment",
        quantity: "0",
        price: "1000",
        fees: "100",
        executedAt: new Date("2026-01-13T00:00:00Z"),
        loanId,
        installmentN: 1,
        externalId: "g3",
      },
      {
        ...base,
        instrumentId: loose.id,
        type: "buy",
        quantity: "2",
        price: "1000",
        fees: "0",
        executedAt: new Date("2026-01-02T00:00:00Z"),
        externalId: "g4",
      },
      {
        ...base,
        instrumentId: equity.id,
        type: "buy",
        quantity: "10",
        price: "9000",
        fees: "0",
        executedAt: new Date("2026-01-03T00:00:00Z"),
        externalId: "g5",
      },
    ]);
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    invalidateMarketData();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("lists only gold holdings, valued at the buyback, with unpriced bars flagged at-cost", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${ownerPf}/gold`,
      headers: auth(owner),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.displayCurrency).toBe("IDR");
    expect(body.holdings).toHaveLength(2); // the BBCA equity is excluded
    const planned = body.holdings.find((h: { symbol: string }) => h.symbol === "G24:PLAN-1");
    expect(planned).toMatchObject({
      grams: "3",
      market: "GALERI24",
      pricePerGram: "1200",
      value: "3600",
      valuedAtCost: false,
      fxMissing: false,
    });
    const loose = body.holdings.find((h: { symbol: string }) => h.symbol === "G24:LOOSE");
    expect(loose).toMatchObject({ grams: "2", market: "UBS", valuedAtCost: true, priceAsOf: null });
    expect(Number.isFinite(Date.parse(planned.priceAsOf))).toBe(true);
    // Totals: grams count everything; value includes the at-cost bar at cost; the measured
    // gain covers only the priced bar (3600 − 3500).
    expect(body.totals.grams).toBe("5");
    expect(body.totals.value).toBe("5600");
    expect(Number(body.totals.unrealized)).toBeCloseTo(100, 6);
    expect(Number(body.totals.measuredCost)).toBeCloseTo(3500, 6);
  });

  it("reports each purchase plan's progress, next due date and outstanding principal", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${ownerPf}/gold`,
      headers: auth(owner),
    });
    const { plans, totals } = res.json();
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({
      loanId,
      instrumentId: planInstrumentId,
      portfolioId: ownerPf,
      contractNo: "PLAN-1",
      grams: "3",
      paidCount: 1,
      remainingCount: 2,
      paidPrincipal: "1000",
      paidMargin: "100",
      outstandingPrincipal: "2000",
      outstandingTotal: "2200",
      completed: false,
      value: "3600",
      nextDue: { n: 2, dueDate: "2026-02-13", amount: "1100", overdue: true },
    });
    expect(plans[0].schedule.map((r: { paid: boolean }) => r.paid)).toEqual([true, false, false]);
    expect(totals.outstandingByCurrency).toEqual({ IDR: "2000" });
    expect(totals.outstandingTotalByCurrency).toEqual({ IDR: "2200" });
    expect(totals.outstandingDisplay).toBe("2200");
  });

  it("aggregates across the user's portfolios on /networth/gold", async () => {
    const res = await app.inject({ method: "GET", url: "/networth/gold", headers: auth(owner) });
    expect(res.statusCode).toBe(200);
    expect(res.json().plans).toHaveLength(1);
    expect(res.json().totals.grams).toBe("5");
  });

  it("excludes a gold holding with no FX rate from every display-currency total (audit B2)", async () => {
    const fx = await token("gold-fx");
    await app.inject({ method: "GET", url: "/me", headers: auth(fx) });
    const pf = await createPortfolio(fx, "Mixed gold");
    const [idrBar, usdBar] = await app.db
      .insert(instruments)
      .values([
        {
          symbol: "G24:IDRBAR",
          market: "GALERI24",
          assetClass: "gold",
          currency: "IDR",
          unit: "grams",
          name: "IDR bar",
        },
        {
          symbol: "G24:USDBAR",
          market: "GALERI24",
          assetClass: "gold",
          currency: "USD",
          unit: "grams",
          name: "USD bar",
        },
      ])
      .returning();
    const base = { portfolioId: pf, source: "manual" as const, type: "buy" as const, fees: "0" };
    await app.db.insert(transactions).values([
      {
        ...base,
        instrumentId: idrBar.id,
        quantity: "2",
        price: "1000",
        currency: "IDR",
        executedAt: new Date("2026-01-02T00:00:00Z"),
        externalId: "fx1",
      },
      {
        ...base,
        instrumentId: usdBar.id,
        quantity: "3",
        price: "50",
        currency: "USD",
        executedAt: new Date("2026-01-03T00:00:00Z"),
        externalId: "fx2",
      },
    ]);

    const res = await app.inject({ method: "GET", url: "/networth/gold", headers: auth(fx) });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    const usd = body.holdings.find((h: { symbol: string }) => h.symbol === "G24:USDBAR");
    expect(usd).toMatchObject({ fxMissing: true, value: null, cost: null, grams: "3" });
    // The IDR bar alone: 2 g × 1,200 value on 2,000 cost. The USD bar's native-currency cost
    // (3 × 50) must not leak into any total, and its value was never converted 1:1.
    expect(body.totals.value).toBe("2400");
    expect(body.totals.cost).toBe("2000");
    expect(body.totals.measuredCost).toBe("2000");
    expect(Number(body.totals.unrealized)).toBeCloseTo(400, 6);
    expect(body.totals.grams).toBe("5"); // weight is weight, whatever the currency
    expect(body.fxMissingCurrencies).toEqual(["USD"]);
    expect(res.headers["x-fx-missing-currencies"]).toBe("USD");
  });

  it("converts outstandingTotalByCurrency into displayCurrency when FX exists and returns null + flags when missing", async () => {
    const planFx = await token("gold-plan-fx");
    await app.inject({ method: "GET", url: "/me", headers: auth(planFx) });
    const pf = await createPortfolio(planFx, "EUR plan depot");
    // Base currency EUR (so /portfolios/:id/gold uses EUR as displayCurrency), plan in XYZ (no rate).
    const eurRes = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(planFx),
      payload: { name: "EUR depot", baseCurrency: "EUR", cashCounted: false },
    });
    const eurPf = eurRes.json().id as string;
    const [bar] = await app.db
      .insert(instruments)
      .values({
        symbol: "G24:XYZBAR",
        market: "GALERI24",
        assetClass: "gold",
        currency: "IDR",
        unit: "grams",
        name: "XYZ bar",
      })
      .returning();

    // Seed a USD->EUR rate so we can test conversion separately from missing FX.
    await app.db
      .insert(fxRates)
      .values({
        base: "USD",
        quote: "EUR",
        rate: "0.9",
        date: new Date().toISOString().slice(0, 10),
      })
      .onConflictDoNothing();

    const [usdLoan] = await app.db
      .insert(loans)
      .values({
        portfolioId: eurPf,
        instrumentId: bar.id,
        currency: "USD",
        purchasePrice: "1200",
        downPayment: "200",
        principal: "1000",
        marginTotal: "100",
        tenorMonths: 1,
        monthlyInstallment: "1100",
        startDate: "2026-01-13",
        schedule: [
          { n: 1, dueDate: "2099-01-13", pokok: "1000", sewaModal: "100", angsuran: "1100" },
        ],
      })
      .returning();
    await app.db.insert(transactions).values({
      portfolioId: eurPf,
      instrumentId: null,
      loanId: usdLoan.id,
      source: "manual",
      type: "loan_drawdown",
      quantity: "0",
      price: "1000",
      fees: "0",
      currency: "USD",
      executedAt: new Date("2026-01-13T00:00:00Z"),
      externalId: "plan-fx-usd-drawdown",
    });

    const convertedRes = await app.inject({
      method: "GET",
      url: `/portfolios/${eurPf}/gold`,
      headers: auth(planFx),
    });
    expect(convertedRes.statusCode).toBe(200);
    expect(convertedRes.json().totals.outstandingTotalByCurrency).toEqual({ USD: "1100" });
    expect(Number(convertedRes.json().totals.outstandingDisplay)).toBeCloseTo(990, 6);

    // Add a second plan in an unrated currency ("XYZ"): outstandingDisplay must become null
    // and XYZ must be flagged in fxMissingCurrencies (never 1:1).
    const [xyzLoan] = await app.db
      .insert(loans)
      .values({
        portfolioId: pf,
        instrumentId: bar.id,
        currency: "XYZ",
        purchasePrice: "500",
        downPayment: "100",
        principal: "400",
        marginTotal: "40",
        tenorMonths: 1,
        monthlyInstallment: "440",
        startDate: "2026-01-13",
        schedule: [{ n: 1, dueDate: "2099-02-13", pokok: "400", sewaModal: "40", angsuran: "440" }],
      })
      .returning();
    await app.db.insert(transactions).values({
      portfolioId: pf,
      instrumentId: null,
      loanId: xyzLoan.id,
      source: "manual",
      type: "loan_drawdown",
      quantity: "0",
      price: "400",
      fees: "0",
      currency: "XYZ",
      executedAt: new Date("2026-01-13T00:00:00Z"),
      externalId: "plan-fx-xyz-drawdown",
    });

    const missingRes = await app.inject({
      method: "GET",
      url: `/portfolios/${pf}/gold`,
      headers: auth(planFx),
    });
    expect(missingRes.statusCode).toBe(200);
    expect(missingRes.json().totals.outstandingTotalByCurrency).toEqual({ XYZ: "440" });
    expect(missingRes.json().totals.outstandingDisplay).toBeNull();
    expect(missingRes.json().fxMissingCurrencies).toContain("XYZ");
    expect(missingRes.headers["x-fx-missing-currencies"]).toContain("XYZ");
  });

  it("scopes to the owner: another user gets 404 for the portfolio and an empty network report", async () => {
    const other = await token("gold-other");
    await app.inject({ method: "GET", url: "/me", headers: auth(other) });
    const direct = await app.inject({
      method: "GET",
      url: `/portfolios/${ownerPf}/gold`,
      headers: auth(other),
    });
    expect(direct.statusCode).toBe(404);
    const all = await app.inject({ method: "GET", url: "/networth/gold", headers: auth(other) });
    expect(all.statusCode).toBe(200);
    expect(all.json()).toMatchObject({ holdings: [], plans: [] });
  });

  it("404s on an unknown holder and requires authentication", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/networth/gold?holderId=00000000-0000-0000-0000-000000000000",
      headers: auth(owner),
    });
    expect(res.statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/networth/gold" })).statusCode).toBe(401);
  });
  it("keeps the purchase-price cost when no cost-basis preference is saved", async () => {
    const res = await app.inject({ method: "GET", url: "/networth/gold", headers: auth(owner) });
    expect(res.statusCode).toBe(200);
    const planned = res.json().holdings[0];
    expect(planned.symbol).toBe("G24:PLAN-1");
    // Buy leg cost only (3 × 1166.66 + 0.02 = 3500): the booked repayment's margin is not added.
    expect(Number(planned.cost)).toBeCloseTo(3500, 6);
  });

  it("values gold at total_paid when that cost-basis preference is saved", async () => {
    const put = await app.inject({
      method: "PUT",
      url: "/me/preferences",
      headers: auth(owner),
      payload: { costBasisMode: "total_paid" },
    });
    expect(put.statusCode).toBe(200);
    try {
      const goldRes = await app.inject({
        method: "GET",
        url: "/networth/gold",
        headers: auth(owner),
      });
      expect(goldRes.statusCode).toBe(200);
      const planned = goldRes.json().holdings[0];
      expect(planned.symbol).toBe("G24:PLAN-1");

      const summaryRes = await app.inject({
        method: "GET",
        url: `/portfolios/${ownerPf}/summary`,
        headers: auth(owner),
      });
      expect(summaryRes.statusCode).toBe(200);
      const summaryHolding = summaryRes
        .json()
        .holdings.find((h: { instrumentId: string }) => h.instrumentId === planInstrumentId);
      // The gold report's cost matches the portfolio summary's cost-basis display under the same
      // saved preference, and is higher than the purchase-price cost because of the paid margin.
      expect(planned.cost).toBe(summaryHolding.costBasisDisplay);
      expect(Number(planned.cost)).toBeCloseTo(3600, 6);

      const purchaseRes = await app.inject({
        method: "GET",
        url: "/networth/gold?costBasis=purchase_price",
        headers: auth(owner),
      });
      expect(purchaseRes.statusCode).toBe(200);
      const purchasePlanned = purchaseRes.json().holdings[0];
      expect(Number(purchasePlanned.cost)).toBeCloseTo(3500, 6);
      expect(planned.cost).not.toBe(purchasePlanned.cost);
    } finally {
      await app.inject({
        method: "PUT",
        url: "/me/preferences",
        headers: auth(owner),
        payload: { costBasisMode: "purchase_price" },
      });
    }
  });
});

describe("the api-client's gold row type", () => {
  // Compile-time (checked by `tsc`): the client's hand-maintained row must describe exactly what
  // the route serializes, so a nullable field on one side cannot drift on the other (the client
  // used to say `cost: string` after the route started sending null for a no-rate bar).
  it("has the same fields, with the same nullability, as the route's row", () => {
    expectTypeOf<keyof ClientGoldHoldingRow>().toEqualTypeOf<keyof GoldHoldingRow>();
    expectTypeOf<GoldHoldingRow>().toEqualTypeOf<ClientGoldHoldingRow>();
  });
});
