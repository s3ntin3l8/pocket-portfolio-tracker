import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { instruments, lastPrices, portfolios, transactions, users } from "@portfolio/db";
import { MAX_PRICE_CARRY_FORWARD_DAYS } from "@portfolio/core";
import type { MarketDataService } from "@portfolio/market-data";
import { ensureDb, getDb, closeDb } from "../../src/db/client.js";
import {
  readThroughQuotes,
  isStaleQuote,
  dropStaleQuotes,
  type PricedRef,
} from "../../src/services/price-cache.js";
import { valuePortfolio } from "../../src/services/valuation.js";
import { runInFxCachedOnlyScope } from "../../src/lib/fx-cached-only.js";

// A market-data service stub that counts how many times it's hit.
function service(price: string, counter: { n: number }): MarketDataService {
  return {
    getQuotes: async (refs: Array<{ id: string }>) => {
      counter.n++;
      const out: Record<string, { price: string; currency: string; asOf: string }> = {};
      for (const r of refs) {
        out[r.id] = { price, currency: "IDR", asOf: "2026-02-08T00:00:00.000Z" };
      }
      return out;
    },
  } as unknown as MarketDataService;
}

describe("readThroughQuotes", () => {
  let instrumentId: string;
  let ref: PricedRef;

  beforeAll(async () => {
    const db = await ensureDb();
    const [inst] = await db
      .insert(instruments)
      .values({
        symbol: "BBCA",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "BCA",
      })
      .returning();
    instrumentId = inst.id;
    ref = {
      id: inst.id,
      ref: { symbol: "BBCA", market: "IDX", assetClass: "equity", currency: "IDR" },
    };
  });

  afterAll(async () => {
    await closeDb();
  });

  it("misses then caches within the TTL and refreshes when stale", async () => {
    const db = getDb();
    const t0 = new Date("2026-02-08T10:00:00.000Z");
    const counter = { n: 0 };

    // Miss → live fetch + write-back.
    const a = await readThroughQuotes(db, service("9500", counter), [ref], 10_000, t0);
    expect(a[instrumentId]).toEqual({
      price: "9500",
      currency: "IDR",
      asOf: "2026-02-08T00:00:00.000Z",
    });
    expect(counter.n).toBe(1);
    const [row] = await db
      .select()
      .from(lastPrices)
      .where(eq(lastPrices.instrumentId, instrumentId));
    expect(row.price).toBe("9500");

    // Within TTL → served from cache; the provider isn't called (newer price ignored).
    const b = await readThroughQuotes(
      db,
      service("9999", counter),
      [ref],
      10_000,
      new Date(t0.getTime() + 5_000),
    );
    expect(b[instrumentId]).toEqual({
      price: "9500",
      currency: "IDR",
      asOf: "2026-02-08T00:00:00.000Z",
    });
    expect(counter.n).toBe(1);

    // Past TTL → re-fetch + update the cached row.
    const c = await readThroughQuotes(
      db,
      service("9800", counter),
      [ref],
      10_000,
      new Date(t0.getTime() + 20_000),
    );
    expect(c[instrumentId]).toEqual({
      price: "9800",
      currency: "IDR",
      asOf: "2026-02-08T00:00:00.000Z",
    });
    expect(counter.n).toBe(2);
    const [updated] = await db
      .select()
      .from(lastPrices)
      .where(eq(lastPrices.instrumentId, instrumentId));
    expect(updated.price).toBe("9800");
  });

  it("returns an empty map for no refs without hitting the provider", async () => {
    const counter = { n: 0 };
    const out = await readThroughQuotes(getDb(), service("1", counter), [], 10_000);
    expect(out).toEqual({});
    expect(counter.n).toBe(0);
  });

  it("serves the cached row and calls nothing inside a cached-only scope", async () => {
    const db = getDb();
    const cachedOnly = <T>(fn: () => Promise<T>) =>
      new Promise<T>((resolve, reject) =>
        runInFxCachedOnlyScope(
          () => true,
          () => fn().then(resolve, reject),
        ),
      );
    const counter = { n: 0 };
    const t0 = new Date("2026-02-09T10:00:00.000Z");
    const [before] = await db
      .select()
      .from(lastPrices)
      .where(eq(lastPrices.instrumentId, instrumentId));

    const served = await cachedOnly(() =>
      readThroughQuotes(db, service("1", counter), [ref], 10_000, t0),
    );
    expect(served[instrumentId]?.price).toBe(before.price);

    // Past the carry-forward window the cached quote is missing, and still nothing is fetched.
    const later = new Date(t0.getTime() + (MAX_PRICE_CARRY_FORWARD_DAYS + 1) * 86_400_000);
    const dead = await cachedOnly(() =>
      readThroughQuotes(db, service("1", counter), [ref], 10_000, later),
    );
    expect(dead).toEqual({});

    expect(counter.n).toBe(0);
    const [after] = await db
      .select()
      .from(lastPrices)
      .where(eq(lastPrices.instrumentId, instrumentId));
    expect(after).toEqual(before);
  });

  // Audit B13: a provider quote whose own `asOf` is older than MAX_PRICE_CARRY_FORWARD_DAYS
  // counts as missing — not served, not cached — so valuation falls to the cost path.
  describe("stale provider quotes", () => {
    function quoteService(asOf: string | undefined): MarketDataService {
      return {
        getQuotes: async (refs: Array<{ id: string }>) =>
          Object.fromEntries(
            refs.map((r) => [r.id, { price: "123", currency: "IDR", ...(asOf ? { asOf } : {}) }]),
          ),
      } as unknown as MarketDataService;
    }

    async function freshInstrument(): Promise<PricedRef> {
      const [inst] = await getDb()
        .insert(instruments)
        .values({
          symbol: `STALE-${crypto.randomUUID().slice(0, 8)}`,
          market: "IDX",
          assetClass: "equity",
          currency: "IDR",
          name: "Stale Co",
        })
        .returning();
      return {
        id: inst.id,
        ref: { symbol: inst.symbol, market: "IDX", assetClass: "equity", currency: "IDR" },
      };
    }

    const now = new Date("2026-03-31T12:00:00.000Z");

    it("drops a quote older than the carry-forward window and does not cache it", async () => {
      const r = await freshInstrument();
      const old = new Date(
        now.getTime() - (MAX_PRICE_CARRY_FORWARD_DAYS + 1) * 86_400_000,
      ).toISOString();
      const out = await readThroughQuotes(getDb(), quoteService(old), [r], 10_000, now);
      expect(out[r.id]).toBeUndefined();
      const cached = await getDb()
        .select()
        .from(lastPrices)
        .where(eq(lastPrices.instrumentId, r.id));
      expect(cached).toHaveLength(0);
    });

    it("keeps a quote inside the window, and one with no asOf at all", async () => {
      const r1 = await freshInstrument();
      const recent = new Date(
        now.getTime() - (MAX_PRICE_CARRY_FORWARD_DAYS - 1) * 86_400_000,
      ).toISOString();
      expect(
        (await readThroughQuotes(getDb(), quoteService(recent), [r1], 10_000, now))[r1.id],
      ).toEqual({
        price: "123",
        currency: "IDR",
        asOf: recent,
      });
      const r2 = await freshInstrument();
      expect(
        (await readThroughQuotes(getDb(), quoteService(undefined), [r2], 10_000, now))[r2.id],
      ).toEqual({ price: "123", currency: "IDR", asOf: now.toISOString() });
    });

    it("keeps a quote aged exactly the window and drops one a millisecond older", () => {
      // Strict `>` — same inclusive edge as valuation's historical carry-forward (`<=`).
      const windowMs = MAX_PRICE_CARRY_FORWARD_DAYS * 86_400_000;
      expect(isStaleQuote(new Date(now.getTime() - windowMs).toISOString(), now)).toBe(false);
      expect(isStaleQuote(new Date(now.getTime() - windowMs - 1).toISOString(), now)).toBe(true);
    });

    it("isStaleQuote treats missing/unparseable asOf as fresh", () => {
      expect(isStaleQuote(undefined, now)).toBe(false);
      expect(isStaleQuote("not-a-date", now)).toBe(false);
      expect(isStaleQuote("2020-01-01T00:00:00.000Z", now)).toBe(true);
    });

    it("isStaleQuote keeps a quote whose asOf is in the future", () => {
      const future = new Date(now.getTime() + 3_600_000).toISOString();
      expect(isStaleQuote(future, now)).toBe(false);
      expect(dropStaleQuotes({ a: { asOf: future } }, now).a).toEqual({ asOf: future });
    });

    // Wall-clock dependent: valuation.ts calls readThroughQuotes without its `now`, so the
    // staleness check runs against the real clock — the 2025-06-30 quote below is stale
    // for any run date after mid-July 2025, regardless of the `now` passed here.
    it("a stale quote leaves the holding valued at cost", async () => {
      const db = getDb();
      const [u] = await db
        .insert(users)
        .values({
          authSub: `stale-${crypto.randomUUID()}`,
          email: `${crypto.randomUUID()}@example.com`,
        })
        .returning();
      const [p] = await db
        .insert(portfolios)
        .values({ userId: u.id, name: "Stale", baseCurrency: "IDR", cashCounted: false })
        .returning();
      const r = await freshInstrument();
      await db.insert(transactions).values({
        portfolioId: p.id,
        instrumentId: r.id,
        type: "buy",
        quantity: "10",
        price: "100",
        currency: "IDR",
        executedAt: new Date("2026-01-02"),
      });
      const v = await valuePortfolio(
        db,
        quoteService("2025-06-30T00:00:00.000Z"),
        10_000,
        p.id,
        "IDR",
        undefined,
        false,
        undefined,
        now,
      );
      const h = v.summary.holdings.find((x) => x.instrumentId === r.id)!;
      expect(h.valuedAtCost).toBe(true);
      expect(Number(h.marketValueDisplay)).toBe(1000);
    });
  });
});
