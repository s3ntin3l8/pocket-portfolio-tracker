import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { Decimal } from "decimal.js";
import { ibkrConnections, instruments, trConnections, transactions, users } from "@portfolio/db";
import { FixtureProvider, MarketDataService } from "@portfolio/market-data";
import { netWorthResponseSchema, portfolioSummaryResponseSchema } from "@portfolio/schema";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";

import { overrideMarketData, invalidateMarketData } from "../../src/services/market-data.js";

// A quote two days old: inside the stale-quote window, and not today, so the test tells the
// price's own date from the day the request is served.
const QUOTE_DAY = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);

// #1316: GET /networth returns, next to the merged holdings, every portfolio in scope with its
// own unmerged rows — the same per-depot summaries the merge consumes, nothing re-derived.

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

interface Row {
  instrumentId: string;
  marketValueDisplay: string | null;
  valuedAtCost?: boolean;
  valuedAtCostPartial?: boolean;
  instrument: { symbol: string } | null;
}
interface Depot {
  portfolioId: string;
  name: string;
  accountHolderId: string | null;
  country: string | null;
  cashCounted: boolean;
  netWorth: string;
  totalMarketValue: string;
  cashDisplay: Record<string, string>;
  idleCash: Record<string, string>;
  idleCashDisplay: Record<string, string>;
  lastUpdatedAt: string | null;
  holdings: Row[];
}

describe("GET /networth byPortfolio (#1316)", () => {
  let t: string;
  let holderA: string;
  let holderB: string;
  let pfA: string;
  let pfB: string;
  let shared: string;
  let unpriced: string;
  let otherUserPf: string;

  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
    // BYP_UNPRICED has no quote: valued at cost.
    overrideMarketData(
      new MarketDataService([
        new FixtureProvider({ BYP_SHARED: "12" }, `${QUOTE_DAY}T10:00:00.000Z`),
      ]),
    );

    t = await token("by-portfolio-user");
    await app.inject({ method: "GET", url: "/me", headers: auth(t) });
    await app.db
      .update(users)
      .set({ displayCurrency: "EUR" })
      .where(eq(users.authSub, "by-portfolio-user"));

    const holder = async (name: string, type: string) =>
      (
        await app.inject({
          method: "POST",
          url: "/account-holders",
          headers: auth(t),
          payload: { name, type, birthYear: type === "child" ? 2020 : null },
        })
      ).json().id as string;
    holderA = await holder("Holder A", "self");
    holderB = await holder("Holder B", "child");

    const portfolio = async (
      tok: string,
      payload: { name: string; cashCounted: boolean; accountHolderId?: string; country?: string },
    ) => {
      const res = await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(tok),
        payload: { baseCurrency: "EUR", ...payload },
      });
      expect(res.statusCode).toBe(201);
      return res.json().id as string;
    };
    pfA = await portfolio(t, {
      name: "Depot A",
      cashCounted: true,
      accountHolderId: holderA,
      country: "DE",
    });
    pfB = await portfolio(t, { name: "Depot B", cashCounted: false, accountHolderId: holderB });

    const [s] = await app.db
      .insert(instruments)
      .values({
        symbol: "BYP_SHARED",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Shared",
      })
      .returning();
    const [u] = await app.db
      .insert(instruments)
      .values({
        symbol: "BYP_UNPRICED",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Unpriced",
      })
      .returning();
    shared = s!.id;
    unpriced = u!.id;

    const post = async (tok: string, pf: string, payload: Record<string, unknown>) => {
      const res = await app.inject({
        method: "POST",
        url: `/portfolios/${pf}/transactions`,
        headers: auth(tok),
        payload: { currency: "EUR", executedAt: "2025-02-01T00:00:00.000Z", ...payload },
      });
      expect(res.statusCode).toBe(201);
    };
    await post(t, pfA, { type: "deposit", quantity: "0", price: "500" });
    await post(t, pfA, { type: "buy", instrumentId: shared, quantity: "10", price: "10" });
    await post(t, pfA, { type: "buy", instrumentId: unpriced, quantity: "2", price: "50" });
    await post(t, pfB, { type: "buy", instrumentId: shared, quantity: "5", price: "8" });

    // Another user holding the same instrument must never appear.
    const other = await token("by-portfolio-other");
    await app.inject({ method: "GET", url: "/me", headers: auth(other) });
    otherUserPf = await portfolio(other, { name: "Not yours", cashCounted: false });
    await post(other, otherUserPf, {
      type: "buy",
      instrumentId: shared,
      quantity: "1",
      price: "10",
    });
  });

  afterAll(async () => {
    invalidateMarketData();
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  const getNetworth = async (headers: Record<string, string>, query = "") => {
    const res = await app.inject({ method: "GET", url: `/networth${query}`, headers });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    netWorthResponseSchema.parse(body);
    return body as {
      netWorth: string;
      totalMarketValue: string;
      idleCash: Record<string, string>;
      idleCashDisplay: Record<string, string>;
      gain: {
        boundary: string;
        value: string;
        costOfOpen: string;
        netContributed: string;
        unrealized: string;
        realized: string;
        income: string;
      };
      holdings: Row[];
      byPortfolio: Depot[];
    };
  };

  it("lists each depot once, with its own rows, beside the unchanged merged holdings", async () => {
    const body = await getNetworth(auth(t));
    // Ordered by name (then id), stable across requests: "Depot A" before "Depot B".
    expect(body.byPortfolio.map((d) => d.portfolioId)).toEqual([pfA, pfB]);
    expect(body.byPortfolio.some((d) => d.portfolioId === otherUserPf)).toBe(false);

    const depot = (id: string) => body.byPortfolio.find((d) => d.portfolioId === id)!;
    const a = depot(pfA);
    const b = depot(pfB);
    expect(a).toMatchObject({
      name: "Depot A",
      accountHolderId: holderA,
      country: "DE",
      cashCounted: true,
    });
    expect(b).toMatchObject({
      name: "Depot B",
      accountHolderId: holderB,
      country: null,
      cashCounted: false,
    });

    // The shared instrument: once merged, once in each depot; the depots sum to the merge.
    const merged = body.holdings.filter((h) => h.instrumentId === shared);
    expect(merged).toHaveLength(1);
    const rowA = a.holdings.filter((h) => h.instrumentId === shared);
    const rowB = b.holdings.filter((h) => h.instrumentId === shared);
    expect(rowA).toHaveLength(1);
    expect(rowB).toHaveLength(1);
    expect(rowA[0]!.marketValueDisplay).toBe("120"); // 10 × 12
    expect(rowB[0]!.marketValueDisplay).toBe("60"); // 5 × 12
    expect(
      new Decimal(rowA[0]!.marketValueDisplay!).add(rowB[0]!.marketValueDisplay!).toString(),
    ).toBe(merged[0]!.marketValueDisplay);
    // Instrument meta and sparkline live on the merged row only; depot rows join on instrumentId.
    expect(merged[0]!.instrument?.symbol).toBe("BYP_SHARED");
    for (const d of body.byPortfolio) {
      for (const h of d.holdings) {
        expect(h).not.toHaveProperty("instrument");
        expect(h).not.toHaveProperty("sparkline");
      }
    }

    // Flags pass through per depot; valuedAtCostPartial never appears on a depot row.
    const atCost = a.holdings.find((h) => h.instrumentId === unpriced)!;
    expect(atCost.valuedAtCost).toBe(true);
    expect(atCost.marketValueDisplay).toBe("100");
    expect(b.holdings.some((h) => h.instrumentId === unpriced)).toBe(false);
    for (const d of body.byPortfolio) {
      for (const h of d.holdings) expect(h).not.toHaveProperty("valuedAtCostPartial");
    }

    // Each depot's own totals and cash: A counts its cash (500 − 100 − 100 = 300), B does not.
    expect(a.totalMarketValue).toBe("220");
    expect(a.cashDisplay).toEqual({ EUR: "300" });
    expect(a.netWorth).toBe("520");
    expect(b.totalMarketValue).toBe("60");
    expect(b.netWorth).toBe("60");
    expect(new Decimal(a.netWorth).add(b.netWorth).toString()).toBe(body.netWorth);
  });

  it("/portfolios/:id/summary dates a market price and leaves a row valued at cost undated", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${pfA}/summary`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    portfolioSummaryResponseSchema.parse(res.json());
    const rows = res.json().holdings as (Row & { priceAsOf?: string | null })[];
    const priced = rows.find((h) => h.instrumentId === shared)!;
    expect(priced.priceAsOf).toBe(QUOTE_DAY);
    const atCost = rows.find((h) => h.instrumentId === unpriced)!;
    expect(atCost.valuedAtCost).toBe(true);
    expect(atCost.priceAsOf).toBeNull();
  });

  it("?holderId= scopes byPortfolio to that holder's depots", async () => {
    const body = await getNetworth(auth(t), `?holderId=${holderB}`);
    expect(body.byPortfolio.map((d) => d.portfolioId)).toEqual([pfB]);
    expect(body.netWorth).toBe(body.byPortfolio[0]!.netWorth);
  });

  it("a repeat (cached valuation) and a read-scoped token get the same byPortfolio", async () => {
    const first = await getNetworth(auth(t));
    const again = await getNetworth(auth(t));
    expect(again.byPortfolio).toEqual(first.byPortfolio);
    // The merged rows were not changed by building the per-depot ones from the same summaries.
    expect(again.holdings).toEqual(first.holdings);

    const pat = await app.inject({
      method: "POST",
      url: "/me/tokens",
      headers: auth(t),
      payload: { name: "by-portfolio-read", scope: "read" },
    });
    expect(pat.statusCode).toBe(201);
    const ro = await getNetworth(auth((pat.json() as { token: string }).token));
    const shape = (d: Depot) => ({ ...d, holdings: d.holdings.map((h) => h.instrumentId).sort() });
    expect(ro.byPortfolio.map(shape)).toEqual(first.byPortfolio.map(shape));
  });

  describe("lastUpdatedAt (#1373)", () => {
    const BOUGHT = "2025-02-01T00:00:00.000Z"; // the date of every transaction above
    let userId: string;
    let pfEmpty: string;

    beforeAll(async () => {
      const [u] = await app.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.authSub, "by-portfolio-user"));
      userId = u!.id;
      const res = await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { baseCurrency: "EUR", name: "Depot C", cashCounted: false },
      });
      pfEmpty = res.json().id as string;
    });

    /** `/networth`'s value per depot, checked against each depot's own summary. */
    const read = async () => {
      const body = await getNetworth(auth(t));
      expect(body).not.toHaveProperty("lastUpdatedAt");
      const out: Record<string, string | null> = {};
      for (const d of body.byPortfolio) {
        const res = await app.inject({
          method: "GET",
          url: `/portfolios/${d.portfolioId}/summary`,
          headers: auth(t),
        });
        expect(res.statusCode).toBe(200);
        expect(portfolioSummaryResponseSchema.parse(res.json()).lastUpdatedAt).toBe(
          d.lastUpdatedAt,
        );
        out[d.portfolioId] = d.lastUpdatedAt;
      }
      return out;
    };

    const addTx = async (
      portfolioId: string,
      executedAt: string,
      status: "normal" | "draft" | "archived" | "cash_neutral",
    ) => {
      await app.db.insert(transactions).values({
        portfolioId,
        type: "deposit",
        quantity: "0",
        price: "1",
        currency: "EUR",
        executedAt: new Date(executedAt),
        source: "manual",
        status,
      });
    };

    it("is each depot's newest confirmed transaction date, null with nothing", async () => {
      // Fixed dates, so the request time cannot be what is returned.
      expect(await read()).toEqual({ [pfA]: BOUGHT, [pfB]: BOUGHT, [pfEmpty]: null });
      await addTx(pfB, "2025-03-05T00:00:00.000Z", "cash_neutral");
      expect(await read()).toEqual({
        [pfA]: BOUGHT,
        [pfB]: "2025-03-05T00:00:00.000Z",
        [pfEmpty]: null,
      });
    });

    it("ignores draft, archived and future-dated rows", async () => {
      await addTx(pfA, "2025-06-01T00:00:00.000Z", "draft");
      await addTx(pfA, "2025-06-02T00:00:00.000Z", "archived");
      await addTx(pfA, "2999-01-01T00:00:00.000Z", "normal");
      await addTx(pfEmpty, "2025-06-01T00:00:00.000Z", "draft");
      const got = await read();
      expect(got[pfA]).toBe(BOUGHT);
      expect(got[pfEmpty]).toBeNull();
    });

    it("lets a later broker sync (TR or IBKR) win, and keeps the later transaction", async () => {
      await app.db.insert(trConnections).values({
        userId,
        portfolioId: pfA,
        phoneEnc: "x",
        pinEnc: "x",
        lastSyncAt: new Date("2025-07-01T08:00:00.000Z"),
      });
      await app.db.insert(ibkrConnections).values({
        userId,
        portfolioId: pfEmpty,
        tokenEnc: "x",
        queryId: "1",
        lastSyncAt: new Date("2025-08-01T08:00:00.000Z"),
      });
      const got = await read();
      expect(got[pfA]).toBe("2025-07-01T08:00:00.000Z");
      expect(got[pfEmpty]).toBe("2025-08-01T08:00:00.000Z");

      // A sync older than the latest transaction does not move the date back.
      await app.db
        .update(ibkrConnections)
        .set({ portfolioId: pfB, lastSyncAt: new Date("2024-01-01T00:00:00.000Z") })
        .where(eq(ibkrConnections.userId, userId));
      const after = await read();
      expect(after[pfB]).toBe("2025-03-05T00:00:00.000Z");
      expect(after[pfEmpty]).toBeNull();
    });
  });

  describe("idle cash (#1673)", () => {
    let t2: string;
    let idlePf: string;
    let buysOnlyPf: string;
    let insidePf: string;
    let fxPf: string;

    beforeAll(async () => {
      t2 = await token("idle-cash-user");
      await app.inject({ method: "GET", url: "/me", headers: auth(t2) });
      await app.db
        .update(users)
        .set({ displayCurrency: "EUR" })
        .where(eq(users.authSub, "idle-cash-user"));

      const mk = async (name: string, cashCounted: boolean) => {
        const res = await app.inject({
          method: "POST",
          url: "/portfolios",
          headers: auth(t2),
          payload: { baseCurrency: "EUR", name, cashCounted },
        });
        expect(res.statusCode).toBe(201);
        return res.json().id as string;
      };
      idlePf = await mk("Idle Out", false);
      buysOnlyPf = await mk("Buys Only", false);
      insidePf = await mk("Inside", true);
      fxPf = await mk("Idle No FX", false);

      const post = async (pf: string, payload: Record<string, unknown>) => {
        const res = await app.inject({
          method: "POST",
          url: `/portfolios/${pf}/transactions`,
          headers: auth(t2),
          payload: { currency: "EUR", executedAt: "2025-02-01T00:00:00.000Z", ...payload },
        });
        expect(res.statusCode).toBe(201);
      };
      // Outside the boundary, with an explicit deposit: 500 − 100 invested = 400 idle.
      await post(idlePf, { type: "deposit", quantity: "0", price: "500" });
      await post(idlePf, { type: "buy", instrumentId: shared, quantity: "10", price: "10" });
      // Outside, buys only: no cash-account movement → no idle cash (no phantom balance).
      await post(buysOnlyPf, { type: "buy", instrumentId: shared, quantity: "2", price: "10" });
      // Inside the boundary: its cash is counted, never idle.
      await post(insidePf, { type: "deposit", quantity: "0", price: "500" });
      await post(insidePf, { type: "buy", instrumentId: shared, quantity: "5", price: "10" });
      // Outside with cash in a currency that has no FX rate into EUR.
      await post(fxPf, { type: "deposit", quantity: "0", price: "100", currency: "USD" });
    });

    it("reports idle cash on /networth byPortfolio and on the summary, without changing any total", async () => {
      const body = await getNetworth(auth(t2));
      const depot = (id: string) => body.byPortfolio.find((d) => d.portfolioId === id)!;

      expect(depot(idlePf)).toMatchObject({
        cashCounted: false,
        cashDisplay: {},
        idleCash: { EUR: "400" },
        idleCashDisplay: { EUR: "400" },
        netWorth: "120",
        totalMarketValue: "120",
      });
      // Buys-only (no deposit/withdrawal) and cash-inside depots report no idle cash.
      expect(depot(buysOnlyPf)).toMatchObject({
        cashCounted: false,
        idleCash: {},
        idleCashDisplay: {},
        netWorth: "24",
        totalMarketValue: "24",
      });
      expect(depot(insidePf)).toMatchObject({
        cashCounted: true,
        cashDisplay: { EUR: "450" },
        idleCash: {},
        idleCashDisplay: {},
        netWorth: "510",
        totalMarketValue: "60",
      });

      // Idle cash stays out of the aggregate and out of every gain/contribution figure:
      // securities 120 + 24 + 60 = 204, inside cash 450, net worth 654.
      expect(body.idleCash).toEqual({});
      expect(body.idleCashDisplay).toEqual({});
      expect(body.totalMarketValue).toBe("204");
      expect(body.netWorth).toBe("654");
      expect(body.gain).toMatchObject({
        boundary: "mixed",
        value: "654",
        costOfOpen: "170",
        netContributed: "620",
        unrealized: "34",
        realized: "0",
        income: "0",
      });

      const summaryRes = await app.inject({
        method: "GET",
        url: `/portfolios/${idlePf}/summary`,
        headers: auth(t2),
      });
      expect(summaryRes.statusCode).toBe(200);
      const summary = portfolioSummaryResponseSchema.parse(summaryRes.json());
      expect(summary).toMatchObject({
        cashTracked: false,
        cash: {},
        cashDisplay: {},
        idleCash: { EUR: "400" },
        idleCashDisplay: { EUR: "400" },
        netWorth: "120",
        totalMarketValue: "120",
        gain: {
          boundary: "outside",
          value: "120",
          costOfOpen: "100",
          netContributed: "100",
          unrealized: "20",
          realized: "0",
          income: "0",
        },
      });

      const contribRes = await app.inject({
        method: "GET",
        url: `/portfolios/${idlePf}/contributions`,
        headers: auth(t2),
      });
      expect(contribRes.statusCode).toBe(200);
      expect(contribRes.json().netContributed).toBe("100");

      // A summary of a buys-only or cash-inside depot carries empty idle maps.
      for (const id of [buysOnlyPf, insidePf]) {
        const res = await app.inject({
          method: "GET",
          url: `/portfolios/${id}/summary`,
          headers: auth(t2),
        });
        expect(res.statusCode).toBe(200);
        expect(portfolioSummaryResponseSchema.parse(res.json())).toMatchObject({
          idleCash: {},
          idleCashDisplay: {},
        });
      }
    });

    it("leaves an unrated idle currency out of idleCashDisplay and reports it as missing FX", async () => {
      const bodyRes = await app.inject({ method: "GET", url: "/networth", headers: auth(t2) });
      expect(bodyRes.statusCode).toBe(200);
      const body = bodyRes.json();
      netWorthResponseSchema.parse(body);
      expect(body.fxMissingCurrencies).toContain("USD");
      expect(bodyRes.headers["x-fx-missing-currencies"]).toContain("USD");
      const fx = body.byPortfolio.find(
        (d: { portfolioId: string }) => d.portfolioId === fxPf,
      ) as Depot;
      expect(fx.idleCash).toEqual({ USD: "100" });
      expect(fx.idleCashDisplay).toEqual({});
      expect(fx.netWorth).toBe("0");

      const summaryRes = await app.inject({
        method: "GET",
        url: `/portfolios/${fxPf}/summary`,
        headers: auth(t2),
      });
      expect(summaryRes.statusCode).toBe(200);
      const summary = portfolioSummaryResponseSchema.parse(summaryRes.json());
      expect(summary).toMatchObject({
        idleCash: { USD: "100" },
        idleCashDisplay: {},
        netWorth: "0",
      });
      expect(summary.fxMissingCurrencies).toContain("USD");
      expect(summaryRes.headers["x-fx-missing-currencies"]).toContain("USD");
    });
  });
});
