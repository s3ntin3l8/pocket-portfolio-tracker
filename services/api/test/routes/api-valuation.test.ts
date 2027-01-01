import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { instruments, prices } from "@portfolio/db";
import { toDateKey } from "@portfolio/core";
import { loadLedger } from "../integrity/ledger.js";
import { financedSaleLedger } from "../integrity/ledgers/financed-sale.js";
import {
  app,
  token,
  auth,
  setupApiApp,
  teardownApiApp,
  seedUserAPortfolio,
  seedUserAHolding,
} from "./api-fixture.js";

describe("auth + portfolios + transactions", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeAll(async () => {
    await setupApiApp();
    await seedUserAPortfolio();
    await seedUserAHolding();
  });

  afterAll(async () => {
    await teardownApiApp();
  });

  it("reports realized gain net of financing after a full sale in total-paid mode", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(financedSaleLedger.asOf) });
    const { headers, portfolioIds } = await loadLedger(app, token, financedSaleLedger);
    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioIds.full}/summary?costBasis=total_paid`,
      headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      totalCost: "0",
      totalUnrealizedPnL: "0",
      totalRealizedPnL: "1500",
      gain: { costOfOpen: "0", unrealized: "0", realized: "1500" },
    });
  });

  it("values the portfolio via /summary (priced by market data)", async () => {
    const t = await token("user-a");
    const portfolioId = (
      await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) })
    ).json()[0].id;

    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/summary`,
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const summary = res.json();
    // BBCA priced at 9500 by the fixture provider → 100 * 9500 market value.
    expect(summary.totalMarketValue).toBe("950000");
    expect(summary.holdings[0].marketValue).toBe("950000");
    expect(summary.holdings[0].instrument).toMatchObject({
      symbol: "BBCA",
      name: "BCA",
      assetClass: "equity",
      unit: "shares",
      market: "IDX",
      sector: null,
    });
    expect(summary.totalUnrealizedPnL).toBe("0");
    // Default boundary is cash-outside: uninvested (here negative) cash is excluded, so
    // net worth is the securities sleeve only. This also avoids the negative-cash artifact
    // from importing buys without their funding deposit.
    expect(summary.cash.IDR).toBeUndefined();
    expect(summary.netWorth).toBe("950000");
    // Day change from the fixture's prior close (BBCA 9000 → 9500): 100 × 500.
    expect(summary.holdings[0].previousClose).toBe("9000");
    expect(summary.holdings[0].dayChange).toBe("50000");
    expect(summary.totalDayChange).toBe("50000");
  });

  it("attaches a per-holding sparkline series on /summary and /networth", async () => {
    const t = await token("user-a");
    const portfolioId = (
      await app.inject({ method: "GET", url: "/portfolios", headers: auth(t) })
    ).json()[0].id;

    const [bbca] = await app.db.select().from(instruments).where(eq(instruments.symbol, "BBCA"));
    // Seed three stored daily closes (ascending).
    await app.db.insert(prices).values([
      { instrumentId: bbca.id, date: "2026-01-13", close: "9000", currency: "IDR" },
      { instrumentId: bbca.id, date: "2026-01-14", close: "9200", currency: "IDR" },
      { instrumentId: bbca.id, date: "2026-01-15", close: "9500", currency: "IDR" },
    ]);

    const summary = (
      await app.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/summary`,
        headers: auth(t),
      })
    ).json();
    // Ordered oldest→newest and attached to the held instrument.
    expect(summary.holdings[0].sparkline).toEqual([9000, 9200, 9500]);

    // The aggregate net-worth path rebuilds holdings — the series must survive there too.
    const networth = (
      await app.inject({ method: "GET", url: "/networth", headers: auth(t) })
    ).json();
    const bbcaHolding = networth.holdings.find(
      (h: { instrumentId: string }) => h.instrumentId === bbca.id,
    );
    expect(bbcaHolding.sparkline).toEqual([9000, 9200, 9500]);
  });

  it("returns 404 for gold when no live provider is configured (no fixture gold price)", async () => {
    const t = await token("user-a");
    const res = await app.inject({
      method: "GET",
      url: "/quotes?symbol=GOLD&market=XAU&assetClass=gold&currency=IDR",
      headers: auth(t),
    });
    // No fixture gold price and no live provider in tests → quote unavailable.
    expect(res.statusCode).toBe(404);

    // Unknown symbol → also no provider.
    const missing = await app.inject({
      method: "GET",
      url: "/quotes?symbol=NOPE&market=XAU&assetClass=gold&currency=IDR",
      headers: auth(t),
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error).toBe("quote_unavailable");

    // Requires auth.
    const anon = await app.inject({
      method: "GET",
      url: "/quotes?symbol=GOLD&market=XAU&assetClass=gold&currency=IDR",
    });
    expect(anon.statusCode).toBe(401);
  });

  it("values bonds at par (face value) when there is no market price", async () => {
    const t = await token("bond-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Bonds", baseCurrency: "IDR" },
      })
    ).json().id;

    const [sr] = await app.db
      .insert(instruments)
      .values({
        symbol: "SR021", // not in the fixture → no market price
        market: "IDX",
        assetClass: "bond",
        unit: "units",
        currency: "IDR",
        name: "Sukuk Ritel 021",
        faceValue: "1000000",
      })
      .returning();
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: sr.id,
        quantity: "5",
        price: "1000000",
        currency: "IDR",
        executedAt: "2026-01-10T00:00:00.000Z",
      },
    });

    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/summary`,
      headers: auth(t),
    });
    const summary = res.json();
    const bond = summary.holdings.find((h: { instrumentId: string }) => h.instrumentId === sr.id);
    expect(bond.price).toBe("1000000"); // valued at par
    expect(bond.marketValue).toBe("5000000"); // 5 units × 1,000,000
  });

  it("a bond created via POST /instruments (not a raw DB insert) is priced at par and counted in net worth", async () => {
    // Regression guard for the gap this feature closes: before the write path existed,
    // instrumentInputSchema silently stripped faceValue/couponRate/couponSchedule/
    // maturityDate, so an app-created bond had faceValue=null, never got a par price,
    // and vanished from summary.netWorth entirely (excluded, not shown at cost).
    const t = await token("bond-writepath-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Bonds WP", baseCurrency: "IDR" },
      })
    ).json().id;

    const created = (
      await app.inject({
        method: "POST",
        url: "/instruments",
        headers: auth(t),
        payload: {
          symbol: "SR021T3-WP", // not in the fixture → no market price, must fall to par
          market: "IDX",
          assetClass: "bond",
          unit: "units",
          currency: "IDR",
          name: "Sukuk Negara Ritel seri SR021T3",
          faceValue: "1000000",
          couponRate: "0.0635",
          couponSchedule: "monthly",
          maturityDate: "2027-09-10",
        },
      })
    ).json();
    expect(created.faceValue).toBe("1000000"); // the write path actually persisted it

    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: created.id,
        quantity: "10",
        price: "1000000",
        currency: "IDR",
        executedAt: "2026-01-10T00:00:00.000Z",
      },
    });

    const res = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/summary`,
      headers: auth(t),
    });
    const summary = res.json();
    const bond = summary.holdings.find(
      (h: { instrumentId: string }) => h.instrumentId === created.id,
    );
    expect(bond).toBeDefined();
    expect(bond.marketValue).toBe("10000000"); // 10 units × 1,000,000, at par
    // Included in net worth, not silently excluded like an unpriced holding.
    expect(Number(summary.netWorth)).toBeGreaterThanOrEqual(10_000_000);
  });

  it("a manual price overrides par valuation, and clearing it reverts to par", async () => {
    const t = await token("bond-manual-price-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Bonds MP", baseCurrency: "IDR" },
      })
    ).json().id;

    const created = (
      await app.inject({
        method: "POST",
        url: "/instruments",
        headers: auth(t),
        payload: {
          symbol: "SR031T3-MP", // not in the fixture → no market price
          market: "IDX",
          assetClass: "bond",
          unit: "units",
          currency: "IDR",
          name: "Sukuk Negara Ritel seri SR031T3",
          faceValue: "1000000",
        },
      })
    ).json();

    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: created.id,
        quantity: "10",
        price: "1000000",
        currency: "IDR",
        executedAt: "2026-01-10T00:00:00.000Z",
      },
    });

    async function summaryFor(id: string) {
      const res = await app.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/summary`,
        headers: auth(t),
      });
      return res.json().holdings.find((h: { instrumentId: string }) => h.instrumentId === id);
    }

    // Before any manual price: valued at par.
    expect((await summaryFor(created.id)).marketValue).toBe("10000000");

    // Set a manual price at 101.35% of nominal → 10,135,000 total for 10 units.
    const setRes = await app.inject({
      method: "PUT",
      url: `/instruments/${created.id}/manual-price`,
      headers: auth(t),
      payload: { price: "1013500" },
    });
    expect(setRes.statusCode).toBe(200);
    expect((await summaryFor(created.id)).marketValue).toBe("10135000");

    // Clearing it reverts to par.
    await app.inject({
      method: "PUT",
      url: `/instruments/${created.id}/manual-price`,
      headers: auth(t),
      payload: { price: null },
    });
    expect((await summaryFor(created.id)).marketValue).toBe("10000000");
  });

  it("converts a non-base-currency holding via cached FX into the display currency", async () => {
    const { fxRates } = await import("@portfolio/db");
    const t = await token("fx-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "USD book", baseCurrency: "IDR" },
      })
    ).json().id;

    // A holding priced in USD; the fixture prices "BBCA" at 9500 (in the ref currency).
    // Symbol "BBCA" (fixture price 9500) on a distinct market to avoid the
    // (market, symbol) uniqueness clash with the IDX instrument above.
    const [us] = await app.db
      .insert(instruments)
      .values({
        symbol: "BBCA",
        market: "NYSE",
        assetClass: "equity",
        currency: "USD",
        name: "BCA (USD)",
      })
      .returning();
    await app.db.insert(fxRates).values({
      base: "USD",
      quote: "IDR",
      rate: "16000",
      date: toDateKey(new Date()),
    });

    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: us.id,
        quantity: "10",
        price: "9500",
        currency: "USD",
        executedAt: "2026-01-10T00:00:00.000Z",
      },
    });

    const summary = (
      await app.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/summary`,
        headers: auth(t),
      })
    ).json();
    // Per-holding market value stays in USD; the total is converted to IDR.
    expect(summary.holdings[0].marketValue).toBe("95000"); // 10 × 9500 USD
    expect(summary.totalMarketValue).toBe("1520000000"); // × 16000 IDR/USD
  });

  it("keeps allocation shares at 100% when a cash-inside portfolio has negative cash", async () => {
    const t = await token("overdraft-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Margin book", baseCurrency: "IDR", cashCounted: true },
      })
    ).json().id;
    const [bbca] = await app.db
      .select()
      .from(instruments)
      .where(and(eq(instruments.market, "IDX"), eq(instruments.symbol, "BBCA")));

    for (const payload of [
      { type: "deposit", quantity: "1", price: "760000" },
      { type: "buy", instrumentId: bbca!.id, quantity: "100", price: "9500" },
    ]) {
      const created = await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: { ...payload, currency: "IDR", executedAt: "2026-01-10T00:00:00.000Z" },
      });
      expect(created.statusCode).toBe(201);
    }

    const res = await app.inject({ method: "GET", url: "/networth", headers: auth(t) });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.cash.IDR).toBe("-190000");
    expect(body.netWorth).toBe("760000");
    const total = body.allocation.byAssetClass.reduce(
      (acc: number, x: { pct: number }) => acc + x.pct,
      0,
    );
    expect(total).toBeCloseTo(100, 2);
  });
});
