import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  users,
  portfolios,
  instruments,
  transactions,
  lastPrices,
  corporateActions,
} from "@portfolio/db";
import { MarketDataService, type InstrumentRef } from "@portfolio/market-data";
import { ensureDb, getDb, closeDb } from "../../src/db/client.js";
import { currentlyHeldInstrumentIds, refreshHeldPrices } from "../../src/services/refresh.js";
import { ScrapedBuybackProvider } from "../../src/services/market-data/providers.js";
import { ANTAM_BUYBACK_KEY, upsertScrapedQuote } from "../../src/services/scrapers/store.js";

function service(counter: { n: number }): MarketDataService {
  return {
    getQuotes: async (refs: Array<{ id: string }>) => {
      counter.n++;
      const out: Record<string, { price: string; currency: string; asOf: string }> = {};
      for (const r of refs) {
        out[r.id] = { price: "100", currency: "IDR", asOf: "2026-02-09T00:00:00.000Z" };
      }
      return out;
    },
  } as unknown as MarketDataService;
}

describe("refreshHeldPrices", () => {
  beforeAll(async () => {
    const db = await ensureDb();
    const [user] = await db
      .insert(users)
      .values({ authSub: "refresh|u", email: "r@example.com" })
      .returning();
    const [pf] = await db
      .insert(portfolios)
      .values({ userId: user.id, name: "P", baseCurrency: "IDR" })
      .returning();
    const inserted = await db
      .insert(instruments)
      .values([
        { symbol: "BBCA", market: "IDX", assetClass: "equity", currency: "IDR", name: "BCA" },
        {
          symbol: "GOLD",
          market: "XAU",
          assetClass: "gold",
          unit: "grams",
          currency: "IDR",
          name: "Gold",
        },
      ])
      .returning();
    await db.insert(transactions).values(
      inserted.map((i) => ({
        portfolioId: pf.id,
        instrumentId: i.id,
        type: "buy" as const,
        quantity: "1",
        price: "1",
        currency: "IDR",
        executedAt: new Date("2026-02-01T00:00:00.000Z"),
      })),
    );
  });

  afterAll(async () => {
    await closeDb();
  });

  it("refreshes held instruments whose market is open", async () => {
    const db = getDb();
    const counter = { n: 0 };
    // Monday 03:00 UTC → IDX and gold both open.
    const n = await refreshHeldPrices(db, service(counter), new Date(Date.UTC(2026, 1, 9, 3)));
    expect(n).toBe(2);
    const cached = await db.select().from(lastPrices);
    expect(cached).toHaveLength(2);
    expect(cached.every((r) => r.price === "100")).toBe(true);
  });

  it("does not write a quote older than the carry-forward window (audit B13)", async () => {
    const db = getDb();
    const before = await db.select().from(lastPrices);
    // Monday 03:00 UTC, 2026-03-09 — the stub's asOf (2026-02-09) is four weeks old.
    const n = await refreshHeldPrices(db, service({ n: 0 }), new Date(Date.UTC(2026, 2, 9, 3)));
    expect(n).toBe(0);
    const after = await db.select().from(lastPrices);
    // Nothing re-stamped: every row keeps its previous asOf.
    expect(after.map((r) => r.asOf.toISOString()).sort()).toEqual(
      before.map((r) => r.asOf.toISOString()).sort(),
    );
  });

  it("refreshes nothing when all markets are closed", async () => {
    const counter = { n: 0 };
    // Saturday → IDX and gold both closed.
    const n = await refreshHeldPrices(
      getDb(),
      service(counter),
      new Date(Date.UTC(2026, 1, 14, 12)),
    );
    expect(n).toBe(0);
    expect(counter.n).toBe(0); // provider never consulted
  });

  it("passes the instrument's ISIN into the InstrumentRef for provider-side disambiguation", async () => {
    // Regression: refresh.ts was building refs without `isin`, disabling Yahoo's
    // resolveIsinSymbol fallback. With an ISIN on the ref, a provider can correct a
    // mis-resolved symbol (e.g. SXR8 stored as CSSPX/US) by searching by ISIN.
    const db = await ensureDb();
    const [isinUser] = await db
      .insert(users)
      .values({ authSub: "refresh|isin", email: "isin@example.com" })
      .returning();
    const [isinPf] = await db
      .insert(portfolios)
      .values({ userId: isinUser.id, name: "ISIN-test", baseCurrency: "EUR" })
      .returning();
    const [isinInst] = await db
      .insert(instruments)
      .values({
        symbol: "SXR8",
        market: "XETRA",
        assetClass: "etf",
        currency: "EUR",
        name: "iShares Core S&P 500",
        isin: "IE00B5BMR087",
      })
      .returning();
    await db.insert(transactions).values({
      portfolioId: isinPf.id,
      instrumentId: isinInst.id,
      type: "buy",
      quantity: "1",
      price: "600",
      currency: "EUR",
      executedAt: new Date("2026-06-01T00:00:00.000Z"),
    });

    const capturedRefs: InstrumentRef[] = [];
    const capturingSvc: MarketDataService = {
      getQuotes: async (refs: Array<{ id: string; ref: InstrumentRef }>) => {
        for (const { ref } of refs) capturedRefs.push(ref);
        return {};
      },
    } as unknown as MarketDataService;

    // Monday 09:00 UTC → XETRA open.
    await refreshHeldPrices(db, capturingSvc, new Date(Date.UTC(2026, 1, 9, 9)));

    const xetraRef = capturedRefs.find((r) => r.market === "XETRA");
    expect(xetraRef).toBeDefined();
    expect(xetraRef?.isin).toBe("IE00B5BMR087");
  });

  it("refresh set EQUALS the currently-held set: held + fully-sold + never-held (audit D2)", async () => {
    const db = await ensureDb();
    const [u] = await db
      .insert(users)
      .values({ authSub: "refresh|held", email: "held@example.com" })
      .returning();
    const [pf] = await db
      .insert(portfolios)
      .values({ userId: u.id, name: "Held", baseCurrency: "IDR" })
      .returning();
    const mk = (symbol: string) => ({
      symbol,
      market: "IDX",
      assetClass: "equity" as const,
      currency: "IDR",
      name: symbol,
    });
    const [heldI, soldI, neverI, splitI] = await db
      .insert(instruments)
      .values([mk("HELDX"), mk("SOLDX"), mk("NEVERX"), mk("SPLITX")])
      .returning();
    const tx = (instrumentId: string, type: "buy" | "sell", quantity: string, day: number) => ({
      portfolioId: pf.id,
      instrumentId,
      type,
      quantity,
      price: "1",
      currency: "IDR",
      executedAt: new Date(Date.UTC(2026, 0, day)),
    });
    await db.insert(transactions).values([
      tx(heldI.id, "buy", "10", 1),
      tx(soldI.id, "buy", "10", 1),
      tx(soldI.id, "sell", "10", 2),
      tx(splitI.id, "buy", "5", 1),
      tx(splitI.id, "sell", "10", 3), // 5 shares x2 split = 10, fully sold after the split
    ]);
    await db.insert(corporateActions).values({
      instrumentId: splitI.id,
      type: "split",
      ratio: "2",
      exDate: "2026-01-02",
    });
    void neverI; // no transactions at all

    const ids = await currentlyHeldInstrumentIds(db);
    expect(ids).toContain(heldI.id);
    expect(ids).not.toContain(soldI.id);
    expect(ids).not.toContain(neverI.id);
    expect(ids).not.toContain(splitI.id);

    const asked: string[] = [];
    const capturing = {
      getQuotes: async (refs: Array<{ id: string; ref: InstrumentRef }>) => {
        for (const { ref } of refs) asked.push(ref.symbol);
        return {};
      },
    } as unknown as MarketDataService;
    // Monday 08:00 UTC → IDX, XETRA and gold all open.
    await refreshHeldPrices(db, capturing, new Date(Date.UTC(2026, 1, 9, 8)));
    // Exactly the held, market-open instruments from this and the earlier fixtures — none of the sold/never-held.
    expect(asked).not.toContain("SOLDX");
    expect(asked).not.toContain("NEVERX");
    expect(asked).not.toContain("SPLITX");
    expect(asked).toContain("HELDX");
    expect(new Set(asked)).toEqual(new Set(["BBCA", "GOLD", "SXR8", "HELDX"]));
  });

  it("writes no price for a scraped buyback last updated 30 days ago", async () => {
    const db = getDb();
    const [u] = await db
      .insert(users)
      .values({ authSub: "refresh|scraped", email: "scraped@example.com" })
      .returning();
    const [pf] = await db
      .insert(portfolios)
      .values({ userId: u.id, name: "Antam", baseCurrency: "IDR" })
      .returning();
    const [gold] = await db
      .insert(instruments)
      .values({
        symbol: "ANTAMGOLD",
        market: "ANTAM",
        assetClass: "gold",
        unit: "grams",
        currency: "IDR",
        name: "Antam gold",
      })
      .returning();
    await db.insert(transactions).values({
      portfolioId: pf.id,
      instrumentId: gold.id,
      type: "buy",
      quantity: "1",
      price: "1",
      currency: "IDR",
      executedAt: new Date("2026-02-01T00:00:00.000Z"),
    });
    const svc = new MarketDataService([
      new ScrapedBuybackProvider({ name: "antam", market: "ANTAM", key: ANTAM_BUYBACK_KEY }),
    ]);
    const now = new Date(Date.UTC(2026, 2, 9, 3));
    const written = async () =>
      (await db.select().from(lastPrices)).filter((r) => r.instrumentId === gold.id);

    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);
    await upsertScrapedQuote(db, ANTAM_BUYBACK_KEY, 2591100, "test", thirtyDaysAgo);
    expect(await refreshHeldPrices(db, svc, now)).toBe(0);
    expect(await written()).toEqual([]);

    // Control: the same setup with a current row is written.
    await upsertScrapedQuote(db, ANTAM_BUYBACK_KEY, 2591100, "test", now);
    expect(await refreshHeldPrices(db, svc, now)).toBe(1);
    expect(await written()).toHaveLength(1);
  });

  it("does not quote a held US instrument on a Sunday", async () => {
    const db = getDb();
    const [u] = await db
      .insert(users)
      .values({ authSub: "refresh|us", email: "us@example.com" })
      .returning();
    const [pf] = await db
      .insert(portfolios)
      .values({ userId: u.id, name: "US", baseCurrency: "USD" })
      .returning();
    const [us] = await db
      .insert(instruments)
      .values({
        symbol: "AAPL",
        market: "US",
        assetClass: "equity",
        currency: "USD",
        name: "Apple",
      })
      .returning();
    await db.insert(transactions).values({
      portfolioId: pf.id,
      instrumentId: us.id,
      type: "buy",
      quantity: "1",
      price: "1",
      currency: "USD",
      executedAt: new Date("2026-02-01T00:00:00.000Z"),
    });

    const counter = { n: 0 };
    const sunday = new Date(Date.UTC(2026, 1, 15, 15));
    expect(await refreshHeldPrices(db, service(counter), sunday)).toBe(0);
    expect(counter.n).toBe(0);
  });
});
