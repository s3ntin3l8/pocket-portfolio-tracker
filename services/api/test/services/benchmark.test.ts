import { describe, it, expect, vi } from "vitest";
import {
  computeActiveReturn,
  getUserBenchmarkConfig,
  getUserBenchmarkSymbols,
  getBenchmarkPricesMulti,
  carryForwardBenchmark,
  ensureBenchmarkPrices,
  clearBenchmarkFetchCache,
  benchmarkClosesInCurrency,
} from "../../src/services/benchmark.js";
import { buildApp } from "../../src/app.js";
import { users, userBenchmarkSymbols, benchmarkPrices, fxRates } from "@portfolio/db";

const TEST_KEY = new TextEncoder().encode("test-key");

// `pct` values are chained-index percentages — i.e. already ×100 (chainIndex's `pct`
// is `index/base - 1, ×100`, so +12.5% total return shows up as pct "12.5", not
// "0.125"). computeActiveReturn must divide its own outputs back down to fractions,
// since every other rate the API returns (and the web card's formatPercent, an Intl
// percent formatter that itself multiplies by 100) is expressed as a fraction.
describe("computeActiveReturn", () => {
  it("returns activeReturn and trackingError as fractions, not percentage points", () => {
    const portfolioIndex = [
      { date: "2026-01-01", pct: "0" },
      { date: "2026-01-02", pct: "5" }, // +5%
      { date: "2026-01-03", pct: "10" }, // +10%
    ];
    const benchmarkIndex = [
      { date: "2026-01-01", pct: "0" },
      { date: "2026-01-02", pct: "20" }, // +20%
      { date: "2026-01-03", pct: "30" }, // +30%
    ];

    const result = computeActiveReturn(portfolioIndex, benchmarkIndex);
    expect(result).not.toBeNull();
    // Portfolio +10% vs benchmark +30% at the end of the series → -20 percentage
    // points of active return, expressed as the fraction -0.2 (not -20, and
    // certainly not the pre-fix -2000% once run through a ×100 percent formatter).
    expect(Number(result!.activeReturn)).toBeCloseTo(-0.2, 6);
    // Tracking error uses the TRUE daily return between consecutive index levels
    // (1+cum_i/100)/(1+cum_{i-1}/100) - 1, not a naive difference of the cumulative
    // pcts (that would inflate as the index grows — see the "cumulative-vs-daily"
    // regression test below). Day 2 (base→day2): pf 5%, bm 20% → diff = -15pp (base
    // is 0, so this coincides with the naive difference). Day 3 (day2→day3): pf
    // (1.10/1.05-1)=1/21, bm (1.30/1.20-1)=1/12 → diff = (1/21 - 1/12)×100 = -25/7 pp
    // ≈ -3.5714pp — NOT -5pp, which the old (buggy) diff-of-cumulative math produced.
    const diffs = [-15, -25 / 7];
    const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const variance = diffs.reduce((acc, d) => acc + (d - mean) ** 2, 0) / (diffs.length - 1);
    // The series is calendar-daily (3 points over 2 days → 365.25 periods/year), so it is
    // annualized with its own sampling frequency, not the trading-day constant 252 (audit B13).
    const expectedTrackingError = (Math.sqrt(variance) * Math.sqrt(365.25)) / 100;
    expect(Number(result!.trackingError)).toBeCloseTo(expectedTrackingError, 6);
    // The window the figures cover starts at the first common date.
    expect(result!.since).toBe("2026-01-01");
  });

  it("returns the two cumulative legs, and activeReturn as exactly their difference", () => {
    // Same series as above: portfolio 1.10/1.00 − 1 = 0.1, benchmark 1.30/1.00 − 1 = 0.3.
    const r = computeActiveReturn(
      [
        { date: "2026-01-01", pct: "0" },
        { date: "2026-01-02", pct: "5" },
        { date: "2026-01-03", pct: "10" },
      ],
      [
        { date: "2026-01-01", pct: "0" },
        { date: "2026-01-02", pct: "20" },
        { date: "2026-01-03", pct: "30" },
      ],
    )!;
    expect(r.portfolioReturn).toBe("0.1");
    expect(r.benchmarkReturn).toBe("0.3");
    expect(r.activeReturn).toBe("-0.2");
  });

  it("measures both legs from the first common date, not from each series' own base", () => {
    // The benchmark has no close on 01-01, so the window starts 01-02 for both legs:
    //   portfolio (1 + 32/100) / (1 + 10/100) − 1 = 1.32/1.10 − 1 = 0.2 (not 0.32, its own base)
    //   benchmark (1 + 26/100) / (1 + 20/100) − 1 = 1.26/1.20 − 1 = 0.05
    //   active    0.2 − 0.05 = 0.15
    const r3 = computeActiveReturn(
      [
        { date: "2026-01-01", pct: "0" },
        { date: "2026-01-02", pct: "10" },
        { date: "2026-01-03", pct: "21" },
        { date: "2026-01-04", pct: "32" },
      ],
      [
        { date: "2026-01-02", pct: "20" },
        { date: "2026-01-03", pct: "23" },
        { date: "2026-01-04", pct: "26" },
      ],
    )!;
    expect(r3.since).toBe("2026-01-02");
    expect(r3.portfolioReturn).toBe("0.2");
    expect(r3.benchmarkReturn).toBe("0.05");
    expect(r3.activeReturn).toBe("0.15");
  });

  it("blanks only tracking error when the sampling frequency can't be measured", () => {
    // Two points on the same date: no positive span, so no periods-per-year.
    const r = computeActiveReturn(
      [
        { date: "2026-01-01", pct: "0" },
        { date: "2026-01-01", pct: "5" },
        { date: "2026-01-01", pct: "7" },
      ],
      [
        { date: "2026-01-01", pct: "0" },
        { date: "2026-01-01", pct: "2" },
      ],
    );
    expect(r).not.toBeNull();
    expect(r!.trackingError).toBeNull();
    expect(r!.since).toBe("2026-01-01");
  });

  it("annualizes tracking error with the series' own frequency (weekly ≠ daily)", () => {
    // Same per-period spreads, sampled daily vs weekly: the weekly series must annualize
    // with ~52.18 periods/year, so its tracking error is √(365.25/52.18)=√7 smaller.
    const pcts = { pf: ["0", "5", "10"], bm: ["0", "20", "30"] };
    const at = (dates: string[], xs: string[]) => xs.map((pct, i) => ({ date: dates[i], pct }));
    const daily = ["2026-01-01", "2026-01-02", "2026-01-03"];
    const weekly = ["2026-01-01", "2026-01-08", "2026-01-15"];
    const d = computeActiveReturn(at(daily, pcts.pf), at(daily, pcts.bm))!;
    const w = computeActiveReturn(at(weekly, pcts.pf), at(weekly, pcts.bm))!;
    expect(Number(d.trackingError) / Number(w.trackingError)).toBeCloseTo(Math.sqrt(7), 6);
    // Active return is a cumulative difference — the sampling frequency doesn't touch it.
    expect(d.activeReturn).toBe(w.activeReturn);
  });

  it("returns null correlation when either series is flat (not measurable)", () => {
    const compound = (rets: number[]) => {
      let index = 100;
      const pts: number[] = [0];
      for (const r of rets) {
        index *= 1 + r;
        pts.push((index / 100 - 1) * 100);
      }
      return pts;
    };
    const dates = ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"];
    const flatPortfolio = dates.map((date) => ({ date, pct: "0" }));
    const movingBenchmark = compound([0.01, -0.02, 0.015]).map((pct, i) => ({
      date: dates[i],
      pct: String(pct),
    }));
    expect(computeActiveReturn(flatPortfolio, movingBenchmark)!.correlation).toBeNull();

    const movingPortfolio = compound([0.01, 0.02, -0.01]).map((pct, i) => ({
      date: dates[i],
      pct: String(pct),
    }));
    const flatBenchmark = dates.map((date) => ({ date, pct: "0" }));
    expect(computeActiveReturn(movingPortfolio, flatBenchmark)!.correlation).toBeNull();
  });

  it("returns a measured number (not null) for an uncorrelated pair", () => {
    const compound = (rets: number[]) => {
      let index = 100;
      const pts: number[] = [0];
      for (const r of rets) {
        index *= 1 + r;
        pts.push((index / 100 - 1) * 100);
      }
      return pts;
    };
    // Both have non-zero variance; the period returns are uncorrelated (covariance 0).
    const pfRets = [0.01, -0.01, 0.01, -0.01];
    const bmRets = [0.01, 0.01, -0.01, -0.01];
    const dates = ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05"];
    const portfolioIndex = compound(pfRets).map((pct, i) => ({ date: dates[i], pct: String(pct) }));
    const benchmarkIndex = compound(bmRets).map((pct, i) => ({ date: dates[i], pct: String(pct) }));

    const result = computeActiveReturn(portfolioIndex, benchmarkIndex);
    expect(result).not.toBeNull();
    expect(result!.correlation).not.toBeNull();
    expect(Number(result!.correlation)).toBeCloseTo(0, 6);
  });

  it("leaves correlation unscaled (dimensionless, scale-invariant)", () => {
    // Portfolio moves in perfect lockstep with the benchmark — the benchmark's
    // period-over-period RETURN is exactly 2× the portfolio's every period (not just
    // its cumulative pct doubled, which under compounding would NOT correspond to
    // exactly double the daily return). Build both cumulative pct series by
    // compounding r1=2%, r2=3%, r3=-1% for the portfolio and 2×r for the benchmark,
    // so computeActiveReturn's true daily-return recovery is exact and correlation
    // comes out to (numerically) 1.
    const compound = (rets: number[]) => {
      let index = 100;
      const pts: number[] = [0];
      for (const r of rets) {
        index *= 1 + r;
        pts.push((index / 100 - 1) * 100);
      }
      return pts;
    };
    const pfRets = [0.02, 0.03, -0.01];
    const bmRets = pfRets.map((r) => r * 2);
    const dates = ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"];
    const portfolioIndex = compound(pfRets).map((pct, i) => ({ date: dates[i], pct: String(pct) }));
    const benchmarkIndex = compound(bmRets).map((pct, i) => ({ date: dates[i], pct: String(pct) }));

    const result = computeActiveReturn(portfolioIndex, benchmarkIndex);
    expect(result).not.toBeNull();
    expect(Number(result!.correlation)).toBeCloseTo(1, 6);
  });

  it("computes tracking error from true daily returns, not a diff of cumulative pcts", () => {
    // Regression for the "cumulative-vs-daily" bug: naively subtracting consecutive
    // cumulative pct values (rather than deriving the true compounded daily return)
    // makes an identical day-to-day active spread look LARGER once the index has
    // already grown — inflating the annualized tracking error purely as a function of
    // how far into the series it occurs. Two series with the SAME constant ~1pp/day
    // active-return spread should report the SAME tracking error whether that spread
    // compounds from a base of 0% or from an already-large base — the pre-fix
    // diff-of-cumulative approach would report a materially larger figure for the
    // "already-large-base" case; the fixed one should not.
    const buildConstantSpread = (startPct: number, days: number) => {
      // Portfolio compounds at a flat 1%/day from `startPct`; benchmark stays flat
      // (0%/day) from the same start — a constant ~1pp/day active spread throughout.
      let pfIndex = 100 * (1 + startPct / 100);
      const bmIndex = 100 * (1 + startPct / 100);
      const day = (d: number) => `2026-01-${String(d + 1).padStart(2, "0")}`;
      const pf = [{ date: day(0), pct: (pfIndex / 100 - 1) * 100 }];
      const bm = [{ date: day(0), pct: (bmIndex / 100 - 1) * 100 }];
      for (let d = 1; d <= days; d++) {
        pfIndex *= 1.01;
        pf.push({ date: day(d), pct: (pfIndex / 100 - 1) * 100 });
        bm.push({ date: day(d), pct: (bmIndex / 100 - 1) * 100 });
      }
      return { pf, bm };
    };

    const early = buildConstantSpread(0, 5); // compounds from cumulative 0%
    const late = buildConstantSpread(200, 5); // compounds from cumulative 200% (already 3×)

    const earlyResult = computeActiveReturn(
      early.pf.map((p) => ({ date: p.date, pct: String(p.pct) })),
      early.bm.map((p) => ({ date: p.date, pct: String(p.pct) })),
    );
    const lateResult = computeActiveReturn(
      late.pf.map((p) => ({ date: p.date, pct: String(p.pct) })),
      late.bm.map((p) => ({ date: p.date, pct: String(p.pct) })),
    );

    expect(earlyResult).not.toBeNull();
    expect(lateResult).not.toBeNull();
    // Same constant 1%/day spread → same tracking error, regardless of the base level
    // it compounds from. (Pre-fix, "late" would report a materially larger figure.)
    expect(Number(lateResult!.trackingError)).toBeCloseTo(Number(earlyResult!.trackingError), 6);
  });

  it("rebases to the first common date when the two series' own bases differ", () => {
    // The portfolio's first snapshot (2026-01-03, a Saturday) predates the earliest
    // benchmark trading day (2026-01-05) — a realistic gap: daily portfolio snapshots
    // cover every calendar day, but equity benchmarks only trade on weekdays. Each
    // series is still chained from its OWN first element (portfolioIndex bases at
    // 01-03, benchmarkIndex bases at 01-05, its own earliest point) — exactly what the
    // route hands in. Without rebasing to the first COMMON date (01-05), comparing
    // pfFinal (relative to 01-03) against bmFinal (relative to 01-05) would be
    // apples-to-oranges.
    const portfolioIndex = [
      { date: "2026-01-03", pct: "0" }, // portfolio's own base
      { date: "2026-01-04", pct: "1" },
      { date: "2026-01-05", pct: "5" }, // first date benchmark data also exists for
      { date: "2026-01-06", pct: "6" },
      { date: "2026-01-07", pct: "8" },
    ];
    const benchmarkIndex = [
      { date: "2026-01-05", pct: "0" }, // benchmark's own base (first trading day)
      { date: "2026-01-06", pct: "1" },
      { date: "2026-01-07", pct: "3" },
    ];

    const result = computeActiveReturn(portfolioIndex, benchmarkIndex);
    expect(result).not.toBeNull();
    // The window starts at the first COMMON date, not the portfolio's own first date.
    expect(result!.since).toBe("2026-01-05");

    // Rebased to 2026-01-05: portfolio index there is 105 (pct 5 relative to its own
    // base), rising to 108 by 01-06 → true return over the common window is
    // 108/105 - 1 ≈ 2.857%. Benchmark's own return over the same window is already a
    // correct 3% (its base already sits at 01-05). Active return is the small,
    // correct difference — not "8 - 3 = 5" (0.05 as a fraction), which is what the
    // pre-fix, unrebased subtraction of each series' raw final pct would have given.
    const expectedActiveReturn = 108 / 105 - 1 - 0.03;
    expect(Number(result!.activeReturn)).toBeCloseTo(expectedActiveReturn, 6);
    expect(Number(result!.activeReturn)).not.toBeCloseTo(0.05, 3);
  });

  it("returns null when fewer than 2 overlapping dates exist", () => {
    const portfolioIndex = [{ date: "2026-01-01", pct: "0" }];
    const benchmarkIndex = [{ date: "2026-01-01", pct: "0" }];
    expect(computeActiveReturn(portfolioIndex, benchmarkIndex)).toBeNull();
    expect(computeActiveReturn([], [])).toBeNull();
  });
});

describe("getUserBenchmarkConfig", () => {
  async function seedUser(app: Awaited<ReturnType<typeof buildApp>>, symbol?: string) {
    const authSub = crypto.randomUUID();
    const [u] = await app.db
      .insert(users)
      .values({
        authSub,
        email: `${authSub}@example.com`,
      })
      .returning();
    if (symbol) {
      await app.db.insert(userBenchmarkSymbols).values({
        userId: u.id,
        symbol,
        displayName: symbol,
        displayOrder: 0,
      });
    }
    return u;
  }

  it("returns default symbol and USD for a user with no preferences row", async () => {
    const app = await buildApp({ authKey: TEST_KEY });
    try {
      const config = await getUserBenchmarkConfig(app.db, crypto.randomUUID(), "USD");
      expect(config.symbol).toBe("^GSPC");
      expect(config.currency).toBe("USD");
    } finally {
      await app.close();
    }
  });

  it("returns USD when user has a benchmarkSymbol but no benchmark prices yet", async () => {
    const app = await buildApp({ authKey: TEST_KEY });
    try {
      const u = await seedUser(app, "^GDAXI");
      const config = await getUserBenchmarkConfig(app.db, u.id, "EUR");
      expect(config.symbol).toBe("^GDAXI");
      expect(config.currency).toBe("USD");
    } finally {
      await app.close();
    }
  });

  it("infers currency from the most recent benchmark price row", async () => {
    const app = await buildApp({ authKey: TEST_KEY });
    try {
      const u = await seedUser(app, "^N225");
      await app.db.insert(benchmarkPrices).values({
        userId: u.id,
        symbol: "^N225",
        date: "2026-01-14",
        close: "38500",
        currency: "JPY",
        source: "yahoo",
      });
      await app.db.insert(benchmarkPrices).values({
        userId: u.id,
        symbol: "^N225",
        date: "2026-01-15",
        close: "39000",
        currency: "JPY",
        source: "yahoo",
      });
      const config = await getUserBenchmarkConfig(app.db, u.id, "JPY");
      expect(config.symbol).toBe("^N225");
      expect(config.currency).toBe("JPY");
    } finally {
      await app.close();
    }
  });

  it("infers currency per-symbol, not per-user (two users, same symbol)", async () => {
    const app = await buildApp({ authKey: TEST_KEY });
    try {
      const uA = await seedUser(app, "^GDAXI");
      const uB = await seedUser(app, "^GDAXI");
      await app.db.insert(benchmarkPrices).values({
        userId: uA.id,
        symbol: "^GDAXI",
        date: "2026-01-15",
        close: "20000",
        currency: "EUR",
        source: "yahoo",
      });
      await app.db.insert(benchmarkPrices).values({
        userId: uB.id,
        symbol: "^GDAXI",
        date: "2026-01-15",
        close: "20000",
        currency: "EUR",
        source: "yahoo",
      });
      const [configA, configB] = await Promise.all([
        getUserBenchmarkConfig(app.db, uA.id, "JPY"),
        getUserBenchmarkConfig(app.db, uB.id, "JPY"),
      ]);
      expect(configA.currency).toBe("EUR");
      expect(configB.currency).toBe("EUR");
    } finally {
      await app.close();
    }
  });
});

describe("getUserBenchmarkSymbols", () => {
  async function seedUserWithBenchmarks(
    app: Awaited<ReturnType<typeof buildApp>>,
    entries: { symbol: string; displayName?: string; displayOrder: number }[],
  ) {
    const authSub = crypto.randomUUID();
    const [u] = await app.db
      .insert(users)
      .values({ authSub, email: `${authSub}@example.com` })
      .returning();
    for (const e of entries) {
      await app.db.insert(userBenchmarkSymbols).values({
        userId: u.id,
        symbol: e.symbol,
        displayName: e.displayName ?? e.symbol,
        displayOrder: e.displayOrder,
      });
    }
    return u;
  }

  it("returns the user's symbols in displayOrder, with inferred currency per symbol", async () => {
    const app = await buildApp({ authKey: TEST_KEY });
    try {
      const u = await seedUserWithBenchmarks(app, [
        { symbol: "^JKSE", displayName: "IDX Composite", displayOrder: 1 },
        { symbol: "^GSPC", displayName: "S&P 500", displayOrder: 0 },
      ]);
      await app.db.insert(benchmarkPrices).values({
        userId: u.id,
        symbol: "^GSPC",
        date: "2026-01-15",
        close: "4500",
        currency: "USD",
        source: "yahoo",
      });
      await app.db.insert(benchmarkPrices).values({
        userId: u.id,
        symbol: "^JKSE",
        date: "2026-01-15",
        close: "7200",
        currency: "IDR",
        source: "yahoo",
      });
      const got = await getUserBenchmarkSymbols(app.db, u.id);
      expect(got.map((s) => s.symbol)).toEqual(["^GSPC", "^JKSE"]);
      expect(got[0].currency).toBe("USD");
      expect(got[1].currency).toBe("IDR");
    } finally {
      await app.close();
    }
  });

  it("returns the ^GSPC default for a user with no rows (defensive)", async () => {
    const app = await buildApp({ authKey: TEST_KEY });
    try {
      const authSub = crypto.randomUUID();
      const [u] = await app.db
        .insert(users)
        .values({ authSub, email: `${authSub}@example.com` })
        .returning();
      const got = await getUserBenchmarkSymbols(app.db, u.id);
      expect(got).toEqual([
        { symbol: "^GSPC", displayName: "S&P 500", displayOrder: 0, currency: "USD" },
      ]);
    } finally {
      await app.close();
    }
  });
});

describe("getBenchmarkPricesMulti", () => {
  it("returns one date→close map per symbol, in a single round-trip", async () => {
    const app = await buildApp({ authKey: TEST_KEY });
    try {
      const authSub = crypto.randomUUID();
      const [u] = await app.db
        .insert(users)
        .values({ authSub, email: `${authSub}@example.com` })
        .returning();
      await app.db.insert(benchmarkPrices).values([
        {
          userId: u.id,
          symbol: "^GSPC",
          date: "2026-01-15",
          close: "4500",
          currency: "USD",
          source: "yahoo",
        },
        {
          userId: u.id,
          symbol: "^GSPC",
          date: "2026-01-16",
          close: "4550",
          currency: "USD",
          source: "yahoo",
        },
        {
          userId: u.id,
          symbol: "^JKSE",
          date: "2026-01-15",
          close: "7200",
          currency: "IDR",
          source: "yahoo",
        },
      ]);
      const got = await getBenchmarkPricesMulti(
        app.db,
        u.id,
        ["^GSPC", "^JKSE", "^NOPE"],
        ["2026-01-15", "2026-01-16"],
      );
      expect(got.get("^GSPC")?.get("2026-01-15")).toBe("4500");
      expect(got.get("^GSPC")?.get("2026-01-16")).toBe("4550");
      expect(got.get("^JKSE")?.get("2026-01-15")).toBe("7200");
      expect(got.get("^NOPE")).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  it("returns an empty map when no symbols are requested", async () => {
    const app = await buildApp({ authKey: TEST_KEY });
    try {
      const authSub = crypto.randomUUID();
      const [u] = await app.db
        .insert(users)
        .values({ authSub, email: `${authSub}@example.com` })
        .returning();
      const got = await getBenchmarkPricesMulti(app.db, u.id, [], ["2026-01-15"]);
      expect(got.size).toBe(0);
    } finally {
      await app.close();
    }
  });
});

describe("benchmarkClosesInCurrency (#1020)", () => {
  const closes = new Map([
    ["2011-03-02", "110"],
    ["2011-03-01", "100"],
    ["2011-03-03", "120"],
  ]);

  it("converts each close at its own date's rate and returns them date-sorted", async () => {
    const db = {} as never; // not touched: rates are supplied
    const ratesByDate = new Map([
      ["2011-03-01", { USD: "10000" }],
      ["2011-03-02", { USD: "11000" }],
      ["2011-03-03", { USD: "12000" }],
    ]);
    const got = await benchmarkClosesInCurrency(
      db,
      closes,
      ["2011-03-03", "2011-03-01", "2011-03-02", "2011-03-04"],
      "USD",
      "IDR",
      { ratesByDate },
    );
    expect(got.fxMissingDates).toBe(0);
    expect(got.closes).toEqual([
      { date: "2011-03-01", close: "1000000" },
      { date: "2011-03-02", close: "1210000" },
      { date: "2011-03-03", close: "1440000" },
    ]);
  });

  it("drops (and counts) days without a rate instead of converting them 1:1", async () => {
    const ratesByDate = new Map([
      ["2011-03-01", { USD: "10000" }],
      ["2011-03-03", { USD: "12000" }],
    ]);
    const got = await benchmarkClosesInCurrency(
      {} as never,
      closes,
      ["2011-03-01", "2011-03-02", "2011-03-03"],
      "USD",
      "IDR",
      { ratesByDate },
    );
    expect(got.fxMissingDates).toBe(1);
    expect(got.closes.map((c) => c.date)).toEqual(["2011-03-01", "2011-03-03"]);
  });

  it("passes closes through unchanged when the quote and target currency match", async () => {
    const got = await benchmarkClosesInCurrency(
      {} as never,
      closes,
      ["2011-03-01", "2011-03-02", "2011-03-03"],
      "IDR",
      "IDR",
    );
    expect(got).toEqual({
      closes: [
        { date: "2011-03-01", close: "100" },
        { date: "2011-03-02", close: "110" },
        { date: "2011-03-03", close: "120" },
      ],
      fxMissingDates: 0,
    });
  });

  it("loads the per-date rates itself when none are supplied", async () => {
    const app = await buildApp({ authKey: TEST_KEY });
    try {
      await app.db
        .insert(fxRates)
        .values([
          { base: "USD", quote: "IDR", rate: "10000", date: "2011-03-01" },
          { base: "USD", quote: "IDR", rate: "12000", date: "2011-03-03" },
        ])
        .onConflictDoNothing();
      const got = await benchmarkClosesInCurrency(
        app.db,
        closes,
        ["2011-03-01", "2011-03-02", "2011-03-03"],
        "USD",
        "IDR",
      );
      // 03-02 has no row of its own and carries 03-01's rate forward.
      expect(got.closes).toEqual([
        { date: "2011-03-01", close: "1000000" },
        { date: "2011-03-02", close: "1100000" },
        { date: "2011-03-03", close: "1440000" },
      ]);
    } finally {
      await app.close();
    }
  });
});

describe("benchmarkClosesInCurrency — FX provider plumbing", () => {
  it("cachedFxOnly never reaches the provider; otherwise the provider backfills", async () => {
    const app = await buildApp({ authKey: TEST_KEY });
    try {
      const closes = new Map([["2010-05-03", "100"]]);
      const getRateHistory = vi.fn(async () => ({ "2010-05-03": 15000 }));
      const provider = { getRate: vi.fn(async () => null), getRateHistory };
      const cached = await benchmarkClosesInCurrency(app.db, closes, ["2010-05-03"], "CAD", "IDR", {
        cachedFxOnly: true,
        fxProvider: provider,
      });
      expect(getRateHistory).not.toHaveBeenCalled();
      expect(cached).toEqual({ closes: [], fxMissingDates: 1 });
      const got = await benchmarkClosesInCurrency(app.db, closes, ["2010-05-03"], "CAD", "IDR", {
        fxProvider: provider,
      });
      expect(getRateHistory).toHaveBeenCalledOnce();
      expect(got.closes).toEqual([{ date: "2010-05-03", close: "1500000" }]);
    } finally {
      await app.close();
    }
  });
});

describe("carryForwardBenchmark", () => {
  it("carries Friday's value through Saturday and Sunday gaps", () => {
    const result = [
      { date: "2026-01-05", benchmarkIndex: undefined, benchmarkPct: undefined },
      { date: "2026-01-06", benchmarkIndex: undefined, benchmarkPct: undefined },
      { date: "2026-01-07", benchmarkIndex: undefined, benchmarkPct: undefined },
      { date: "2026-01-08", benchmarkIndex: undefined, benchmarkPct: undefined },
      { date: "2026-01-09", benchmarkIndex: undefined, benchmarkPct: undefined },
      { date: "2026-01-10", benchmarkIndex: undefined, benchmarkPct: undefined },
      { date: "2026-01-11", benchmarkIndex: undefined, benchmarkPct: undefined },
    ];
    const bmById = new Map([["2026-01-09", { date: "2026-01-09", index: "100.00", pct: "0" }]]);

    carryForwardBenchmark(result, bmById);

    expect(result[0].benchmarkPct).toBeUndefined();
    expect(result[1].benchmarkPct).toBeUndefined();
    expect(result[2].benchmarkPct).toBeUndefined();
    expect(result[3].benchmarkPct).toBeUndefined();
    expect(result[4].benchmarkPct).toBe("0");
    expect(result[5].benchmarkPct).toBe("0");
    expect(result[6].benchmarkPct).toBe("0");
  });

  it("updates the carried value when a new match appears mid-series", () => {
    const result: { date: string; benchmarkIndex?: string; benchmarkPct?: string }[] = [
      { date: "2026-01-09" },
      { date: "2026-01-10" },
      { date: "2026-01-11" },
      { date: "2026-01-12" },
    ];
    const bmById = new Map([
      ["2026-01-09", { date: "2026-01-09", index: "100.00", pct: "0" }],
      ["2026-01-12", { date: "2026-01-12", index: "103.00", pct: "3.00" }],
    ]);

    carryForwardBenchmark(result, bmById);

    expect(result[0].benchmarkPct).toBe("0");
    expect(result[1].benchmarkPct).toBe("0");
    expect(result[2].benchmarkPct).toBe("0");
    expect(result[3].benchmarkPct).toBe("3.00");
  });

  it("leaves pre-benchmark dates untouched", () => {
    const result: { date: string; benchmarkIndex?: string; benchmarkPct?: string }[] = [
      { date: "2026-01-01" },
      { date: "2026-01-02" },
      { date: "2026-01-09" },
    ];
    const bmById = new Map([["2026-01-09", { date: "2026-01-09", index: "100.00", pct: "0" }]]);

    carryForwardBenchmark(result, bmById);

    expect(result[0].benchmarkPct).toBeUndefined();
    expect(result[1].benchmarkPct).toBeUndefined();
    expect(result[2].benchmarkPct).toBe("0");
  });

  it("does nothing when bmById is empty", () => {
    const result: { date: string; benchmarkIndex?: string; benchmarkPct?: string }[] = [
      { date: "2026-01-09" },
      { date: "2026-01-10" },
    ];
    const bmById = new Map();

    carryForwardBenchmark(result, bmById);

    expect(result[0].benchmarkPct).toBeUndefined();
    expect(result[1].benchmarkPct).toBeUndefined();
  });
});

describe("ensureBenchmarkPrices (audit D3)", () => {
  const NOW = new Date("2026-06-20T12:00:00.000Z");

  async function seed(app: Awaited<ReturnType<typeof buildApp>>, dates: string[]) {
    const authSub = crypto.randomUUID();
    const [u] = await app.db
      .insert(users)
      .values({ authSub, email: `${authSub}@example.com` })
      .returning();
    if (dates.length > 0) {
      await app.db.insert(benchmarkPrices).values(
        dates.map((date) => ({
          userId: u.id,
          symbol: "^GSPC",
          date,
          close: "100",
          currency: "USD",
          source: "yahoo",
        })),
      );
    }
    return u;
  }

  const md = (getHistoryFrom: ReturnType<typeof vi.fn>) =>
    (async () => ({ getHistoryFrom })) as never;

  it("a weekend-only gap triggers no provider call", async () => {
    clearBenchmarkFetchCache();
    const app = await buildApp({ authKey: TEST_KEY });
    try {
      // Fri 2026-06-05 priced; Sat/Sun have no rows.
      const u = await seed(app, ["2026-06-05"]);
      const getHistoryFrom = vi.fn(async (..._a: unknown[]) => [] as unknown[]);
      await ensureBenchmarkPrices(
        app.db,
        md(getHistoryFrom),
        u.id,
        "^GSPC",
        ["2026-06-05", "2026-06-06", "2026-06-07"],
        NOW,
      );
      expect(getHistoryFrom).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("fetches from the earliest real gap, writes chunked rows, and only once per day", async () => {
    clearBenchmarkFetchCache();
    const app = await buildApp({ authKey: TEST_KEY });
    try {
      const u = await seed(app, []);
      const candles = Array.from({ length: 3 }, (_, i) => ({
        date: `2026-06-0${i + 1}`,
        close: "10",
        currency: "USD",
      }));
      const getHistoryFrom = vi.fn(async (..._a: unknown[]) => candles);
      const dates = ["2026-06-01", "2026-06-02", "2026-06-03"];
      await ensureBenchmarkPrices(app.db, md(getHistoryFrom), u.id, "^GSPC", dates, NOW);
      expect(getHistoryFrom).toHaveBeenCalledTimes(1);
      expect(getHistoryFrom.mock.calls[0]![1]).toBe("2026-06-01");
      const rows = await app.db.select().from(benchmarkPrices);
      expect(rows.filter((r) => r.userId === u.id)).toHaveLength(3);

      // A provider that cannot fill the range is not asked again the same day.
      const u2 = await seed(app, []);
      const empty = vi.fn(async (..._a: unknown[]) => [] as unknown[]);
      await ensureBenchmarkPrices(app.db, md(empty), u2.id, "^GSPC", dates, NOW);
      await ensureBenchmarkPrices(app.db, md(empty), u2.id, "^GSPC", dates, NOW);
      expect(empty).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });
});
