import * as marketData from "../../src/services/market-data.js";
import { callCounts } from "../../src/services/market-data/call-tracker.js";
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  benchmarkPrices,
  instruments,
  portfolioSnapshots,
  prices,
  transactions,
  userBenchmarkSymbols,
  users as schemaUsers,
} from "@portfolio/db";
import { toDateKey } from "@portfolio/core";
import { MarketDataService } from "@portfolio/market-data";
import { backfillPortfolioHistory } from "../../src/services/backfill.js";
import { runRecomputeJobs } from "../../src/services/scheduler/recompute.js";
import {
  app,
  token,
  auth,
  mintReadPat,
  setupApiApp,
  teardownApiApp,
  seedUserAPortfolio,
} from "./api-fixture.js";

describe("auth + portfolios + transactions", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  beforeAll(async () => {
    await setupApiApp();
    await seedUserAPortfolio();
  });

  afterAll(async () => {
    await teardownApiApp();
  });

  it("FX-converts XIRR cash flows to the display currency (#A)", async () => {
    const { fxRates } = await import("@portfolio/db");
    const t = await token("xirr-fx-user"); // display currency defaults to IDR
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "USD cash", baseCurrency: "USD", cashCounted: true },
      })
    ).json().id;
    await app.db
      .insert(fxRates)
      .values({
        base: "USD",
        quote: "IDR",
        rate: "16000",
        date: toDateKey(new Date()),
      })
      .onConflictDoNothing();

    // A single foreign-currency deposit, no holdings → net worth is just the cash.
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "deposit",
        price: "1000",
        currency: "USD",
        executedAt: "2026-01-01T00:00:00.000Z",
      },
    });

    const nw = (await app.inject({ method: "GET", url: "/networth", headers: auth(t) })).json();

    // Cash 1000 USD → 16,000,000 IDR.
    expect(nw.netWorth).toBe("16000000");
    // The deposit flow is converted to IDR (−16,000,000) to match the IDR terminal
    // value, so the money-weighted return is ~0. Pre-fix the flow stayed −1000 (raw
    // USD) against a +16,000,000 terminal, yielding a wildly large bogus rate.
    expect(Math.abs(nw.xirr)).toBeLessThan(0.01);
  });

  it("fetches a single instrument and its price history", async () => {
    const t = await token("user-a");
    const [inst] = await app.db
      .insert(instruments)
      .values({
        symbol: "HIST",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Histco",
      })
      .returning();

    const one = await app.inject({
      method: "GET",
      url: `/instruments/${inst.id}`,
      headers: auth(t),
    });
    expect(one.statusCode).toBe(200);
    expect(one.json().symbol).toBe("HIST");

    // History returns an array (empty under the fixture provider, which has no history).
    const hist = await app.inject({
      method: "GET",
      url: `/instruments/${inst.id}/history?range=1y`,
      headers: auth(t),
    });
    expect(hist.statusCode).toBe(200);
    expect(Array.isArray(hist.json())).toBe(true);

    // Unknown instrument 404s (a fixed, non-existent UUID — deterministic).
    const missing = await app.inject({
      method: "GET",
      url: "/instruments/00000000-0000-0000-0000-000000000000/history",
      headers: auth(t),
    });
    expect(missing.statusCode).toBe(404);
  });

  it("serves only stored daily closes to a read-scoped PAT", async () => {
    const session = await token("history-reader");
    const headers = auth(await mintReadPat(session));
    const [inst, other, empty] = await app.db
      .insert(instruments)
      .values(
        ["HIST-STORED", "HIST-OTHER", "HIST-EMPTY"].map((symbol) => ({
          symbol,
          market: "IDX",
          assetClass: "equity" as const,
          currency: "IDR",
          name: symbol,
        })),
      )
      .returning();

    const now = new Date();
    vi.setSystemTime(now);
    const date = (offset: number) => {
      const day = new Date(now);
      day.setUTCDate(day.getUTCDate() + offset);
      return toDateKey(day);
    };
    const older = { date: date(-31), close: "99", currency: "IDR" };
    const boundary = { date: date(-30), close: "100.25", currency: "IDR" };
    const latest = { date: date(0), close: "105.50", currency: "IDR" };
    const future = { date: date(1), close: "110", currency: "IDR" };
    await app.db
      .insert(prices)
      .values([
        ...[latest, older, boundary, future].map((row) => ({ instrumentId: inst.id, ...row })),
        { instrumentId: other.id, ...latest, close: "200" },
      ]);

    const getMarketData = vi.spyOn(marketData, "getMarketData");
    const getHistory = vi.spyOn(MarketDataService.prototype, "getHistory");
    callCounts.clear();
    const historyUrl = `/instruments/${inst.id}/history`;
    for (const [url, expected] of [
      [`${historyUrl}?range=1mo`, [boundary, latest]],
      [`${historyUrl}?range=max`, [older, boundary, latest, future]],
      [`/instruments/${empty.id}/history`, []],
    ] as const) {
      const res = await app.inject({ url, headers });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual(expected);
    }

    const missing = await app.inject({
      url: "/instruments/00000000-0000-0000-0000-000000000000/history",
      headers,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: "instrument_not_found" });
    expect(getMarketData).not.toHaveBeenCalled();
    expect(getHistory).not.toHaveBeenCalled();
    expect(callCounts.size).toBe(0);

    const live = await app.inject({ url: `${historyUrl}?range=1mo`, headers: auth(session) });
    expect(live.statusCode).toBe(200);
    expect(live.json()).toEqual([]);
    expect(getMarketData).toHaveBeenCalledOnce();
    expect(getHistory).toHaveBeenCalledWith(
      { symbol: inst.symbol, market: "IDX", assetClass: "equity", currency: "IDR" },
      "1mo",
    );
  });

  it("isolates portfolios between users", async () => {
    const tA = await token("user-a");
    const tB = await token("user-b");
    const portfolioId = (
      await app.inject({ method: "GET", url: "/portfolios", headers: auth(tA) })
    ).json()[0].id;

    // user-b sees none of user-a's portfolios...
    const listB = await app.inject({ method: "GET", url: "/portfolios", headers: auth(tB) });
    expect(listB.json()).toHaveLength(0);

    // ...and cannot read user-a's transactions.
    const cross = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/transactions?all=1`,
      headers: auth(tB),
    });
    expect(cross.statusCode).toBe(404);
  });

  it("serves net-worth history from snapshots (per portfolio + aggregate)", async () => {
    const t = await token("hist-user");
    const mk = async (name: string) =>
      (
        await app.inject({
          method: "POST",
          url: "/portfolios",
          headers: auth(t),
          payload: { name, baseCurrency: "IDR" },
        })
      ).json().id;
    const p1 = await mk("H1");
    const p2 = await mk("H2");

    await app.db.insert(portfolioSnapshots).values([
      { portfolioId: p1, date: "2026-02-01", netWorth: "1000000", currency: "IDR" },
      { portfolioId: p1, date: "2026-02-02", netWorth: "1100000", currency: "IDR" },
      { portfolioId: p2, date: "2026-02-02", netWorth: "500000", currency: "IDR" },
    ]);

    // Per-portfolio history, ordered by date.
    const h1 = await app.inject({
      method: "GET",
      url: `/portfolios/${p1}/history?range=all`,
      headers: auth(t),
    });
    expect(h1.statusCode).toBe(200);
    expect(h1.json()).toMatchObject([
      { date: "2026-02-01", netWorth: "1000000" },
      { date: "2026-02-02", netWorth: "1100000" },
    ]);

    // Aggregate sums same-date snapshots across the user's portfolios.
    const agg = await app.inject({
      method: "GET",
      url: "/networth/history?range=all",
      headers: auth(t),
    });
    expect(agg.statusCode).toBe(200);
    expect(agg.json()).toMatchObject([
      { date: "2026-02-01", netWorth: "1000000" },
      { date: "2026-02-02", netWorth: "1600000" }, // 1,100,000 + 500,000
    ]);

    // A non-owner can't read the portfolio's history.
    const cross = await app.inject({
      method: "GET",
      url: `/portfolios/${p1}/history`,
      headers: auth(await token("user-b")),
    });
    expect(cross.statusCode).toBe(404);
  });

  it("keeps all-portfolios TWR near zero after a large buy at flat prices", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-02-07T12:00:00Z") });
    const headers = auth(await token("history-funded-buy"));
    const createPortfolio = async (name: string) => {
      const res = await app.inject({
        method: "POST",
        url: "/portfolios",
        headers,
        payload: { name, baseCurrency: "IDR", cashCounted: false },
      });
      expect(res.statusCode).toBe(201);
      return res.json().id as string;
    };
    const large = await createPortfolio("Large depot");
    const small = await createPortfolio("Small depot");
    const [instrument] = await app.db
      .insert(instruments)
      .values({
        symbol: "FUNDEDBUY",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Flat price equity",
      })
      .returning();
    const dates = Array.from({ length: 7 }, (_, i) => `2026-02-0${i + 1}`);
    await app.db
      .insert(prices)
      .values(
        dates.map((date) => ({ instrumentId: instrument.id, date, close: "1", currency: "IDR" })),
      );
    // The large buy costs 5,000 including a 15 fee. The price stays at 1.
    await app.db.insert(transactions).values(
      [
        { portfolioId: large, quantity: "100000", fees: "0", date: dates[0] },
        { portfolioId: small, quantity: "10", fees: "0", date: dates[0] },
        { portfolioId: small, quantity: "4985", fees: "15", date: dates[2] },
      ].map(({ date, ...buy }) => ({
        ...buy,
        type: "buy" as const,
        instrumentId: instrument.id,
        price: "1",
        currency: "IDR",
        executedAt: new Date(`${date}T00:00:00Z`),
      })),
    );
    const marketData = new MarketDataService([]);
    for (const id of [large, small]) {
      await backfillPortfolioHistory(app.db, marketData, 0, id);
    }

    const res = await app.inject({ method: "GET", url: "/networth/history?range=all", headers });
    expect(res.statusCode).toBe(200);
    const points = res.json<{ date: string; marketValue: string; pct: string }[]>();
    expect(points.map((point) => point.date)).toEqual(dates);
    const last = points.at(-1)!;
    expect(last.marketValue).toBe("104995");
    expect(Number(last.pct)).toBeCloseTo((-15 / 100010) * 100, 8);
  });

  it("includes benchmarkIndex/benchmarkPct on /portfolios/:id/history when the user has a benchmark configured", async () => {
    const t = await token("bm-overlay-user");
    await app.inject({ method: "GET", url: "/me", headers: auth(t) }); // upsert user
    const create = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "BM Overlay", baseCurrency: "IDR" },
    });
    const portfolioId = create.json().id as string;

    const [u] = await app.db
      .select({ id: schemaUsers.id })
      .from(schemaUsers)
      .where(eq(schemaUsers.authSub, "bm-overlay-user"))
      .limit(1);
    await app.db.insert(userBenchmarkSymbols).values({
      userId: u!.id,
      symbol: "^GSPC",
      displayName: "S&P 500",
      displayOrder: 0,
    });
    // The USD benchmark is converted into the IDR portfolio's currency at each date's
    // rate (#1020): 4500 → 4700 USD is +4.444%, but ×16000 → ×16200 IDR is +5.75%.
    const { fxRates } = await import("@portfolio/db");
    await app.db
      .insert(fxRates)
      .values(
        [
          ["2026-02-01", "16000"],
          ["2026-02-02", "16100"],
          ["2026-02-03", "16200"],
        ].map(([date, rate]) => ({ base: "USD", quote: "IDR", rate: rate!, date: date! })),
      )
      .onConflictDoUpdate({
        target: [fxRates.base, fxRates.quote, fxRates.date],
        set: { rate: sql`excluded.rate` },
      });
    await app.db.insert(benchmarkPrices).values([
      {
        userId: u!.id,
        symbol: "^GSPC",
        date: "2026-02-01",
        close: "4500",
        currency: "USD",
        source: "test",
      },
      {
        userId: u!.id,
        symbol: "^GSPC",
        date: "2026-02-02",
        close: "4600",
        currency: "USD",
        source: "test",
      },
      {
        userId: u!.id,
        symbol: "^GSPC",
        date: "2026-02-03",
        close: "4700",
        currency: "USD",
        source: "test",
      },
    ]);
    await app.db.insert(portfolioSnapshots).values([
      {
        portfolioId,
        date: "2026-02-01",
        netWorth: "1000000",
        marketValue: "1000000",
        effectiveFlow: "0",
        currency: "IDR",
      },
      {
        portfolioId,
        date: "2026-02-02",
        netWorth: "1050000",
        marketValue: "1050000",
        effectiveFlow: "0",
        currency: "IDR",
      },
      {
        portfolioId,
        date: "2026-02-03",
        netWorth: "1100000",
        marketValue: "1100000",
        effectiveFlow: "0",
        currency: "IDR",
      },
    ]);

    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/history?range=all`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as Array<{
      benchmarkIndex?: string;
      benchmarkPct?: string;
    }>;
    expect(body[0]).toHaveProperty("benchmarkIndex");
    expect(body[0]).toHaveProperty("benchmarkPct");
    expect(body[0].benchmarkIndex).toBe("100");
    expect(body[0].benchmarkPct).toBe("0");
    expect(Number(body[2].benchmarkPct)).toBeCloseTo(5.75, 6);
  });

  it("omits benchmarkIndex/benchmarkPct on /portfolios/:id/history when no benchmark is configured", async () => {
    const t = await token("bm-overlay-none-user");
    await app.inject({ method: "GET", url: "/me", headers: auth(t) });
    const create = await app.inject({
      method: "POST",
      url: "/portfolios",
      headers: auth(t),
      payload: { name: "No BM", baseCurrency: "IDR" },
    });
    const portfolioId = create.json().id as string;
    await app.db.insert(portfolioSnapshots).values([
      {
        portfolioId,
        date: "2026-02-01",
        netWorth: "1000000",
        marketValue: "1000000",
        effectiveFlow: "0",
        currency: "IDR",
      },
      {
        portfolioId,
        date: "2026-02-02",
        netWorth: "1100000",
        marketValue: "1100000",
        effectiveFlow: "0",
        currency: "IDR",
      },
    ]);

    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/history?range=all`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as Array<{
      benchmarkIndex?: string;
      benchmarkPct?: string;
    }>;
    expect(body[0].benchmarkIndex).toBeUndefined();
    expect(body[0].benchmarkPct).toBeUndefined();
  });

  it("serves 1D/7D net-worth history from intraday snapshots (per portfolio + aggregate)", async () => {
    const { portfolioIntradaySnapshots } = await import("@portfolio/db");
    const t = await token("intraday-hist-user");
    const mk = async (name: string) =>
      (
        await app.inject({
          method: "POST",
          url: "/portfolios",
          headers: auth(t),
          payload: { name, baseCurrency: "IDR" },
        })
      ).json().id;
    const p1 = await mk("IH1");
    const p2 = await mk("IH2");

    const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000);
    const daysAgo = (d: number) => new Date(Date.now() - d * 24 * 60 * 60 * 1000);
    const recent = hoursAgo(2); // within both 1d and 7d windows
    const midWeek = daysAgo(3); // within 7d but outside 1d
    const stale = daysAgo(10); // outside both windows

    await app.db.insert(portfolioIntradaySnapshots).values([
      { portfolioId: p1, capturedAt: stale, netWorth: "1", marketValue: "1", currency: "IDR" },
      {
        portfolioId: p1,
        capturedAt: midWeek,
        netWorth: "900000",
        marketValue: "900000",
        currency: "IDR",
      },
      {
        portfolioId: p1,
        capturedAt: recent,
        netWorth: "1000000",
        marketValue: "1000000",
        currency: "IDR",
      },
      {
        portfolioId: p2,
        capturedAt: recent,
        netWorth: "500000",
        marketValue: "500000",
        currency: "IDR",
      },
    ]);

    // 1D: only the "recent" point (2h ago) is in-window.
    const h1d = await app.inject({
      method: "GET",
      url: `/portfolios/${p1}/history?range=1d`,
      headers: auth(t),
    });
    expect(h1d.statusCode).toBe(200);
    const points1d = h1d.json();
    expect(points1d).toHaveLength(1);
    expect(points1d[0]).toMatchObject({ netWorth: "1000000", marketValue: "1000000" });
    expect(typeof points1d[0].at).toBe("string");

    // 7D: both the "recent" and "midWeek" points are in-window, ordered oldest first.
    const h7d = await app.inject({
      method: "GET",
      url: `/portfolios/${p1}/history?range=7d`,
      headers: auth(t),
    });
    expect(h7d.statusCode).toBe(200);
    const points7d = h7d.json();
    expect(points7d).toHaveLength(2);
    expect(points7d.map((p: { netWorth: string }) => p.netWorth)).toEqual(["900000", "1000000"]);

    // Aggregate 1D sums same-timestamp points across the user's portfolios.
    const agg1d = await app.inject({
      method: "GET",
      url: "/networth/history?range=1d",
      headers: auth(t),
    });
    expect(agg1d.statusCode).toBe(200);
    const aggPoints = agg1d.json();
    expect(aggPoints).toHaveLength(1);
    expect(aggPoints[0].netWorth).toBe("1500000"); // 1,000,000 + 500,000

    // A non-owner can't read the portfolio's intraday history either.
    const cross = await app.inject({
      method: "GET",
      url: `/portfolios/${p1}/history?range=1d`,
      headers: auth(await token("user-b")),
    });
    expect(cross.statusCode).toBe(404);
  });

  // Audit G8: the hero hides its 1D/7D chips until intraday history exists.
  it("reports intraday availability per user (needs >= 2 distinct captures)", async () => {
    const { portfolioIntradaySnapshots } = await import("@portfolio/db");
    const t = await token("intraday-status-user");
    const status = async (tok: string) => {
      const res = await app.inject({
        method: "GET",
        url: "/networth/intraday-status",
        headers: auth(tok),
      });
      expect(res.statusCode).toBe(200);
      return res.json();
    };
    expect(await status(t)).toEqual({ hasIntraday: false });
    // Direct DB writes (the intraday job) don't flush the derivation cache; the answer is
    // cached until a write request or the 60 s TTL, so flush by hand to simulate expiry.
    const { clearDerivationCache } = await import("../../src/lib/derivation-cache.js");

    const p = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "IS1", baseCurrency: "IDR" },
      })
    ).json().id;
    const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000);
    await app.db.insert(portfolioIntradaySnapshots).values({
      portfolioId: p,
      capturedAt: at(1),
      netWorth: "1",
      marketValue: "1",
      currency: "IDR",
    });
    clearDerivationCache();
    expect(await status(t)).toEqual({ hasIntraday: false });

    await app.db.insert(portfolioIntradaySnapshots).values({
      portfolioId: p,
      capturedAt: at(2),
      netWorth: "2",
      marketValue: "2",
      currency: "IDR",
    });
    expect(await status(t)).toEqual({ hasIntraday: false }); // still cached
    clearDerivationCache();
    expect(await status(t)).toEqual({ hasIntraday: true });
    // Another user's snapshots never count.
    expect(await status(await token("intraday-status-other"))).toEqual({ hasIntraday: false });
  });

  // Audit B12: the aggregate history sums were JS float additions serialised as strings.
  it("sums aggregate intraday and daily net worth with Decimal (0.1 + 0.2 = 0.3)", async () => {
    const { portfolioIntradaySnapshots } = await import("@portfolio/db");
    const t = await token("history-decimal-user");
    const mk = async (name: string) =>
      (
        await app.inject({
          method: "POST",
          url: "/portfolios",
          headers: auth(t),
          payload: { name, baseCurrency: "IDR" },
        })
      ).json().id;
    const p1 = await mk("HD1");
    const p2 = await mk("HD2");
    const capturedAt = new Date(Date.now() - 60 * 60 * 1000);
    await app.db.insert(portfolioIntradaySnapshots).values([
      { portfolioId: p1, capturedAt, netWorth: "0.1", marketValue: "0.1", currency: "IDR" },
      { portfolioId: p2, capturedAt, netWorth: "0.2", marketValue: "0.2", currency: "IDR" },
    ]);
    const intraday = await app.inject({
      method: "GET",
      url: "/networth/history?range=1d",
      headers: auth(t),
    });
    expect(intraday.statusCode).toBe(200);
    expect(intraday.json()[0]).toMatchObject({ netWorth: "0.3", marketValue: "0.3" });

    const date = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    await app.db.insert(portfolioSnapshots).values([
      {
        portfolioId: p1,
        date,
        netWorth: "0.1",
        marketValue: "0.1",
        effectiveFlow: "0",
        currency: "IDR",
      },
      {
        portfolioId: p2,
        date,
        netWorth: "0.2",
        marketValue: "0.2",
        effectiveFlow: "0",
        currency: "IDR",
      },
    ]);
    const daily = await app.inject({
      method: "GET",
      url: "/networth/history?range=1m",
      headers: auth(t),
    });
    expect(daily.statusCode).toBe(200);
    const point = daily.json().find((p: { date: string }) => p.date === date);
    expect(point.netWorth).toBe("0.3"); // float: "0.30000000000000004"
  });

  it("serves the rebuilt series once a recompute job finishes, inside the cache TTL", async () => {
    const t = await token("history-recompute-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Recompute", baseCurrency: "IDR", cashCounted: true },
      })
    ).json().id as string;
    const date = toDateKey(new Date(Date.now() - 3 * 86_400_000));
    // Written directly, so no request clears the cache and no job runs on its own.
    await app.db.insert(transactions).values({
      portfolioId,
      type: "deposit",
      price: "1000",
      currency: "IDR",
      executedAt: new Date(`${date}T00:00:00.000Z`),
    });
    await app.db
      .insert(portfolioSnapshots)
      .values({ portfolioId, date, netWorth: "1", currency: "IDR" });
    const firstNetWorth = async () =>
      (
        await app.inject({
          method: "GET",
          url: `/portfolios/${portfolioId}/history?range=all`,
          headers: auth(t),
        })
      ).json()[0].netWorth;

    expect(await firstNetWorth()).toBe("1");
    await runRecomputeJobs([{ data: { portfolioId, fromDate: date } }], {
      recompute: async (id, fromDate) =>
        backfillPortfolioHistory(app.db, new MarketDataService([]), 0, id, { fromDate }),
    });
    expect(await firstNetWorth()).toBe("1000");
  });

  it("computes XIRR performance from external cash flows", async () => {
    const t = await token("perf-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Perf", baseCurrency: "IDR", cashCounted: true },
      })
    ).json().id;

    const post = (payload: object) =>
      app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload,
      });
    await post({
      type: "deposit",
      price: "1000000",
      currency: "IDR",
      executedAt: "2025-01-01T00:00:00.000Z",
    });
    await post({
      type: "withdrawal",
      price: "100000",
      currency: "IDR",
      executedAt: "2025-07-01T00:00:00.000Z",
    });

    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/performance`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const perf = res.json();
    expect(perf.netWorth).toBe("900000"); // 1,000,000 deposited - 100,000 withdrawn
    expect(typeof perf.xirr).toBe("number");
    expect(Number.isFinite(perf.xirr)).toBe(true);
  });
});
