import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { instruments } from "@portfolio/db";
import { toDateKey } from "@portfolio/core";
import { app, token, auth, setupApiApp, teardownApiApp } from "./api-fixture.js";

describe("auth + portfolios + transactions", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeAll(async () => {
    await setupApiApp();
  });

  afterAll(async () => {
    await teardownApiApp();
  });

  it("aggregates net worth across a user's portfolios", async () => {
    const t = await token("nw-user");
    const mkPortfolio = async (name: string) =>
      (
        await app.inject({
          method: "POST",
          url: "/portfolios",
          headers: auth(t),
          payload: { name, baseCurrency: "IDR", cashCounted: true },
        })
      ).json().id;
    const p1 = await mkPortfolio("One");
    const p2 = await mkPortfolio("Two");

    // BBCA priced 9500 by the fixture; distinct market avoids the IDX clash.
    const [bbca] = await app.db
      .insert(instruments)
      .values({
        symbol: "BBCA",
        market: "JKSE",
        assetClass: "equity",
        currency: "IDR",
        name: "BCA",
      })
      .returning();

    const post = (portfolioId: string, payload: object) =>
      app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload,
      });
    await post(p1, {
      type: "deposit",
      price: "2000000",
      currency: "IDR",
      executedAt: "2026-01-01T00:00:00.000Z",
    });
    await post(p1, {
      type: "buy",
      instrumentId: bbca.id,
      quantity: "100",
      price: "9000",
      currency: "IDR",
      executedAt: "2026-01-02T00:00:00.000Z",
    });
    await post(p2, {
      type: "deposit",
      price: "1000000",
      currency: "IDR",
      executedAt: "2026-01-01T00:00:00.000Z",
    });
    await post(p2, {
      type: "buy",
      instrumentId: bbca.id,
      quantity: "50",
      price: "9000",
      currency: "IDR",
      executedAt: "2026-01-02T00:00:00.000Z",
    });

    const res = await app.inject({ method: "GET", url: "/networth", headers: auth(t) });
    expect(res.statusCode).toBe(200);
    const nw = res.json();
    expect(nw.portfolioCount).toBe(2);
    // P1: cash 1,100,000 + 100×9500 = 2,050,000; P2: 550,000 + 50×9500 = 1,025,000.
    expect(nw.netWorth).toBe("3075000");
    expect(nw.cash.IDR).toBe("1650000"); // 1,100,000 + 550,000
    const merged = nw.holdings.find((h: { instrumentId: string }) => h.instrumentId === bbca.id);
    expect(merged.quantity).toBe("150"); // 100 + 50 across portfolios
    expect(merged.instrument.symbol).toBe("BBCA");
  });

  it("reports an income outlook: upcoming coupons + trailing yield", async () => {
    const t = await token("income-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Bonds", baseCurrency: "IDR" },
      })
    ).json().id;

    // A bond maturing in ~100 days (so its maturity coupon is the only one inside
    // the 12-month horizon), valued at par since no live quote exists.
    const maturity = toDateKey(new Date(Date.now() + 100 * 86_400_000));
    const recentCoupon = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const [bond] = await app.db
      .insert(instruments)
      .values({
        symbol: "ORI-T",
        market: "IDX",
        assetClass: "bond",
        currency: "IDR",
        name: "ORI Test",
        faceValue: "1000000",
        couponRate: "0.06",
        couponSchedule: "semiannual",
        maturityDate: maturity,
      })
      .returning();

    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: bond.id,
        quantity: "10",
        price: "1000000",
        currency: "IDR",
        executedAt: "2026-01-05T00:00:00.000Z",
      },
    });
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "coupon",
        instrumentId: bond.id,
        quantity: "0",
        price: "300000",
        currency: "IDR",
        executedAt: recentCoupon,
      },
    });

    const res = await app.inject({
      method: "GET",
      url: "/networth/income",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    // One upcoming coupon (the maturity payment), 1,000,000 × 10 × 0.06 ÷ 2.
    expect(body.upcoming).toHaveLength(1);
    expect(body.upcoming[0]).toMatchObject({ symbol: "ORI-T", amount: "300000" });

    // Trailing yield: 300,000 income over par value 10,000,000 = 0.03; yield-on-cost
    // is the same since the bond was bought at par.
    const y = body.yields.find((r: { instrumentId: string }) => r.instrumentId === bond.id);
    expect(y).toMatchObject({
      trailingIncome: "300000",
      marketValue: "10000000",
      costBasis: "10000000",
      yield: "0.03",
      yieldOnCost: "0.03",
    });

    // Aggregated stats are derived from the single coupon event.
    expect(body.events).toHaveLength(1);
    expect(body.events[0]).toMatchObject({ type: "coupon", amount: "300000", symbol: "ORI-T" });
    expect(body.lifetimeTotal).toBe("300000");
    expect(body.ttm).toBe("300000");
    expect(body.byYear).toEqual([
      // A coupon is an instrument's payment, not cash interest.
      { year: "2026", total: "300000", paymentCount: 1, taxWithheld: "0", cashInterest: "0" },
    ]);
    // Forecast = TTM dividends (none) + the upcoming coupon (300,000).
    expect(body.forecastNextYear).toBe("300000");
    expect(body.byCurrency).toContainEqual({
      currency: "IDR",
      totalNative: "300000",
      totalNormalized: "300000",
    });

    // The per-portfolio twin returns the same stats for this lone portfolio.
    const scoped = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/income`,
      headers: auth(t),
    });
    expect(scoped.statusCode).toBe(200);
    expect(scoped.json().lifetimeTotal).toBe("300000");

    // Ownership is enforced.
    const other = await token("income-intruder");
    const denied = await app.inject({
      method: "GET",
      url: `/portfolios/${portfolioId}/income`,
      headers: auth(other),
    });
    expect(denied.statusCode).toBe(404);
  });

  it("upcoming rows carry the instrument's market + assetClass (#602)", async () => {
    // The income-calendar UI uses <InstrumentLogo> on day cells, which needs the same
    // market+assetClass pair that `InstrumentYield` already exposes — project it onto
    // each upcoming row at the API layer so the web side never has to do an extra
    // instrument-meta roundtrip per row.
    const t = await token("income-logo-meta-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Logo meta", baseCurrency: "IDR" },
      })
    ).json().id;

    const maturity = toDateKey(new Date(Date.now() + 100 * 86_400_000));
    const recentCoupon = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const [bond] = await app.db
      .insert(instruments)
      .values({
        symbol: "META-602",
        market: "IDX",
        assetClass: "bond",
        currency: "IDR",
        name: "Meta bond 602",
        faceValue: "1000000",
        couponRate: "0.06",
        couponSchedule: "semiannual",
        maturityDate: maturity,
      })
      .returning();

    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: bond.id,
        quantity: "10",
        price: "1000000",
        currency: "IDR",
        executedAt: "2026-01-05T00:00:00.000Z",
      },
    });
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "coupon",
        instrumentId: bond.id,
        quantity: "0",
        price: "300000",
        currency: "IDR",
        executedAt: recentCoupon,
      },
    });

    const res = await app.inject({
      method: "GET",
      url: "/networth/income",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.upcoming.length).toBeGreaterThan(0);
    for (const row of body.upcoming as { symbol: string; market: string; assetClass: string }[]) {
      expect(row.symbol).toBe("META-602");
      expect(row.market).toBe("IDX");
      expect(row.assetClass).toBe("bond");
    }
  });

  it("surfaces the clean displayName on yields/events/byInstrument when set on the instrument (#480)", async () => {
    // MSFT-shaped fixture: a raw broker-style name that the displayName enrichment
    // is meant to clean up. The income response must prefer displayName everywhere a
    // name appears, so the UI doesn't have to fall back to the dirty string.
    // Uses a bond (faceValue → marketValue, no fixture price required) so the
    // yield denominator is non-zero regardless of the market-data provider.
    const t = await token("income-displayname-user");
    await app.inject({ method: "GET", url: "/me", headers: auth(t) });
    await app.inject({
      method: "PATCH",
      url: "/me",
      headers: auth(t),
      payload: { displayCurrency: "usd" },
    });
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "DisplayName test", baseCurrency: "USD" },
      })
    ).json().id;

    const maturity = toDateKey(new Date(Date.now() + 100 * 86_400_000));
    const recentCoupon = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const [bond] = await app.db
      .insert(instruments)
      .values({
        symbol: "DN480",
        market: "IDX",
        assetClass: "bond",
        currency: "USD",
        name: "DN480 RAW BROKER NAME",
        displayName: "DisplayName Test Bond",
        faceValue: "1000000",
        couponRate: "0.06",
        couponSchedule: "semiannual",
        maturityDate: maturity,
      })
      .returning();

    // Buy the bond so summary.holdings includes it (par valuation → marketValueDisplay).
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: bond.id,
        quantity: "10",
        price: "1000000",
        currency: "USD",
        executedAt: "2026-01-05T00:00:00.000Z",
      },
    });

    // A coupon within the trailing 12-month window — populates events, byInstrument,
    // and (via par valuation) the yields row.
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "coupon",
        instrumentId: bond.id,
        quantity: "0",
        price: "30000",
        currency: "USD",
        executedAt: recentCoupon,
      },
    });

    const res = await app.inject({
      method: "GET",
      url: "/networth/income",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    // Top contributors (byInstrument) — displayName surfaces here.
    expect(body.byInstrument).toHaveLength(1);
    expect(body.byInstrument[0]).toMatchObject({
      symbol: "DN480",
      displayName: "DisplayName Test Bond",
    });

    // Event log — displayName rides along with the historical event.
    expect(body.events).toHaveLength(1);
    expect(body.events[0]).toMatchObject({
      symbol: "DN480",
      displayName: "DisplayName Test Bond",
    });

    // Trailing yield row — displayName here is the headline fix for #480.
    expect(body.yields).toHaveLength(1);
    expect(body.yields[0]).toMatchObject({
      symbol: "DN480",
      displayName: "DisplayName Test Bond",
    });
  });

  it("counts cash interest in the income totals and still shows it as a subtotal", async () => {
    // Freeze the clock: the rest-of-year share depends on today, and the fixture's 2026 dates
    // are year-bound.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-07-01T00:00:00Z") });
    const { fxRates } = await import("@portfolio/db");
    const t = await token("income-interest-user");
    await app.inject({ method: "GET", url: "/me", headers: auth(t) }); // upsert
    // /networth/income uses the user's displayCurrency; /portfolios/:id/income uses
    // the portfolio's baseCurrency. Align both to EUR so a single set of expected
    // totals holds for both endpoints below.
    await app.inject({
      method: "PATCH",
      url: "/me",
      headers: auth(t),
      payload: { displayCurrency: "eur" },
    });
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Interest test", baseCurrency: "EUR" },
      })
    ).json().id;

    const [instr] = await app.db
      .insert(instruments)
      .values({
        symbol: "INTTEST",
        market: "XETRA",
        assetClass: "equity",
        currency: "EUR",
        name: "Interest Test Co",
      })
      .returning();

    const post = (payload: object) =>
      app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload,
      });

    // One dividend (position-linked) this year.
    await post({
      type: "dividend",
      instrumentId: instr.id,
      quantity: "0",
      price: "246.72",
      currency: "EUR",
      executedAt: "2026-03-01T00:00:00.000Z",
    });

    // Cash interest — no instrument, same-currency (EUR) for the base case.
    await post({
      type: "interest",
      price: "20.00",
      currency: "EUR",
      executedAt: "2026-02-01T00:00:00.000Z",
    });
    await post({
      type: "interest",
      price: "13.04",
      currency: "EUR",
      executedAt: "2026-04-01T00:00:00.000Z",
    });

    // A second, multi-currency interest payment guards the FX-prefetch widening —
    // its currency (USD) never appears among the dividend transactions.
    await app.db
      .insert(fxRates)
      .values({
        base: "USD",
        quote: "EUR",
        rate: "0.9",
        date: toDateKey(new Date()),
      })
      .onConflictDoNothing();
    await post({
      type: "interest",
      price: "10.00",
      currency: "USD",
      executedAt: "2026-05-01T00:00:00.000Z",
    });

    for (const url of ["/networth/income", `/portfolios/${portfolioId}/income`]) {
      const res = await app.inject({ method: "GET", url, headers: auth(t) });
      expect(res.statusCode).toBe(200);
      const body = res.json();

      // Interest subtotal: 20.00 + 13.04 + (10.00 × 0.9) = 42.04, all in the display
      // currency — FX-converted even though USD never fed the dividend set.
      expect(body.interest).toMatchObject({
        ytd: "42.04",
        ttm: "42.04",
        lifetime: "42.04",
        currency: "EUR",
      });

      // The headline is the one income figure (#1167): dividend + all interest = 246.72 + 42.04.
      expect(body.thisYear).toBe("288.76");
      // The forecasts carry the 42.04 of cash interest forward beside the securities' own.
      expect(body.forecastNextYearCashInterest).toBe("42.04");
      // The fixture's dividend has quantity 0 (no next-year projection): only the interest remains.
      expect(Number(body.forecastNextYear)).toBeCloseTo(42.04, 6);
      // 183 of 365 days remain after 1 July: 42.04 × 183 / 365.
      expect(Number(body.forecastRestOfYearCashInterest)).toBeCloseTo((42.04 * 183) / 365, 4);
      expect(body.ttm).toBe("288.76");
      expect(body.lifetimeTotal).toBe("288.76");
      expect(body.byYear).toEqual([
        // All three interest rows have no instrument: 20 + 13.04 + 9.00 = 42.04 of cash interest.
        {
          year: "2026",
          total: "288.76",
          paymentCount: 4,
          taxWithheld: "0",
          cashInterest: "42.04",
        },
      ]);
      // EUR: dividend 246.72 + interest 20 + 13.04; USD: the 10.00 interest, 9.00 in EUR.
      expect(body.byCurrency).toEqual(
        expect.arrayContaining([
          { currency: "EUR", totalNative: "279.76", totalNormalized: "279.76" },
          { currency: "USD", totalNative: "10", totalNormalized: "9" },
        ]),
      );
      // The per-instrument bars stay about securities: the dividend alone is 100% of them.
      expect(body.byInstrument).toHaveLength(1);
      expect(body.byInstrument[0]).toMatchObject({ total: "246.72", pct: 1 });

      // No interest row leaks into the dividend/coupon payment log.
      expect(body.events).toHaveLength(1);
      expect(body.events.some((e: { type: string }) => e.type === "interest")).toBe(false);
    }
  });

  it("normalizes income yields for a non-display-currency holding (#93)", async () => {
    const { fxRates } = await import("@portfolio/db");
    const t = await token("income-fx-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "USD income", baseCurrency: "IDR" },
      })
    ).json().id;

    // USD instrument priced 9500 by the fixture (by symbol), USD→IDR at 16000.
    const [us] = await app.db
      .insert(instruments)
      .values({
        symbol: "BBCA",
        market: "NASDAQ",
        assetClass: "equity",
        currency: "USD",
        name: "BCA (USD)",
      })
      .returning();
    await app.db
      .insert(fxRates)
      .values({
        base: "USD",
        quote: "IDR",
        rate: "16000",
        date: toDateKey(new Date()),
      })
      .onConflictDoNothing();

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
    // A recent dividend of 100 USD (inside the trailing-12-month window).
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "dividend",
        instrumentId: us.id,
        quantity: "0",
        price: "100",
        currency: "USD",
        executedAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
      },
    });

    const body = (
      await app.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/income`,
        headers: auth(t),
      })
    ).json();

    const y = body.yields.find((r: { instrumentId: string }) => r.instrumentId === us.id);
    // Everything in the display currency (IDR): income 100×16000, value/cost 95000×16000.
    expect(y.trailingIncome).toBe("1600000");
    expect(y.marketValue).toBe("1520000000");
    expect(y.costBasis).toBe("1520000000");
    // Yields divide like-for-like, so the FX rate cancels: 100 / 95000 ≈ 0.00105.
    // (Pre-fix this divided IDR income by USD value and was ~16000× too large.)
    expect(Number(y.yield)).toBeCloseTo(100 / 95000, 8);
    expect(Number(y.yieldOnCost)).toBeCloseTo(100 / 95000, 8);
  });

  it("keeps one user's merger out of another user's income outlook", async () => {
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    const [from, to] = await app.db
      .insert(instruments)
      .values(
        ["MRGX", "MRGY"].map((symbol) => ({
          symbol,
          market: "XETRA",
          assetClass: "equity" as const,
          currency: "IDR",
          name: symbol,
        })),
      )
      .returning();
    const setup = async (sub: string) => {
      const t = await token(sub);
      const portfolioId = (
        await app.inject({
          method: "POST",
          url: "/portfolios",
          headers: auth(t),
          payload: { name: "Merger income", baseCurrency: "IDR" },
        })
      ).json().id as string;
      const post = async (payload: object) => {
        const res = await app.inject({
          method: "POST",
          url: `/portfolios/${portfolioId}/transactions`,
          headers: auth(t),
          payload: { instrumentId: from!.id, currency: "IDR", ...payload },
        });
        expect(res.statusCode).toBe(201);
      };
      await post({ type: "buy", quantity: "10", price: "1000", executedAt: daysAgo(500) });
      for (const n of [330, 240, 150, 60]) {
        await post({ type: "dividend", quantity: "0", price: "500", executedAt: daysAgo(n) });
      }
      return { t, portfolioId };
    };
    const owner = await setup("merge-income-1");
    const other = await setup("merge-income-2");
    const get = async (url: string) => {
      const res = await app.inject({ method: "GET", url, headers: auth(other.t) });
      expect(res.statusCode).toBe(200);
      return res.json();
    };
    const depotUrl = `/portfolios/${other.portfolioId}/income`;
    const networthBefore = await get("/networth/income");
    const depotBefore = await get(depotUrl);
    expect(depotBefore.upcoming.length).toBeGreaterThan(0);

    const merger = await app.inject({
      method: "POST",
      url: `/portfolios/${owner.portfolioId}/mergers`,
      headers: auth(owner.t),
      payload: {
        fromInstrumentId: from!.id,
        toInstrumentId: to!.id,
        outQty: "10",
        inQty: "5",
        executedAt: daysAgo(30),
        taxable: true,
        marketValue: "15000",
      },
    });
    expect(merger.statusCode).toBe(201);

    expect(await get("/networth/income")).toEqual(networthBefore);
    expect(await get(depotUrl)).toEqual(depotBefore);
  });

  it("reports per-instrument lifetime payment count and withheld tax on income events", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-07-01T00:00:00Z") });
    const t = await token("income-count-tax-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Count and tax", baseCurrency: "IDR" },
      })
    ).json().id;

    const [instr] = await app.db
      .insert(instruments)
      .values({
        symbol: "LIFCNT",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Lifetime count",
      })
      .returning();

    const post = (payload: object) =>
      app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload,
      });

    // Older than three years: counted in byInstrument.paymentCount, trimmed from events.
    await post({
      type: "dividend",
      instrumentId: instr!.id,
      quantity: "0",
      price: "50",
      currency: "IDR",
      executedAt: "2021-03-01T00:00:00.000Z",
    });
    // Recent rows: one with stored tax, one with none.
    await post({
      type: "dividend",
      instrumentId: instr!.id,
      quantity: "0",
      price: "100",
      tax: "0.69",
      currency: "IDR",
      executedAt: "2026-03-01T00:00:00.000Z",
    });
    await post({
      type: "dividend",
      instrumentId: instr!.id,
      quantity: "0",
      price: "200",
      currency: "IDR",
      executedAt: "2026-02-01T00:00:00.000Z",
    });

    const res = await app.inject({
      method: "GET",
      url: "/networth/income",
      headers: auth(t),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.byInstrument).toHaveLength(1);
    expect(body.byInstrument[0]).toMatchObject({
      instrumentId: instr!.id,
      total: "350",
      paymentCount: 3,
    });
    expect(body.events).toHaveLength(2);
    const withTax = body.events.find((e: { amount: string }) => e.amount === "100");
    expect(withTax).toMatchObject({ tax: "0.69" });
    const withoutTax = body.events.find((e: { amount: string }) => e.amount === "200");
    expect(withoutTax).toBeDefined();
    expect(withoutTax).not.toHaveProperty("tax");

    // The lazy events-year producer carries the same tax field.
    const yearRes = await app.inject({
      method: "GET",
      url: "/networth/income?eventsYear=2026",
      headers: auth(t),
    });
    expect(yearRes.statusCode).toBe(200);
    const yearEvents = yearRes.json().events as { amount: string; tax?: string }[];
    expect(yearEvents.find((e) => e.amount === "100")?.tax).toBe("0.69");
    const yearWithoutTax = yearEvents.find((e) => e.amount === "200");
    expect(yearWithoutTax).toBeDefined();
    expect(yearWithoutTax).not.toHaveProperty("tax");
  });
});
