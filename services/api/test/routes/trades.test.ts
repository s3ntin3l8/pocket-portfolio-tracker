import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { instruments } from "@portfolio/db";
import { FixtureProvider, MarketDataService } from "@portfolio/market-data";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { overrideMarketData, invalidateMarketData } from "../../src/services/market-data.js";
import { loadLedger } from "../integrity/ledger.js";
import { financedSaleLedger } from "../integrity/ledgers/financed-sale.js";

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
  return res.json().id as string;
}

async function postTx(t: string, portfolioId: string, payload: Record<string, unknown>) {
  const res = await app.inject({
    method: "POST",
    url: `/portfolios/${portfolioId}/transactions`,
    headers: auth(t),
    payload,
  });
  expect(res.statusCode).toBe(201);
}

describe("trade log", () => {
  let pf: string;
  let tlkm: string;
  let bbca: string;

  afterEach(() => {
    vi.useRealTimers();
  });

  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
    overrideMarketData(new MarketDataService([new FixtureProvider({ BBCA: "9500" })]));

    const t = await token("trader");
    await app.inject({ method: "GET", url: "/me", headers: auth(t) }); // upsert user
    await app.inject({
      method: "PATCH",
      url: "/me",
      headers: auth(t),
      payload: { displayCurrency: "EUR" },
    }); // EUR books shown in EUR: no FX rate needed (missing rates are no longer 1:1, audit B2)
    pf = await createPortfolio(t, "Trades");

    [tlkm] = (
      await app.db
        .insert(instruments)
        .values({
          symbol: "TLKM",
          market: "XETRA",
          assetClass: "equity",
          currency: "EUR",
          name: "Telkom",
        })
        .returning()
    ).map((i) => i.id);
    [bbca] = (
      await app.db
        .insert(instruments)
        .values({
          symbol: "BBCA",
          market: "XETRA",
          assetClass: "equity",
          currency: "EUR",
          name: "BCA",
        })
        .returning()
    ).map((i) => i.id);

    // A: closed round-trip (bought, fully sold) → realized 300.
    await postTx(t, pf, {
      type: "buy",
      instrumentId: tlkm,
      quantity: "10",
      price: "100",
      currency: "EUR",
      executedAt: "2021-01-01T00:00:00.000Z",
    });
    await postTx(t, pf, {
      type: "sell",
      instrumentId: tlkm,
      quantity: "10",
      price: "130",
      currency: "EUR",
      executedAt: "2021-06-01T00:00:00.000Z",
    });
    // B: open position with an in-window dividend (priced 9500 by the fixture).
    await postTx(t, pf, {
      type: "buy",
      instrumentId: bbca,
      quantity: "5",
      price: "9000",
      currency: "EUR",
      executedAt: "2021-02-01T00:00:00.000Z",
    });
    await postTx(t, pf, {
      type: "dividend",
      instrumentId: bbca,
      quantity: "0",
      price: "100",
      tax: "20",
      currency: "EUR",
      executedAt: "2021-07-01T00:00:00.000Z",
    });
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    invalidateMarketData();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("reports realized gain net of financing and includes it in closed invested cost", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(financedSaleLedger.asOf) });
    const { headers, portfolioIds } = await loadLedger(app, token, financedSaleLedger);
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioIds.full}/trades?costBasis=total_paid`,
      headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      totalRealized: "1500",
      trades: [{ status: "closed", invested: "10500", realizedPnL: "1500", unrealizedPnL: "0" }],
    });
  });

  it("returns one closed and one open trade with dividends folded in", async () => {
    const t = await token("trader");
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${pf}/trades`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const log = res.json();
    expect(log.method).toBe("average");
    expect(log.trades).toHaveLength(2);

    const closed = log.trades.find((x: { status: string }) => x.status === "closed");
    expect(closed.instrument.symbol).toBe("TLKM");
    expect(closed.realizedPnL).toBe("300");
    expect(closed.exitDate).toBe("2021-06-01");

    const open = log.trades.find((x: { status: string }) => x.status === "open");
    expect(open.instrument.symbol).toBe("BBCA");
    expect(open.dividends).toBe("100");
    expect(open.unrealizedPnL).toBe("2500"); // 5×9500 − 45000
    expect(open.totalReturn).toBe("2600"); // 0 realized + 2500 unrealized + 100 dividend

    expect(log.totalRealized).toBe("300");
    expect(log.realizedByYear).toEqual([{ year: 2021, amount: "300" }]);
    expect(log.dividendsByYear).toEqual([{ year: 2021, amount: "100", tax: "20" }]);
    expect(log.winRate).toBe(1); // the one closed trade was profitable
    for (const tr of log.trades) expect(tr.portfolioId).toBe(pf);
    expect(log.realizedByPortfolio).toEqual([
      { portfolioId: pf, amount: "300", closed: 1, excluded: 0 },
    ]);
  });

  it("honours ?method=fifo (same total realized on a fully-closed episode)", async () => {
    const t = await token("trader");
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${pf}/trades?method=fifo`,
      headers: auth(t),
    });
    const log = res.json();
    expect(log.method).toBe("fifo");
    const closed = log.trades.find((x: { status: string }) => x.status === "closed");
    expect(closed.realizedPnL).toBe("300");
  });

  it("aggregates trades across portfolios at /networth/trades", async () => {
    const t = await token("trader");
    const res = await app.inject({
      method: "GET",
      url: "/networth/trades",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const log = res.json();
    expect(log.trades).toHaveLength(2);
    expect(log.totalRealized).toBe("300");
    expect(log.dividendsByYear).toEqual([{ year: 2021, amount: "100", tax: "20" }]);
    for (const tr of log.trades) expect(tr.portfolioId).toBe(pf);
    expect(log.realizedByPortfolio).toEqual([
      { portfolioId: pf, amount: "300", closed: 1, excluded: 0 },
    ]);
  });

  it("attributes trades and realizedByPortfolio across multiple portfolios at /networth/trades", async () => {
    const t = await token("multi-depot-trader");
    await app.inject({ method: "GET", url: "/me", headers: auth(t) });
    const pf1Res = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "First Depot", brokerage: "IBKR", baseCurrency: "IDR" },
    });
    const pf1 = pf1Res.json().id;
    const pf2Res = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "Second Depot", brokerage: "IBKR", baseCurrency: "IDR" },
    });
    const pf2 = pf2Res.json().id;
    const tlkm = await app.db
      .select()
      .from(instruments)
      .where(eq(instruments.symbol, "TLKM"))
      .limit(1);
    const instId = tlkm[0]!.id;

    for (const [targetPf, buyPrice, sellPrice] of [
      [pf1, "100", "160"],
      [pf2, "200", "150"],
    ] as const) {
      await app.inject({
        method: "POST",
        url: `/portfolios/${targetPf}/transactions`,
        headers: auth(t),
        payload: {
          instrumentId: instId,
          type: "buy",
          quantity: "5",
          price: buyPrice,
          fees: "0",
          currency: "IDR",
          executedAt: "2022-01-01T00:00:00Z",
        },
      });
      await app.inject({
        method: "POST",
        url: `/portfolios/${targetPf}/transactions`,
        headers: auth(t),
        payload: {
          instrumentId: instId,
          type: "sell",
          quantity: "5",
          price: sellPrice,
          fees: "0",
          currency: "IDR",
          executedAt: "2022-06-01T00:00:00Z",
        },
      });
    }

    const res = await app.inject({
      method: "GET",
      url: "/networth/trades",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const log = res.json();
    expect(log.trades).toHaveLength(2);
    expect(log.totalRealized).toBe("50");
    expect(log.realizedByPortfolio).toEqual(
      expect.arrayContaining([
        { portfolioId: pf1, amount: "300", closed: 1, excluded: 0 },
        { portfolioId: pf2, amount: "-250", closed: 1, excluded: 0 },
      ]),
    );
    expect(log.trades.filter((tr: { portfolioId: string }) => tr.portfolioId === pf1)).toHaveLength(
      1,
    );
    expect(log.trades.filter((tr: { portfolioId: string }) => tr.portfolioId === pf2)).toHaveLength(
      1,
    );
  });

  it("404s a portfolio the user does not own; 401s without a token", async () => {
    const stranger = await token("intruder");
    await app.inject({ method: "GET", url: "/me", headers: auth(stranger) });
    const forbidden = await app.inject({
      method: "GET",
      url: `/portfolios/${pf}/trades`,
      headers: auth(stranger),
    });
    expect(forbidden.statusCode).toBe(404);

    const anon = await app.inject({ method: "GET", url: "/networth/trades" });
    expect(anon.statusCode).toBe(401);
  });

  // A recorded merger is scoped to its depot: it must not reach any other depot's trade log.
  async function mergerSetup(tag: string, ownerSub: string, otherSub: string) {
    const owner = await token(ownerSub);
    const other = await token(otherSub);
    for (const t of [owner, other]) {
      await app.inject({ method: "GET", url: "/me", headers: auth(t) });
      await app.inject({
        method: "PATCH",
        url: "/me",
        headers: auth(t),
        payload: { displayCurrency: "EUR" },
      });
    }
    const [from, to] = await app.db
      .insert(instruments)
      .values(
        ["X", "Y"].map((n) => ({
          symbol: `${tag}${n}`,
          market: "XETRA",
          assetClass: "equity" as const,
          currency: "EUR",
          name: `${tag}${n}`,
        })),
      )
      .returning();
    const depotA = await createPortfolio(owner, `${tag} A`);
    const depotB = await createPortfolio(other, `${tag} B`);
    for (const [t, depot, quantity] of [
      [owner, depotA, "10"],
      [other, depotB, "4"],
    ] as const) {
      await postTx(t, depot, {
        type: "buy",
        instrumentId: from!.id,
        quantity,
        price: "100",
        currency: "EUR",
        executedAt: "2022-01-03T00:00:00.000Z",
      });
    }
    const get = async (t: string, url: string) => {
      const res = await app.inject({ method: "GET", url, headers: auth(t) });
      expect(res.statusCode).toBe(200);
      return res.json();
    };
    const merge = async () => {
      const res = await app.inject({
        method: "POST",
        url: `/portfolios/${depotA}/mergers`,
        headers: auth(owner),
        payload: {
          fromInstrumentId: from!.id,
          toInstrumentId: to!.id,
          outQty: "10",
          inQty: "5",
          executedAt: "2022-06-01T00:00:00.000Z",
          taxable: true,
          marketValue: "1500",
        },
      });
      expect(res.statusCode).toBe(201);
    };
    return { owner, other, depotA, depotB, get, merge };
  }

  it("keeps a taxable merger out of another user's trade log", async () => {
    const { other, depotB, get, merge } = await mergerSetup("MU", "merge-u1", "merge-u2");
    const depotBefore = await get(other, `/portfolios/${depotB}/trades`);
    const networthBefore = await get(other, "/networth/trades");

    await merge();

    expect(await get(other, `/portfolios/${depotB}/trades`)).toEqual(depotBefore);
    expect(await get(other, "/networth/trades")).toEqual(networthBefore);
    expect(networthBefore.totalRealized).toBe("0");
  });

  it("applies a merger only to the recording depot of the same user", async () => {
    const { owner, depotA, depotB, get, merge } = await mergerSetup("MS", "merge-u3", "merge-u3");
    const depotBefore = await get(owner, `/portfolios/${depotB}/trades`);

    await merge();

    expect(await get(owner, `/portfolios/${depotB}/trades`)).toEqual(depotBefore);
    const merged = await get(owner, `/portfolios/${depotA}/trades`);
    expect(merged.totalRealized).toBe("500"); // 1500 market value - 1000 cost
    expect(merged.trades).toHaveLength(2);
    expect((await get(owner, "/networth/trades")).totalRealized).toBe("500");
  });
});
