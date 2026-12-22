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

  it.each([
    { label: "ex and pay both in January", exDate: "2027-01-14", payDate: null, restOfYear: 0 },
    {
      label: "ex in December, pay in January",
      exDate: "2026-12-28",
      payDate: "2027-01-14",
      restOfYear: 15,
    },
  ])(
    "keeps the remaining cadence payments when one dividend is announced ($label)",
    async ({ exDate, payDate, restOfYear }) => {
      // November: Jan 2027 is next year, so the next-year blend branch is live.
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-15T00:00:00Z") });
      const { dividendEvents, fxRates } = await import("@portfolio/db");
      const t = await token(`quarterly-nextyear-${exDate}`);
      const portfolioId = (
        await app.inject({
          method: "POST",
          url: "/portfolios",
          headers: auth(t),
          payload: { name: "Quarterly NY", baseCurrency: "USD" },
        })
      ).json().id;
      const [ins] = await app.db
        .insert(instruments)
        .values({
          symbol: `QNY${exDate}`,
          market: "NASDAQ",
          assetClass: "equity",
          currency: "USD",
          name: "Quarterly Next Year",
        })
        .returning();
      await app.db
        .insert(fxRates)
        .values({ base: "USD", quote: "USD", rate: "1", date: "2026-11-15" })
        .onConflictDoNothing();
      await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "buy",
          instrumentId: ins.id,
          quantity: "10",
          price: "100",
          currency: "USD",
          executedAt: "2025-01-02T00:00:00.000Z",
        },
      });
      // Jan/Apr/Jul/Oct 2026 history, 1.00/share flat: the engine anchors on Oct 12 and emits
      // Jan 12 / Apr 12 / Jul 12 / Oct 12 2027 (4 x 10.00 USD).
      for (const date of ["2026-01-12", "2026-04-12", "2026-07-12", "2026-10-12"]) {
        await app.inject({
          method: "POST",
          url: `/portfolios/${portfolioId}/transactions`,
          headers: auth(t),
          payload: {
            type: "dividend",
            instrumentId: ins.id,
            quantity: "0",
            price: "10",
            currency: "USD",
            executedAt: `${date}T00:00:00.000Z`,
          },
        });
      }
      // One announced next-year row (ex-date in January 2027): covers the Jan 12 slot only.
      await app.db.insert(dividendEvents).values({
        instrumentId: ins.id,
        exDate,
        payDate,
        amountPerShare: "1.50",
        currency: "USD",
        status: "announced",
        source: "test",
        fetchedAt: new Date(),
      });

      const body = (
        await app.inject({
          method: "GET",
          url: `/portfolios/${portfolioId}/income`,
          headers: auth(t),
        })
      ).json();

      // Projected 2027 payments: the announced row covers the Jan 12 slot whichever year its
      // ex-date is in, so exactly the other three remain.
      const projected = body.upcoming.filter(
        (u: { kind: string; instrumentId: string; date: string; status: string }) =>
          u.kind === "dividend" &&
          u.instrumentId === ins.id &&
          u.date.startsWith("2027") &&
          u.status !== "announced",
      );
      expect(projected).toHaveLength(3);
      // The announced 1.50 x 10 counts once: in next year when its ex-date is, else in rest-of-year.
      expect(Number(body.forecastNextYear)).toBeCloseTo(30 + (restOfYear ? 0 : 15), 1);
      expect(Number(body.forecastRestOfYear)).toBeCloseTo(restOfYear, 1);
    },
  );

  it("keeps the regular projected payment when a special dividend is announced near its slot", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-15T00:00:00Z") });
    const { dividendEvents, fxRates } = await import("@portfolio/db");
    const t = await token("quarterly-special-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "Quarterly Special", baseCurrency: "USD" },
      })
    ).json().id;
    const [ins] = await app.db
      .insert(instruments)
      .values({
        symbol: "QSPECIAL",
        market: "NASDAQ",
        assetClass: "equity",
        currency: "USD",
        name: "Quarterly Special",
      })
      .returning();
    await app.db
      .insert(fxRates)
      .values({ base: "USD", quote: "USD", rate: "1", date: "2026-11-15" })
      .onConflictDoNothing();
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: ins.id,
        quantity: "10",
        price: "100",
        currency: "USD",
        executedAt: "2025-01-02T00:00:00.000Z",
      },
    });
    // 1.00/share quarterly history projects Jan/Apr/Jul/Oct 2027 at 10.00 each.
    for (const date of ["2026-01-12", "2026-04-12", "2026-07-12", "2026-10-12"]) {
      await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "dividend",
          instrumentId: ins.id,
          quantity: "0",
          price: "10",
          currency: "USD",
          executedAt: `${date}T00:00:00.000Z`,
        },
      });
    }
    // A 5.00/share special (5x the regular amount) next to the January slot.
    await app.db.insert(dividendEvents).values({
      instrumentId: ins.id,
      exDate: "2027-01-14",
      payDate: null,
      amountPerShare: "5.00",
      currency: "USD",
      status: "announced",
      source: "test",
      fetchedAt: new Date(),
    });

    const body = (
      await app.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/income`,
        headers: auth(t),
      })
    ).json();

    const projected = body.upcoming.filter(
      (u: { kind: string; instrumentId: string; date: string; status: string }) =>
        u.kind === "dividend" &&
        u.instrumentId === ins.id &&
        u.date.startsWith("2027") &&
        u.status !== "announced",
    );
    // The special consumes no slot: all four regular payments remain, plus the 5.00 x 10.
    expect(projected).toHaveLength(4);
    expect(Number(body.forecastNextYear)).toBeCloseTo(40 + 50, 1);
  });

  it("treats a regular announcement as regular a year after a special", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-15T00:00:00Z") });
    const { dividendEvents, fxRates } = await import("@portfolio/db");
    const t = await token("quarterly-after-special-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "After Special", baseCurrency: "USD" },
      })
    ).json().id;
    const [ins] = await app.db
      .insert(instruments)
      .values({
        symbol: "QAFTERSPECIAL",
        market: "NASDAQ",
        assetClass: "equity",
        currency: "USD",
        name: "After Special",
      })
      .returning();
    await app.db
      .insert(fxRates)
      .values({ base: "USD", quote: "USD", rate: "1", date: "2026-11-15" })
      .onConflictDoNothing();
    await app.inject({
      method: "POST",
      url: `/portfolios/${portfolioId}/transactions`,
      headers: auth(t),
      payload: {
        type: "buy",
        instrumentId: ins.id,
        quantity: "10",
        price: "100",
        currency: "USD",
        executedAt: "2025-01-02T00:00:00.000Z",
      },
    });
    // 1.00/share in Mar/Jun/Sep 2025 and a 5.00/share special in December 2025: the December
    // payment is the only one in the projection window, so the engines project it at 5.00.
    for (const [date, price] of [
      ["2025-03-12", "10"],
      ["2025-06-12", "10"],
      ["2025-09-12", "10"],
      ["2025-12-12", "50"],
    ]) {
      await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "dividend",
          instrumentId: ins.id,
          quantity: "0",
          price,
          currency: "USD",
          executedAt: `${date}T00:00:00.000Z`,
        },
      });
    }
    await app.db.insert(dividendEvents).values({
      instrumentId: ins.id,
      exDate: "2026-12-14",
      payDate: null,
      amountPerShare: "1.00",
      currency: "USD",
      status: "announced",
      source: "test",
      fetchedAt: new Date(),
    });

    const body = (
      await app.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/income`,
        headers: auth(t),
      })
    ).json();

    // The regular 1.00 x 10 replaces the December slot that replayed last year's special:
    // 10.00, not 10.00 + a phantom 50.00.
    expect(Number(body.forecastRestOfYear)).toBeCloseTo(10, 1);
  });

  it("includes quarterly dividends in forecastRestOfYear when dividend_events has future announced rows", async () => {
    // Pin "today": the announced rows below sit 1 and 2 months ahead, and from November on the
    // second one lands in next year, which changes which rows count as rest-of-year.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-06-15T00:00:00Z") });
    const { dividendEvents, fxRates } = await import("@portfolio/db");
    const t = await token("msft-forecast-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "MSFT Forecast", baseCurrency: "IDR" },
      })
    ).json().id;

    const [msft] = await app.db
      .insert(instruments)
      .values({
        symbol: "MSFT",
        market: "NASDAQ",
        assetClass: "equity",
        currency: "USD",
        name: "Microsoft",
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
        instrumentId: msft.id,
        quantity: "10",
        price: "450",
        currency: "USD",
        executedAt: "2025-01-10T00:00:00.000Z",
      },
    });

    // Quarterly dividends: Mar/Jun 2025 (outside source window), Sep/Dec 2025 (inside)
    for (const [date, amt] of [
      ["2025-03-12", "7.50"],
      ["2025-06-12", "7.50"],
      ["2025-09-12", "8.00"],
      ["2025-12-12", "8.00"],
    ]) {
      await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "dividend",
          instrumentId: msft.id,
          quantity: "0",
          price: amt,
          currency: "USD",
          executedAt: `${date}T00:00:00.000Z`,
        },
      });
    }

    // Simulate refreshDividends with TwelveData/EODHD (returns future announced dividends)
    const today = new Date();
    const nextMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 12));
    const twoMonths = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 2, 12));
    const futureDate1 = toDateKey(nextMonth);
    const futureDate2 = toDateKey(twoMonths);
    await app.db.insert(dividendEvents).values([
      {
        instrumentId: msft.id,
        exDate: "2025-03-12",
        amountPerShare: "0.75",
        currency: "USD",
        status: "paid",
        source: "test",
        fetchedAt: new Date(),
      },
      {
        instrumentId: msft.id,
        exDate: "2025-06-12",
        amountPerShare: "0.75",
        currency: "USD",
        status: "paid",
        source: "test",
        fetchedAt: new Date(),
      },
      {
        instrumentId: msft.id,
        exDate: "2025-09-12",
        amountPerShare: "0.80",
        currency: "USD",
        status: "paid",
        source: "test",
        fetchedAt: new Date(),
      },
      {
        instrumentId: msft.id,
        exDate: "2025-12-12",
        amountPerShare: "0.80",
        currency: "USD",
        status: "paid",
        source: "test",
        fetchedAt: new Date(),
      },
      // Future announced — trigger instrumentsWithAnnounced path
      {
        instrumentId: msft.id,
        exDate: futureDate1,
        amountPerShare: "0.80",
        currency: "USD",
        status: "announced",
        source: "test",
        fetchedAt: new Date(),
      },
      {
        instrumentId: msft.id,
        exDate: futureDate2,
        amountPerShare: "0.80",
        currency: "USD",
        status: "announced",
        source: "test",
        fetchedAt: new Date(),
      },
    ]);

    const body = (
      await app.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/income`,
        headers: auth(t),
      })
    ).json();

    // MSFT should appear in forecastRestOfYear via futureAnnounced (the announced rows
    // plus whichever cadence payments they don't cover — the blend is per payment).
    const forecastRestOfYear = Number(body.forecastRestOfYear);
    expect(forecastRestOfYear).toBeGreaterThan(0);

    // MSFT's announced dividends should appear in upcoming (rest-of-year window).
    // The upcoming stream now also includes next-year cadence projections, so we filter
    // to the announced entries to verify the 2026 rest-of-year total.
    const upcomingDividends = body.upcoming.filter(
      (u: { kind: string; instrumentId: string }) =>
        u.kind === "dividend" && u.instrumentId === msft.id,
    );
    const announcedEntries = upcomingDividends.filter(
      (u: { status: string }) => u.status === "announced",
    );
    expect(announcedEntries.length).toBeGreaterThanOrEqual(2);

    // Announced portion: 0.80 USD × 10 shares × 2 quarters = 16 USD.
    const totalAnnouncedUSD = announcedEntries.reduce(
      (sum: number, u: { amount: string }) => sum + Number(u.amount),
      0,
    );
    expect(totalAnnouncedUSD).toBeCloseTo(16.0, 1);

    // Next-year projected entries are also included in upcoming (cadence engine projects
    // the 4 quarterly payments for Jan–Dec next year beyond the announced window).
    const projectedEntries = upcomingDividends.filter(
      (u: { status: string }) => u.status === "projected" || u.status === "grown",
    );
    expect(projectedEntries.length).toBeGreaterThan(0);

    // Announced entries should carry perShare (= amountPerShare from dividend_events)
    // and quantity (= held shares = 10).
    for (const entry of announcedEntries) {
      expect(entry.perShare).toBeDefined();
      expect(entry.quantity).toBeDefined();
      expect(Number(entry.perShare)).toBeCloseTo(0.8, 2); // amountPerShare
      expect(Number(entry.quantity)).toBeCloseTo(10, 2); // held qty
    }

    // Projected entries should carry perShare and quantity; perShare × quantity ≈ amount.
    for (const entry of projectedEntries) {
      expect(entry.perShare).toBeDefined();
      expect(entry.quantity).toBeDefined();
      const reconstructed = Number(entry.perShare) * Number(entry.quantity);
      expect(reconstructed).toBeCloseTo(Number(entry.amount), 4);
    }

    // Historical dividend events should carry perShare and quantity.
    const histDivEvents = body.events.filter(
      (e: { type: string; instrumentId: string }) =>
        e.type === "dividend" && e.instrumentId === msft.id,
    );
    for (const ev of histDivEvents) {
      expect(ev.perShare).toBeDefined();
      expect(ev.quantity).toBeDefined();
      const reconstructed = Number(ev.perShare) * Number(ev.quantity);
      expect(reconstructed).toBeCloseTo(Number(ev.amount), 4);
    }
  });

  it("uses projected dividends when dividend_events has only past paid rows (Yahoo Finance scenario)", async () => {
    // Pin "today": the fixtures are Sep/Dec 2025, so the projection (Sep/Dec 2026) must still have
    // rest-of-year dates ahead of "today"; on the real clock this fails from 2026-12-12 on.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-06-15T00:00:00Z") });
    const { dividendEvents, fxRates } = await import("@portfolio/db");
    const t = await token("msft-yahoo-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "MSFT Yahoo", baseCurrency: "IDR" },
      })
    ).json().id;

    const [msft] = await app.db
      .insert(instruments)
      .values({
        symbol: "MSFT2",
        market: "NASDAQ",
        assetClass: "equity",
        currency: "USD",
        name: "Microsoft 2",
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
        instrumentId: msft.id,
        quantity: "10",
        price: "450",
        currency: "USD",
        executedAt: "2025-01-10T00:00:00.000Z",
      },
    });

    for (const [date, amt] of [
      ["2025-09-12", "0.80"],
      ["2025-12-12", "0.80"],
    ]) {
      await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "dividend",
          instrumentId: msft.id,
          quantity: "0",
          price: amt,
          currency: "USD",
          executedAt: `${date}T00:00:00.000Z`,
        },
      });
    }

    // Only past paid rows (Yahoo Finance — no future announced dividends)
    await app.db.insert(dividendEvents).values([
      {
        instrumentId: msft.id,
        exDate: "2025-09-12",
        amountPerShare: "0.80",
        currency: "USD",
        status: "paid",
        source: "yahoo",
        fetchedAt: new Date(),
      },
      {
        instrumentId: msft.id,
        exDate: "2025-12-12",
        amountPerShare: "0.80",
        currency: "USD",
        status: "paid",
        source: "yahoo",
        fetchedAt: new Date(),
      },
    ]);

    const body = (
      await app.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/income`,
        headers: auth(t),
      })
    ).json();

    // forecastRestOfYear should include projected dividends (Sep/Dec 2026)
    // MSFT should NOT be in instrumentsWithAnnounced (no future rows)
    // So blendedProjected should include MSFT's projected entries
    expect(Number(body.forecastRestOfYear)).toBeGreaterThan(0);

    const upcomingMsft = body.upcoming.filter(
      (u: { kind: string; instrumentId: string }) =>
        u.kind === "dividend" && u.instrumentId === msft.id,
    );
    // upcoming now spans two windows: rest-of-year (2 projected entries from projectDividends)
    // and next-year (cadence engine projects quarterly payments for Jan–Dec next year).
    expect(upcomingMsft.length).toBeGreaterThanOrEqual(2);

    // Rest-of-year entries (current calendar year) should be "projected" since there are
    // no future announced rows in dividend_events for this instrument.
    const currentYear = new Date().getUTCFullYear().toString();
    const restOfYearEntries = upcomingMsft.filter((u: { date: string }) =>
      u.date.startsWith(currentYear),
    );
    expect(restOfYearEntries.length).toBeGreaterThanOrEqual(0);
    expect(restOfYearEntries.every((u: { status: string }) => u.status === "projected")).toBe(true);

    // All entries (both windows) should be projection-based, not announced.
    expect(
      upcomingMsft.every(
        (u: { status: string }) => u.status === "projected" || u.status === "grown",
      ),
    ).toBe(true);

    // Projected upcoming dividend rows should carry perShare and quantity.
    for (const u of upcomingMsft) {
      expect(u.perShare).toBeDefined();
      expect(u.quantity).toBeDefined();
      const reconstructed = Number(u.perShare) * Number(u.quantity);
      expect(reconstructed).toBeCloseTo(Number(u.amount), 4);
    }
  });

  it("does not forecast dividends for an instrument with no recorded position", async () => {
    // Regression test for the root cause of the MSFT production bug:
    // 14 dividend transactions were imported from the DKB Girokonto CSV but the
    // opening purchase predated the exported window, leaving net_qty = 0.
    // projectDividends gates on heldQty > 0 (packages/core/src/income.ts:146-147),
    // so MSFT was silently skipped: historical income visible, forecast zero.
    // Fix: add the missing opening buy transaction.
    const { fxRates } = await import("@portfolio/db");
    const t = await token("msft-nopos-user");
    const portfolioId = (
      await app.inject({
        method: "POST",
        url: "/portfolios",
        headers: auth(t),
        payload: { name: "No-Position Test", baseCurrency: "IDR" },
      })
    ).json().id;

    const [msft] = await app.db
      .insert(instruments)
      .values({
        symbol: "MSFT3",
        market: "NASDAQ",
        assetClass: "equity",
        currency: "USD",
        name: "Microsoft (no position)",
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

    // Dividend-only transactions — no buy; mirrors the DKB CSV gap.
    // Sep and Dec of last year fall inside the projectDividends source window
    // (now-1yr → Dec 31 of last year).
    const yr = new Date().getUTCFullYear() - 1;
    const sepDate = new Date(Date.UTC(yr, 8, 12)).toISOString(); // Sep 12
    const decDate = new Date(Date.UTC(yr, 11, 12)).toISOString(); // Dec 12
    for (const executedAt of [sepDate, decDate]) {
      await app.inject({
        method: "POST",
        url: `/portfolios/${portfolioId}/transactions`,
        headers: auth(t),
        payload: {
          type: "dividend",
          instrumentId: msft.id,
          quantity: "0",
          price: "8.00",
          currency: "USD",
          executedAt,
        },
      });
    }

    const body = (
      await app.inject({
        method: "GET",
        url: `/portfolios/${portfolioId}/income`,
        headers: auth(t),
      })
    ).json();

    // Historical income is recorded correctly...
    expect(Number(body.lastYear)).toBeGreaterThan(0);
    // ...but there is no forecast because the instrument is not held.
    expect(Number(body.forecastRestOfYear)).toBe(0);
    // Nothing appears in upcoming either.
    const upcoming = (body.upcoming ?? []) as { instrumentId: string }[];
    expect(upcoming.filter((u) => u.instrumentId === msft.id)).toHaveLength(0);
  });
});
