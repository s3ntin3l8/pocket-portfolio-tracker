import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { corporateActions, instruments, transactions } from "@portfolio/db";
import { FixtureProvider, MarketDataService } from "@portfolio/market-data";
import { buildApp } from "../../src/app.js";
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

async function createPortfolio(t: string, name: string) {
  const res = await app.inject({
    method: "POST",
    url: "/portfolios",
    headers: auth(t),
    payload: { name, baseCurrency: "EUR" },
  });
  return res.json().id as string;
}

async function makeInstrument(symbol: string, currency = "EUR") {
  const [i] = await app.db
    .insert(instruments)
    .values({ symbol, market: "XETRA", assetClass: "etf", currency, name: symbol })
    .returning();
  return i.id;
}

async function buy(t: string, pf: string, instrumentId: string, quantity: string, price: string) {
  const res = await app.inject({
    method: "POST",
    url: `/portfolios/${pf}/transactions`,
    headers: auth(t),
    payload: {
      type: "buy",
      instrumentId,
      quantity,
      price,
      currency: "EUR",
      executedAt: "2024-01-01T00:00:00.000Z",
    },
  });
  expect(res.statusCode).toBe(201);
}

async function holdings(t: string, pf: string) {
  const res = await app.inject({
    method: "GET",
    url: `/portfolios/${pf}/holdings`,
    headers: auth(t),
  });
  return (
    res.json() as {
      holdings: {
        instrumentId: string;
        quantity: string;
        costBasis: string;
        avgCost: string;
        realizedPnL: string;
      }[];
    }
  ).holdings;
}

describe("POST /portfolios/:id/mergers", () => {
  let t: string;
  let oldI: string;
  let newI: string;

  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
    overrideMarketData(new MarketDataService([new FixtureProvider({ NEWF: "300" })]));
    t = await token("merger-user");
    await app.inject({ method: "GET", url: "/me", headers: auth(t) });
    oldI = await makeInstrument("OLDF");
    newI = await makeInstrument("NEWF");
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    invalidateMarketData();
  });

  it("records a taxable merger as a sell+buy pair, stepping basis up to market", async () => {
    const pf = await createPortfolio(t, "Taxable");
    await buy(t, pf, oldI, "10", "100"); // basis 1000

    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${pf}/mergers`,
      headers: auth(t),
      payload: {
        fromInstrumentId: oldI,
        toInstrumentId: newI,
        outQty: "10",
        inQty: "5",
        executedAt: "2024-02-01T00:00:00.000Z",
        taxable: true,
        marketValue: "1200",
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as {
      transactions: { type: string; kind: string; instrumentId: string }[];
      corporateAction: {
        instrumentId: string;
        type: string;
        targetInstrumentId: string;
        ratioTo: string;
        taxableMarketValue: string;
      };
    };
    const legs = body.transactions;
    expect(legs).toHaveLength(2);
    expect(legs.every((l) => l.kind === "merger")).toBe(true);
    expect(legs.find((l) => l.instrumentId === oldI)?.type).toBe("sell");
    expect(legs.find((l) => l.instrumentId === newI)?.type).toBe("buy");
    expect(body.corporateAction.instrumentId).toBe(oldI);
    expect(body.corporateAction.type).toBe("merger");
    expect(body.corporateAction.targetInstrumentId).toBe(newI);
    expect(body.corporateAction.taxableMarketValue).toBe("1200");

    const hs = await holdings(t, pf);
    const oldH = hs.find((h) => h.instrumentId === oldI)!;
    const newH = hs.find((h) => h.instrumentId === newI)!;
    expect(oldH.quantity).toBe("0");
    expect(oldH.realizedPnL).toBe("200"); // sold @ 1200 vs basis 1000
    expect(newH.quantity).toBe("5");
    expect(newH.costBasis).toBe("1200"); // stepped up to market
    expect(newH.avgCost).toBe("240");
  });

  it("records a tax-neutral merger carrying the old cost basis, no realized gain", async () => {
    const pf = await createPortfolio(t, "Neutral");
    await buy(t, pf, oldI, "10", "100"); // basis 1000

    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${pf}/mergers`,
      headers: auth(t),
      payload: {
        fromInstrumentId: oldI,
        toInstrumentId: newI,
        outQty: "10",
        inQty: "5",
        executedAt: "2024-02-01T00:00:00.000Z",
      },
    });
    expect(res.statusCode).toBe(201);

    const hs = await holdings(t, pf);
    const oldH = hs.find((h) => h.instrumentId === oldI)!;
    const newH = hs.find((h) => h.instrumentId === newI)!;
    expect(oldH.quantity).toBe("0");
    expect(oldH.realizedPnL).toBe("0"); // sold at avg cost → no gain
    expect(newH.costBasis).toBe("1000"); // basis carried
    expect(newH.avgCost).toBe("200");
  });

  it("rejects a taxable merger without a market value", async () => {
    const pf = await createPortfolio(t, "BadTaxable");
    await buy(t, pf, oldI, "10", "100");
    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${pf}/mergers`,
      headers: auth(t),
      payload: {
        fromInstrumentId: oldI,
        toInstrumentId: newI,
        outQty: "10",
        inQty: "5",
        executedAt: "2024-02-01T00:00:00.000Z",
        taxable: true,
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it("rejects a merger when the old instrument isn't held", async () => {
    const pf = await createPortfolio(t, "NoPosition");
    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${pf}/mergers`,
      headers: auth(t),
      payload: {
        fromInstrumentId: oldI,
        toInstrumentId: newI,
        outQty: "10",
        inQty: "5",
        executedAt: "2024-02-01T00:00:00.000Z",
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("no_position_to_merge");
  });

  it("flows through the trade log (old episode closes with the gain) and stays contribution-neutral", async () => {
    const pf = await createPortfolio(t, "Integration");
    await buy(t, pf, oldI, "10", "100"); // 1000 of external capital into the old fund

    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${pf}/mergers`,
      headers: auth(t),
      payload: {
        fromInstrumentId: oldI,
        toInstrumentId: newI,
        outQty: "10",
        inQty: "5",
        executedAt: "2024-02-01T00:00:00.000Z",
        taxable: true,
        marketValue: "1200",
      },
    });
    expect(res.statusCode).toBe(201);

    // Trade log: the old instrument's episode is closed with the realized gain; the new
    // instrument opens a fresh episode.
    const trades = (
      await app.inject({ method: "GET", url: `/portfolios/${pf}/trades`, headers: auth(t) })
    ).json() as { trades: { instrumentId: string; status: string; realizedPnL: string }[] };
    const oldTrade = trades.trades.find((tr) => tr.instrumentId === oldI)!;
    const newTrade = trades.trades.find((tr) => tr.instrumentId === newI)!;
    expect(oldTrade.status).toBe("closed");
    expect(Number(oldTrade.realizedPnL)).toBe(200);
    expect(newTrade.status).toBe("open");

    // Contributions (cash-outside by default): only the original 1000 counts — the merger
    // legs cancel out, so no phantom inflow/outflow.
    const contrib = (
      await app.inject({ method: "GET", url: `/portfolios/${pf}/contributions`, headers: auth(t) })
    ).json() as { netContributed: string };
    expect(Number(contrib.netContributed)).toBe(1000);
  });

  it("returns 409 when the same merger is recorded twice", async () => {
    const pf = await createPortfolio(t, "Duplicate");
    await buy(t, pf, oldI, "10", "100");
    const payload = {
      fromInstrumentId: oldI,
      toInstrumentId: newI,
      outQty: "10",
      inQty: "5",
      executedAt: "2024-02-01T00:00:00.000Z",
    };
    const first = await app.inject({
      method: "POST",
      url: `/portfolios/${pf}/mergers`,
      headers: auth(t),
      payload,
    });
    expect(first.statusCode).toBe(201);
    // Re-establish a position so the retry passes the no-position guard and actually
    // reaches the insert, where the deterministic externalIds collide on the dedup index.
    await buy(t, pf, oldI, "10", "100");
    const second = await app.inject({
      method: "POST",
      url: `/portfolios/${pf}/mergers`,
      headers: auth(t),
      payload,
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().error).toBe("merger_already_recorded");
  });

  it("rejects a cross-currency merger", async () => {
    const usdI = await makeInstrument("USDF", "USD");
    const pf = await createPortfolio(t, "FX");
    await buy(t, pf, oldI, "10", "100");
    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${pf}/mergers`,
      headers: auth(t),
      payload: {
        fromInstrumentId: oldI,
        toInstrumentId: usdI,
        outQty: "10",
        inQty: "5",
        executedAt: "2024-02-01T00:00:00.000Z",
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("currency_mismatch");
  });

  it("also creates a corporate action record for the merger", async () => {
    const pf = await createPortfolio(t, "CARecord");
    await buy(t, pf, oldI, "10", "100");

    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${pf}/mergers`,
      headers: auth(t),
      payload: {
        fromInstrumentId: oldI,
        toInstrumentId: newI,
        outQty: "10",
        inQty: "5",
        executedAt: "2024-02-01T00:00:00.000Z",
      },
    });
    expect(res.statusCode).toBe(201);

    // The instruments oldI / newI are shared across tests in this file (beforeAll), so
    // earlier mergers in this file have already piled up CAs against oldI — assert the
    // new CA exists and is shaped correctly rather than expecting exclusivity. This
    // merger is tax-neutral, so look for the one with a null taxableMarketValue to
    // distinguish it from the earlier taxable test's CA.
    const caRes = await app.inject({
      method: "GET",
      url: `/instruments/${oldI}/corporate-actions`,
      headers: auth(t),
    });
    const cas = caRes.json() as {
      instrumentId: string;
      type: string;
      targetInstrumentId: string;
      ratioTo: string;
      taxableMarketValue: string | null;
    }[];
    const created = cas.find(
      (c) =>
        c.instrumentId === oldI && c.targetInstrumentId === newI && c.taxableMarketValue === null,
    );
    expect(created).toBeDefined();
    expect(created!.type).toBe("merger");
    expect(created!.taxableMarketValue).toBeNull();
    expect(Number(created!.ratioTo)).toBe(0.5);
  });

  const DAY = "2024-02-01T00:00:00.000Z";

  async function recordMerger(pf: string, taxable: boolean) {
    const payload = {
      fromInstrumentId: oldI,
      toInstrumentId: newI,
      outQty: "10",
      inQty: "5",
      executedAt: DAY,
      ...(taxable ? { taxable, marketValue: "1200" } : {}),
    };
    return app.inject({
      method: "POST",
      url: `/portfolios/${pf}/mergers`,
      headers: auth(t),
      payload,
    });
  }

  async function setupMerger(name: string, taxable = true) {
    const pf = await createPortfolio(t, name);
    await buy(t, pf, oldI, "10", "100");
    const res = await recordMerger(pf, taxable);
    expect(res.statusCode).toBe(201);
    const legs = res.json().transactions as { id: string; type: string; externalId: string }[];
    return {
      pf,
      out: legs.find((l) => l.type === "sell")!,
      in: legs.find((l) => l.type === "buy")!,
    };
  }

  const mergerRows = (pf: string) =>
    app.db.select().from(corporateActions).where(eq(corporateActions.portfolioId, pf));

  async function remove(pf: string, id: string) {
    const res = await app.inject({
      method: "DELETE",
      url: `/portfolios/${pf}/transactions/${id}`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(204);
  }

  async function expectUnmerged(pf: string) {
    const hs = await holdings(t, pf);
    expect(hs.find((h) => h.instrumentId === oldI)!.quantity).toBe("10");
    expect(hs.find((h) => h.instrumentId === newI)).toBeUndefined();
    expect(await mergerRows(pf)).toEqual([]);
  }

  it.each(["out", "in"] as const)(
    "drops the corporate action with the %s leg, leaving the partner as a row",
    async (side) => {
      const m = await setupMerger(`OneLeg-${side}`);
      const other = await setupMerger(`OneLegOther-${side}`);
      await remove(m.pf, m[side].id);
      expect(await mergerRows(m.pf)).toEqual([]);
      expect(await mergerRows(other.pf)).toHaveLength(1);
    },
  );

  it("deleting both legs one by one removes the merger, which can be recorded again", async () => {
    const m = await setupMerger("RedoSingle");
    await remove(m.pf, m.out.id);
    await remove(m.pf, m.in.id);
    await expectUnmerged(m.pf);
    expect((await recordMerger(m.pf, true)).statusCode).toBe(201);
  });

  it.each([
    ["taxable", true],
    ["tax-neutral", false],
  ])("bulk-delete of both %s legs allows re-posting the merger", async (label, taxable) => {
    const m = await setupMerger(`Bulk-${label}`, taxable);
    const res = await app.inject({
      method: "POST",
      url: `/portfolios/${m.pf}/transactions/bulk-delete`,
      headers: auth(t),
      payload: { ids: [m.out.id, m.in.id] },
    });
    expect(res.json()).toEqual({ deleted: 2 });
    await expectUnmerged(m.pf);
    expect((await recordMerger(m.pf, taxable)).statusCode).toBe(201);
  });

  it("locks a leg's day, instrument, type, kind and externalId but not its description", async () => {
    const m = await setupMerger("Locked");
    const read = async () =>
      (await app.db.select().from(transactions).where(eq(transactions.id, m.out.id)))[0]!;
    const before = await read();
    const body = {
      type: before.type,
      instrumentId: before.instrumentId,
      quantity: before.quantity,
      price: before.price,
      currency: before.currency,
      executedAt: DAY,
      externalId: before.externalId,
      kind: before.kind,
    };
    const patch = (payload: object) =>
      app.inject({
        method: "PATCH",
        url: `/portfolios/${m.pf}/transactions/${m.out.id}`,
        headers: auth(t),
        payload,
      });

    for (const change of [
      { executedAt: "2024-03-01T00:00:00.000Z" },
      { instrumentId: newI },
      { type: "buy" },
      { kind: null },
      { externalId: "other" },
    ]) {
      const res = await patch({ ...body, ...change });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: "merger_leg_locked" });
    }
    expect(await read()).toEqual(before);

    // A client that omits kind/externalId keeps the stored ones.
    const res = await patch({ ...body, kind: undefined, externalId: undefined, description: "x" });
    expect(res.statusCode).toBe(200);
    expect(await read()).toMatchObject({
      description: "x",
      kind: "merger",
      externalId: before.externalId,
    });
  });

  it.each(["out", "in"] as const)(
    "refuses archiving the %s merger leg and leaves the row and corporate action unchanged",
    async (side) => {
      const m = await setupMerger(`ArchiveLeg-${side}`);
      const read = async () =>
        (await app.db.select().from(transactions).where(eq(transactions.id, m[side].id)))[0]!;
      const before = await read();
      const caBefore = await mergerRows(m.pf);
      const res = await app.inject({
        method: "PATCH",
        url: `/portfolios/${m.pf}/transactions/${m[side].id}/status`,
        headers: auth(t),
        payload: { status: "archived" },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: "merger_leg_locked" });
      expect(await read()).toEqual(before);
      expect(await mergerRows(m.pf)).toEqual(caBefore);
    },
  );

  it.each(["out", "in"] as const)(
    "refuses merging the %s merger leg in either position, for preview and merge, leaving rows unchanged",
    async (side) => {
      const m = await setupMerger(`MergeLeg-${side}`);
      const leg = (
        await app.db.select().from(transactions).where(eq(transactions.id, m[side].id))
      )[0]!;
      const counterRes = await app.inject({
        method: "POST",
        url: `/portfolios/${m.pf}/transactions`,
        headers: auth(t),
        payload: {
          type: leg.type,
          instrumentId: leg.instrumentId,
          quantity: leg.quantity,
          price: leg.price,
          currency: "EUR",
          executedAt: "2024-02-02T00:00:00.000Z",
        },
      });
      expect(counterRes.statusCode).toBe(201);
      const counter = counterRes.json() as { id: string };
      const rowsBefore = await app.db
        .select()
        .from(transactions)
        .where(eq(transactions.portfolioId, m.pf))
        .orderBy(transactions.id);
      const caBefore = await mergerRows(m.pf);

      for (const ids of [
        { survivorId: leg.id, absorbedId: counter.id },
        { survivorId: counter.id, absorbedId: leg.id },
      ]) {
        const preview = await app.inject({
          method: "GET",
          url: `/portfolios/${m.pf}/transactions/merge-preview?survivorId=${ids.survivorId}&absorbedId=${ids.absorbedId}`,
          headers: auth(t),
        });
        expect(preview.statusCode).toBe(200);
        expect(preview.json()).toMatchObject({ ok: false, blockedReason: "merger_leg" });

        const merge = await app.inject({
          method: "POST",
          url: `/portfolios/${m.pf}/transactions/merge`,
          headers: auth(t),
          payload: ids,
        });
        expect(merge.statusCode).toBe(400);
        expect(merge.json()).toEqual({ error: "cannot_merge_merger_leg" });
      }

      const rowsAfter = await app.db
        .select()
        .from(transactions)
        .where(eq(transactions.portfolioId, m.pf))
        .orderBy(transactions.id);
      expect(rowsAfter).toEqual(rowsBefore);
      expect(await mergerRows(m.pf)).toEqual(caBefore);
    },
  );
});
