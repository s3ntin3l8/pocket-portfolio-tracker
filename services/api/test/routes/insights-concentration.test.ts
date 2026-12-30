import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import {
  corporateActions,
  instruments,
  portfolioSnapshots,
  portfolios,
  prices,
  transactions,
  users,
} from "@portfolio/db";
import { toDateKey } from "@portfolio/core";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { computeConcentrationSection } from "../../src/routes/transactions/insights/concentration.js";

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

describe("computeConcentrationSection", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.RATE_LIMIT_MAX;
  });

  // Regression guard for review #753 round 5/6: concentration must use manualPrice
  // directly for "as of now" claims (current month weight, period movers END),
  // not via a backward-looking lookup that would find synthetic backfill-par rows
  // at/after manualPriceAt. Legacy bonds have par rows at/after manualPriceAt in
  // the stored series — a backward lookup would return a newer par row, not the
  // manual price.
  //
  // Discriminating setup: TWO holdings — a manual-priced bond AND an equity at a
  // price equal to par. With the bond at manual price (985000), the bond weight
  // fraction = 9,850,000 / (9,850,000 + 10,000,000) = 0.4962 (top1Pct = 49.62).
  // If the bug were present (backward lookup returns par 1000000), the fraction
  // = 10,000,000 / 20,000,000 = 0.5000 (top1Pct = 50.00). The 0.38 pp gap is
  // detectable after rounding.
  it("uses manualPrice for current-month weight (discriminating vs second holding)", async () => {
    const db = app.db;

    const [u] = await db
      .insert(users)
      .values({ authSub: "conc-mp-user", email: "conc-mp@example.com" })
      .returning();
    const [pf] = await db
      .insert(portfolios)
      .values({ userId: u.id, name: "Conc MP", baseCurrency: "IDR", cashCounted: true })
      .returning();

    // Bond with manualPrice set (legacy state — no prices row at manualPriceAt,
    // but par rows exist for every day from inception to today).
    const manualDate = new Date("2026-09-10T10:00:00.000Z");
    const [bond] = await db
      .insert(instruments)
      .values({
        market: "IDX",
        assetClass: "bond",
        unit: "units",
        currency: "IDR",
        symbol: "SR021T3-CONC",
        name: "SR021T3 concentration test",
        faceValue: "1000000",
        manualPrice: "985000",
        manualPriceAt: manualDate,
      })
      .returning();

    // Second holding: an equity at a price equal to par, so the weight ratio
    // shifts detectably between manual price (985000) and par (1000000).
    const [equity] = await db
      .insert(instruments)
      .values({
        market: "IDX",
        assetClass: "equity",
        unit: "shares",
        currency: "IDR",
        symbol: "BBCA-CONC",
        name: "BCA equity — concentration test",
      })
      .returning();

    // Buy transactions at inception.
    await db.insert(transactions).values([
      {
        portfolioId: pf.id,
        instrumentId: bond.id,
        type: "buy",
        quantity: "10", // 10 × 985000 = 9,850,000 (manual) or 10 × 1000000 = 10,000,000 (par)
        price: "1000000",
        currency: "IDR",
        executedAt: new Date("2026-08-01T10:00:00.000Z"),
      },
      {
        portfolioId: pf.id,
        instrumentId: equity.id,
        type: "buy",
        quantity: "100", // 100 × 100000 = 10,000,000
        price: "100000",
        currency: "IDR",
        executedAt: new Date("2026-08-01T10:00:00.000Z"),
      },
    ]);

    // Synthetic par rows for the bond (every day from inception to today).
    const inception = new Date("2026-08-01T00:00:00.000Z");
    const today = new Date("2026-09-14T00:00:00.000Z");
    const bondParRows: { instrumentId: string; date: string; close: string; currency: string }[] =
      [];
    {
      const d = new Date(inception);
      while (d <= today) {
        bondParRows.push({
          instrumentId: bond.id,
          date: toDateKey(d),
          close: "1000000",
          currency: "IDR",
        });
        d.setUTCDate(d.getUTCDate() + 1);
      }
    }
    // Live provider rows for the equity (every day from inception to today).
    const equityRows: { instrumentId: string; date: string; close: string; currency: string }[] =
      [];
    {
      const d = new Date(inception);
      while (d <= today) {
        equityRows.push({
          instrumentId: equity.id,
          date: toDateKey(d),
          close: "100000",
          currency: "IDR",
        });
        d.setUTCDate(d.getUTCDate() + 1);
      }
    }
    await db.insert(prices).values([...bondParRows, ...equityRows]);

    // dates range: only September 2026 dates.
    const dates = ["2026-09-01", "2026-09-02", "2026-09-10", "2026-09-11", "2026-09-14"];

    const result = await computeConcentrationSection(app, [pf.id], dates, "IDR");

    expect(result.concentrationTrend.length).toBeGreaterThan(0);
    const septRow = result.concentrationTrend.find((r) => r.date === "2026-09");
    expect(septRow).toBeDefined();
    expect(septRow!.classCount).toBe(2);

    // Bond at manual price (985000): bond_mv = 9,850,000; equity_mv = 10,000,000.
    // top1Pct = max(9,850,000, 10,000,000) / (9,850,000 + 10,000,000) = 10,000,000 / 19,850,000 = 50.38%.
    // HHI = (9,850,000/19,850,000)^2 + (10,000,000/19,850,000)^2 ≈ 0.4962^2 + 0.5038^2 = 0.2462 + 0.2538 = 0.5000.
    //
    // If the bug were present (bond at par 1000000): bond_mv = 10,000,000;
    // top1Pct = 10,000,000 / 20,000,000 = 50.00%. HHI = 0.5^2 + 0.5^2 = 0.5000.
    //
    // The bond weight fraction differs (9,850,000 vs 10,000,000 numerator), so
    // top1Pct differs: 50.38% vs 50.00%.
    expect(septRow!.top1Pct).toBe(50.38);
  });

  // Regression guard for the END-price path in bestWorstMonthly — also changed
  // in round 5 to prefer manualPrice directly over the backward lookup.
  //
  // Discriminating setup: bond held at both monthStart (2026-09-01) and latestDate
  // (2026-09-14). Manual price (985000) set on 2026-09-10 — a par row exists at
  // 2026-09-14 (the latestDate). With the fix, END price = manualPrice (985000);
  // without the fix, END price = par (1000000).
  //
  // priceStart = par at 2026-09-01 = 1000000 (no manual override for START).
  // If END = manualPrice 985000: pct = 985000/1000000 - 1 = -1.50%.
  // If END = par 1000000: pct = 1000000/1000000 - 1 = 0.00%.
  //
  // A second holding (stable equity) is required so the ranking produces 2 movers;
  // computePeriodMovers returns null {best, worst} when movers.length < 2.
  it("uses manualPrice for bestWorstMonthly END price (discriminating vs par)", async () => {
    const db = app.db;

    const [u] = await db
      .insert(users)
      .values({ authSub: "mover-mp-user", email: "mover-mp@example.com" })
      .returning();
    const [pf] = await db
      .insert(portfolios)
      .values({ userId: u.id, name: "Mover MP", baseCurrency: "IDR", cashCounted: true })
      .returning();

    const manualDate = new Date("2026-09-10T10:00:00.000Z");
    const [bond] = await db
      .insert(instruments)
      .values({
        market: "IDX",
        assetClass: "bond",
        unit: "units",
        currency: "IDR",
        symbol: "SR021T3-MOVER",
        name: "SR021T3 mover test",
        faceValue: "1000000",
        manualPrice: "985000",
        manualPriceAt: manualDate,
      })
      .returning();

    // Stable second holding — flat price 100000 → pct = 0 → moves vs the bond's
    // -1.5% gives a non-tie ranking.
    const [equity] = await db
      .insert(instruments)
      .values({
        market: "IDX",
        assetClass: "equity",
        unit: "shares",
        currency: "IDR",
        symbol: "BMRI-MOVER",
        name: "BMRI equity — mover test",
      })
      .returning();

    await db.insert(transactions).values([
      {
        portfolioId: pf.id,
        instrumentId: bond.id,
        type: "buy",
        quantity: "1",
        price: "1000000",
        currency: "IDR",
        executedAt: new Date("2026-08-15T10:00:00.000Z"), // held before monthStart
      },
      {
        portfolioId: pf.id,
        instrumentId: equity.id,
        type: "buy",
        quantity: "1",
        price: "100000",
        currency: "IDR",
        executedAt: new Date("2026-08-15T10:00:00.000Z"),
      },
    ]);

    // Synthetic par rows for the bond (every day from inception to today).
    const startDate = new Date("2026-08-15T00:00:00.000Z");
    const today = new Date("2026-09-14T00:00:00.000Z");
    const bondParRows: { instrumentId: string; date: string; close: string; currency: string }[] =
      [];
    {
      const d = new Date(startDate);
      while (d <= today) {
        bondParRows.push({
          instrumentId: bond.id,
          date: toDateKey(d),
          close: "1000000",
          currency: "IDR",
        });
        d.setUTCDate(d.getUTCDate() + 1);
      }
    }
    // Flat equity rows (stable price 100000).
    const equityRows: { instrumentId: string; date: string; close: string; currency: string }[] =
      [];
    {
      const d = new Date(startDate);
      while (d <= today) {
        equityRows.push({
          instrumentId: equity.id,
          date: toDateKey(d),
          close: "100000",
          currency: "IDR",
        });
        d.setUTCDate(d.getUTCDate() + 1);
      }
    }
    await db.insert(prices).values([...bondParRows, ...equityRows]);

    const dates = ["2026-09-01", "2026-09-02", "2026-09-10", "2026-09-11", "2026-09-14"];

    const result = await computeConcentrationSection(app, [pf.id], dates, "IDR");

    // Bond: priceStart = par 1000000, priceEnd = manualPrice 985000 → pct = -1.50%.
    // Equity: priceStart = 100000, priceEnd = 100000 → pct = 0%.
    // Worst = bond (-1.50%), Best = equity (0%).
    expect(result.bestWorstMonthly.best).not.toBeNull();
    expect(result.bestWorstMonthly.worst).not.toBeNull();
    expect(result.bestWorstMonthly.best!.pct).toBeCloseTo(0, 3);
    expect(result.bestWorstMonthly.best!.symbol).toBe("BMRI-MOVER");
    expect(result.bestWorstMonthly.worst!.pct).toBeCloseTo(-0.015, 3);
    expect(result.bestWorstMonthly.worst!.symbol).toBe("SR021T3-MOVER");
  });

  // Audit B13: the same instrument held in two portfolios with transactions in two
  // different currencies is valid per depot, but pooling every portfolio's rows into one
  // computeHoldings call threw ("multiple currencies") and took /insights down with a 500.
  it("tolerates one instrument booked in different currencies across portfolios", async () => {
    const db = app.db;
    const [u] = await db
      .insert(users)
      .values({ authSub: "conc-multiccy-user", email: "conc-multiccy@example.com" })
      .returning();
    const [pfA] = await db
      .insert(portfolios)
      .values({ userId: u.id, name: "Ccy A", baseCurrency: "IDR", cashCounted: false })
      .returning();
    const [pfB] = await db
      .insert(portfolios)
      .values({ userId: u.id, name: "Ccy B", baseCurrency: "IDR", cashCounted: false })
      .returning();
    const [x, y] = await db
      .insert(instruments)
      .values([
        {
          market: "IDX",
          assetClass: "equity",
          unit: "shares",
          currency: "IDR",
          symbol: "MULTICCY-X",
          name: "Multi-currency X",
        },
        {
          market: "IDX",
          assetClass: "etf",
          unit: "shares",
          currency: "IDR",
          symbol: "MULTICCY-Y",
          name: "Multi-currency Y",
        },
      ])
      .returning();
    const at = new Date("2026-09-01T10:00:00.000Z");
    await db.insert(transactions).values([
      {
        portfolioId: pfA.id,
        instrumentId: x.id,
        type: "buy",
        quantity: "10",
        price: "100",
        currency: "IDR",
        executedAt: at,
      },
      // Same instrument, different booking currency, different depot.
      {
        portfolioId: pfB.id,
        instrumentId: x.id,
        type: "buy",
        quantity: "30",
        price: "0.01",
        currency: "USD",
        executedAt: at,
      },
      {
        portfolioId: pfA.id,
        instrumentId: y.id,
        type: "buy",
        quantity: "60",
        price: "100",
        currency: "IDR",
        executedAt: at,
      },
    ]);
    const dates = ["2026-09-01", "2026-09-02", "2026-09-03"];
    await db.insert(prices).values(
      dates.flatMap((date) => [
        { instrumentId: x.id, date, close: "100", currency: "IDR" },
        { instrumentId: y.id, date, close: "100", currency: "IDR" },
      ]),
    );

    const result = await computeConcentrationSection(app, [pfA.id, pfB.id], dates, "IDR");
    const sept = result.concentrationTrend.find((r) => r.date === "2026-09");
    expect(sept).toBeDefined();
    // X pooled across both depots: 40 × 100 = 4,000; Y: 60 × 100 = 6,000 → top1 = 60%.
    expect(sept!.top1Pct).toBe(60);
    expect(sept!.classCount).toBe(2);
  });

  // When the real moves share a sign, either flat proxy would take one end of the ranking.
  it.each([
    { trend: "rising", high: "120", low: "110", value: "430" },
    { trend: "falling", high: "90", low: "80", value: "370" },
  ])(
    "excludes synthetic closes when equity prices are $trend",
    async ({ trend, high, low, value }) => {
      const t = await token(`mover-proxies-${trend}`);
      const headers = { authorization: `Bearer ${t}` };
      const pfId = (
        await app.inject({
          method: "POST",
          url: "/portfolios",
          headers,
          payload: { name: `Movers ${trend}`, baseCurrency: "IDR" },
        })
      ).json().id;
      const fixtures = [
        { symbol: "PAR", assetClass: "bond", end: "100" },
        { symbol: "NAV", assetClass: "mutual_fund", end: "100" },
        { symbol: "HIGH", assetClass: "equity", end: high },
        { symbol: "LOW", assetClass: "equity", end: low },
      ] as const;
      const rows = await app.db
        .insert(instruments)
        .values(
          fixtures.map<typeof instruments.$inferInsert>(({ symbol, assetClass }) => ({
            symbol: `${symbol}-${trend}`,
            name: symbol,
            market: "IDX",
            assetClass,
            unit: assetClass === "equity" ? "shares" : "units",
            currency: "IDR",
            faceValue: assetClass === "bond" ? "100" : undefined,
          })),
        )
        .returning();
      await app.db.insert(transactions).values(
        rows.map<typeof transactions.$inferInsert>(({ id }) => ({
          portfolioId: pfId,
          instrumentId: id,
          type: "buy",
          quantity: "1",
          price: "100",
          currency: "IDR",
          executedAt: new Date("2025-12-15T10:00:00.000Z"),
        })),
      );
      const endDate = "2026-01-20";
      await app.db.insert(prices).values(
        rows.flatMap(({ id, symbol }) => [
          { instrumentId: id, date: "2025-12-31", close: "100", currency: "IDR" },
          {
            instrumentId: id,
            date: endDate,
            close: fixtures.find((fixture) => `${fixture.symbol}-${trend}` === symbol)!.end,
            currency: "IDR",
          },
        ]),
      );
      await app.db.insert(portfolioSnapshots).values({
        portfolioId: pfId,
        date: endDate,
        netWorth: value,
        marketValue: value,
        effectiveFlow: "0",
        currency: "IDR",
      });

      const res = await app.inject({ method: "GET", url: "/insights", headers });

      expect(res.statusCode).toBe(200);
      const { bestWorstMonthly, bestWorstYearly } = res.json();
      for (const pair of [bestWorstMonthly, bestWorstYearly]) {
        expect(pair).toMatchObject({
          best: { symbol: `HIGH-${trend}` },
          worst: { symbol: `LOW-${trend}` },
          reason: null,
        });
      }
    },
  );

  // #1670: the start close is split-adjusted at its own date. Here the split is dated after that
  // close and on or before the period boundary, so dating the close at the boundary would treat a
  // pre-split price as post-split and read a doubling as 0%.
  it.each([
    {
      period: "YTD",
      field: "bestWorstYearly",
      startClose: "2025-12-30",
      exDate: "2025-12-31",
      endClose: "2026-01-31",
    },
    {
      period: "MTD",
      field: "bestWorstMonthly",
      startClose: "2026-04-29",
      exDate: "2026-04-30",
      endClose: "2026-05-29",
    },
  ])(
    "$period movers split-adjust the start close at its own date",
    async ({ period, field, startClose, exDate, endClose }) => {
      const t = await token(`mover-split-${period}`);
      const headers = { authorization: `Bearer ${t}` };
      const pfId = (
        await app.inject({
          method: "POST",
          url: "/portfolios",
          headers,
          payload: { name: `Split ${period}`, baseCurrency: "IDR" },
        })
      ).json().id;
      const [split, plain] = await app.db
        .insert(instruments)
        .values(
          ["SPLIT", "PLAIN"].map((s) => ({
            market: "IDX" as const,
            assetClass: "equity" as const,
            unit: "shares" as const,
            currency: "IDR",
            symbol: `${s}-${period}`,
            name: `${s} ${period}`,
          })),
        )
        .returning();
      await app.db.insert(transactions).values(
        [split, plain].map((i) => ({
          portfolioId: pfId,
          instrumentId: i.id,
          type: "buy" as const,
          quantity: "10",
          price: "100",
          currency: "IDR",
          executedAt: new Date("2025-11-03T10:00:00.000Z"),
        })),
      );
      await app.db.insert(corporateActions).values({
        instrumentId: split.id,
        type: "split",
        ratio: "2",
        exDate,
      });
      await app.db.insert(prices).values([
        { instrumentId: split.id, date: startClose, close: "100", currency: "IDR" },
        { instrumentId: split.id, date: endClose, close: "100", currency: "IDR" },
        { instrumentId: plain.id, date: startClose, close: "100", currency: "IDR" },
        { instrumentId: plain.id, date: endClose, close: "110", currency: "IDR" },
      ]);
      // The last snapshot date is the day the movers are measured up to.
      await app.db.insert(portfolioSnapshots).values({
        portfolioId: pfId,
        date: endClose,
        netWorth: "3100",
        marketValue: "3100",
        effectiveFlow: "0",
        currency: "IDR",
      });

      const res = await app.inject({ method: "GET", url: "/insights", headers });

      expect(res.statusCode).toBe(200);
      const { best, worst } = res.json()[field];
      expect(best.symbol).toBe(`SPLIT-${period}`);
      expect(best.pct).toBeCloseTo(1, 6);
      // No split: the same figure whichever date the start close carries.
      expect(worst.symbol).toBe(`PLAIN-${period}`);
      expect(worst.pct).toBeCloseTo(0.1, 6);
    },
  );
});
