import { describe, it, expect } from "vitest";
import {
  aggregateIncome,
  projectDividends,
  projectNextYearDividends,
  type IncomeEntry,
} from "../src/index.js";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

// "now" is fixed so trailing-12m / this-year / last-year windows are deterministic.
const NOW = d("2026-06-15");

// EUR→IDR at 17000; everything else passes through unconverted.
const fx = (from: string, to: string) => (from === "EUR" && to === "IDR" ? "17000" : "1");

const events: IncomeEntry[] = [
  // 2024
  {
    instrumentId: "bbca",
    symbol: "BBCA",
    name: "BCA",
    assetClass: "equity",
    type: "dividend",
    price: "100",
    currency: "IDR",
    executedAt: d("2024-03-01"),
  },
  // 2025
  {
    instrumentId: "bbca",
    symbol: "BBCA",
    name: "BCA",
    assetClass: "equity",
    type: "dividend",
    price: "200",
    currency: "IDR",
    executedAt: d("2025-03-01"),
  },
  {
    instrumentId: "fr01",
    symbol: "FR01",
    name: "Bond",
    assetClass: "bond",
    type: "coupon",
    price: "50",
    currency: "IDR",
    executedAt: d("2025-09-01"),
  },
  // 2026 (this year, all within TTM)
  {
    instrumentId: "bbca",
    symbol: "BBCA",
    name: "BCA",
    assetClass: "equity",
    type: "dividend",
    price: "300",
    currency: "IDR",
    executedAt: d("2026-03-01"),
  },
  {
    instrumentId: "vwrl",
    symbol: "VWRL",
    name: "Vanguard",
    assetClass: "etf",
    type: "dividend",
    price: "1",
    currency: "EUR",
    executedAt: d("2026-05-01"),
  },
];

describe("aggregateIncome", () => {
  const stats = aggregateIncome({
    events,
    displayCurrency: "IDR",
    fx,
    now: NOW,
    forecastCoupons: [{ amount: "50", currency: "IDR" }],
  });

  it("totals income per calendar year (FX-normalized) with payment counts", () => {
    expect(stats.byYear).toEqual([
      // Instrument payments only: no cash interest.
      { year: "2024", total: "100", paymentCount: 1, taxWithheld: "0", cashInterest: "0" },
      { year: "2025", total: "250", paymentCount: 2, taxWithheld: "0", cashInterest: "0" },
      // 300 IDR + 1 EUR×17000 = 17300
      { year: "2026", total: "17300", paymentCount: 2, taxWithheld: "0", cashInterest: "0" },
    ]);
  });

  it("builds an ascending monthly series across history", () => {
    expect(stats.monthly.map((m) => m.month)).toEqual([
      "2024-03",
      "2025-03",
      "2025-09",
      "2026-03",
      "2026-05",
    ]);
  });

  it("computes TTM, this-year and last-year totals", () => {
    // TTM = last 12 months from 2026-06-15: 2025-09 (50) + 2026-03 (300) + 2026-05 (17000)
    expect(stats.ttm).toBe("17350");
    expect(stats.thisYear).toBe("17300");
    expect(stats.lastYear).toBe("250");
  });

  it("computes the year-over-year delta", () => {
    expect(stats.deltaAbs).toBe("17050"); // 17300 − 250
    expect(stats.deltaPct).toBeCloseTo((17300 - 250) / 250);
  });

  it("returns a null delta percentage when last year had no income", () => {
    const only2026 = aggregateIncome({
      events: events.filter((e) => e.executedAt.getUTCFullYear() === 2026),
      displayCurrency: "IDR",
      fx,
      now: NOW,
    });
    expect(only2026.lastYear).toBe("0");
    expect(only2026.deltaPct).toBeNull();
  });

  it("forecasts next year as projected coupons + the TTM dividend run-rate", () => {
    // TTM dividends only = 300 + 17000 = 17300; coupons = 50 → 17350
    expect(stats.forecastNextYear).toBe("17350");
  });

  it("sums lifetime income and the average per payment", () => {
    expect(stats.lifetimeTotal).toBe("17650"); // 100+250+17300
    expect(stats.paymentCount).toBe(5);
    expect(stats.averagePerPayment).toBe("3530"); // 17650 / 5
  });

  it("ranks top contributors with their share of lifetime income", () => {
    expect(stats.byInstrument[0]).toMatchObject({ symbol: "VWRL", total: "17000" });
    const bbca = stats.byInstrument.find((i) => i.symbol === "BBCA");
    expect(bbca?.total).toBe("600"); // 100+200+300
    expect(bbca?.pct).toBeCloseTo(600 / 17650);
  });

  it("counts each instrument's payments over the lifetime, including rows older than three years", () => {
    expect(stats.byInstrument.find((i) => i.symbol === "BBCA")?.paymentCount).toBe(3);
    expect(stats.byInstrument.find((i) => i.symbol === "VWRL")?.paymentCount).toBe(1);
    expect(stats.byInstrument.find((i) => i.symbol === "FR01")?.paymentCount).toBe(1);

    const long = aggregateIncome({
      events: [
        {
          instrumentId: "old",
          symbol: "OLD",
          assetClass: "equity",
          type: "dividend",
          price: "10",
          currency: "IDR",
          executedAt: d("2021-01-15"),
        },
        {
          instrumentId: "old",
          symbol: "OLD",
          assetClass: "equity",
          type: "dividend",
          price: "20",
          currency: "IDR",
          executedAt: d("2026-05-01"),
        },
        {
          instrumentId: "old",
          symbol: "OLD",
          assetClass: "equity",
          type: "dividend",
          price: "30",
          currency: "IDR",
          executedAt: d("2026-05-01"),
        },
      ],
      displayCurrency: "IDR",
      fx,
      now: NOW,
    });
    // The 2021 row is older than the route's three-year event window; two rows on one day count
    // twice (like the scope-wide paymentCount), and the count matches the lifetime total.
    expect(long.byInstrument).toEqual([
      {
        instrumentId: "old",
        symbol: "OLD",
        name: null,
        displayName: null,
        total: "60",
        pct: 1,
        paymentCount: 3,
      },
    ]);
  });

  it("breaks income down by asset class and by currency (native + normalized)", () => {
    const etf = stats.byAssetClass.find((c) => c.assetClass === "etf");
    expect(etf?.total).toBe("17000");
    const eur = stats.byCurrency.find((c) => c.currency === "EUR");
    expect(eur).toMatchObject({ totalNative: "1", totalNormalized: "17000" });
    const idr = stats.byCurrency.find((c) => c.currency === "IDR");
    expect(idr?.totalNative).toBe("650"); // 100+200+50+300
  });

  it("breaks trailing-12-month income down by asset class and currency, summing to ttm", () => {
    expect(stats.byAssetClassTtm).toHaveLength(3);
    const ttmClassSum = stats.byAssetClassTtm.reduce((s, c) => s + Number(c.total), 0);
    expect(String(ttmClassSum)).toBe(stats.ttm);
    expect(stats.byAssetClassTtm.reduce((s, c) => s + c.pct, 0)).toBeCloseTo(1);
    expect(stats.byAssetClassTtm.find((c) => c.assetClass === "equity")?.total).toBe("300");

    expect(stats.byCurrencyTtm).toEqual([
      { currency: "EUR", totalNative: "1", totalNormalized: "17000" },
      { currency: "IDR", totalNative: "350", totalNormalized: "350" },
    ]);
    const ttmCurrencySum = stats.byCurrencyTtm.reduce((s, c) => s + Number(c.totalNormalized), 0);
    expect(String(ttmCurrencySum)).toBe(stats.ttm);
  });

  it("excludes a payment just outside the 12-month window from TTM breakdowns", () => {
    const boundary = aggregateIncome({
      events: [
        {
          instrumentId: "a",
          symbol: "A",
          assetClass: "equity",
          type: "dividend",
          price: "100",
          currency: "USD",
          executedAt: d("2025-06-14"),
        },
        {
          instrumentId: "b",
          symbol: "B",
          assetClass: "bond",
          type: "coupon",
          price: "40",
          currency: "IDR",
          executedAt: d("2025-06-15"),
        },
      ],
      displayCurrency: "IDR",
      fx,
      now: NOW,
    });
    expect(boundary.ttm).toBe("40");
    expect(boundary.byAssetClassTtm).toEqual([{ assetClass: "bond", total: "40", pct: 1 }]);
    expect(boundary.byCurrencyTtm).toEqual([
      { currency: "IDR", totalNative: "40", totalNormalized: "40" },
    ]);
    // Lifetime breakdowns still contain both.
    expect(boundary.byAssetClass).toHaveLength(2);
    expect(boundary.byCurrency).toHaveLength(2);
  });

  it("handles an empty event list without dividing by zero", () => {
    const empty = aggregateIncome({ events: [], displayCurrency: "IDR", now: NOW });
    expect(empty.lifetimeTotal).toBe("0");
    expect(empty.averagePerPayment).toBe("0");
    expect(empty.byInstrument).toEqual([]);
    expect(empty.forecastNextYear).toBe("0");
    expect(empty.forecastRestOfYear).toBe("0");
    expect(empty.forecastFullYear).toBe("0");
  });

  it("scales the TTM dividend run-rate by the current/historical quantity ratio for forecastNextYear", () => {
    const statsScaled = aggregateIncome({
      events,
      displayCurrency: "IDR",
      fx,
      now: NOW,
      forecastCoupons: [{ amount: "50", currency: "IDR" }],
      heldQty: new Map([
        ["bbca", "200"],
        ["vwrl", "5"],
      ]),
      qtyAt: (instId, _at) => {
        if (instId === "bbca") {
          return "100";
        }
        if (instId === "vwrl") {
          return "1";
        }
        return "0";
      },
    });

    // BBCA: TTM actual 300 IDR * (200 / 100) = 600 IDR
    // VWRL: TTM actual 17000 IDR * (5 / 1) = 85000 IDR
    // Total: 85600 IDR + 50 IDR coupons = 85650 IDR
    expect(statsScaled.forecastNextYear).toBe("85650");
  });

  it("scales TTM dividends to 0 for positions that are no longer held", () => {
    const statsScaled = aggregateIncome({
      events,
      displayCurrency: "IDR",
      fx,
      now: NOW,
      forecastCoupons: [],
      heldQty: new Map([["bbca", "100"]]),
      qtyAt: (_instId, _at) => "100",
    });

    // BBCA: TTM actual 300 IDR * (100 / 100) = 300 IDR
    // VWRL: not in heldQty -> 0 IDR
    // Total: 300 IDR
    expect(statsScaled.forecastNextYear).toBe("300");
  });

  it("falls back to ttmDividends (TTM scaled) for forecastNextYear when no projection given", () => {
    // forecastNextYear falls back to the on-position scaled TTM: zero for sold-out
    // instruments, reflecting that no future income is expected from a closed position.
    const result = aggregateIncome({
      events: [
        {
          instrumentId: "bbca",
          type: "dividend",
          price: "300",
          currency: "IDR",
          executedAt: d("2026-03-01"),
        },
      ],
      displayCurrency: "IDR",
      now: NOW,
      heldQty: new Map([["bbca", "200"]]),
      qtyAt: () => "100",
    });
    // scaled TTM = 300 × (200/100) = 600 IDR; forecastNextYear mirrors this.
    expect(result.forecastNextYear).toBe("600");
  });
});

describe("aggregateIncome — forecastRestOfYear / forecastFullYear", () => {
  // now = 2026-06-15; this-year actuals = 300 IDR (2026-03-01) + 17000 IDR (2026-05-01 EUR×17000)
  const thisYearActual = "17300";

  it("sums projected dividends + rest-of-year coupons (no FX)", () => {
    const result = aggregateIncome({
      events,
      displayCurrency: "IDR",
      fx,
      now: NOW,
      projectedDividends: [{ amount: "200000", currency: "IDR" }],
      restOfYearCoupons: [{ amount: "50000", currency: "IDR" }],
    });
    expect(result.forecastRestOfYear).toBe("250000");
    expect(result.forecastFullYear).toBe(
      String(Number(thisYearActual) + 250000), // 17300 + 250000
    );
  });

  it("FX-converts projected dividends to display currency", () => {
    const result = aggregateIncome({
      events,
      displayCurrency: "IDR",
      fx, // EUR→IDR = 17000
      now: NOW,
      projectedDividends: [{ amount: "2", currency: "EUR" }], // 2 × 17000 = 34000
      restOfYearCoupons: [],
    });
    expect(result.forecastRestOfYear).toBe("34000");
    expect(result.forecastFullYear).toBe(String(Number(thisYearActual) + 34000));
  });

  it("is zero when no projected dividends or rest-of-year coupons are provided", () => {
    const result = aggregateIncome({ events, displayCurrency: "IDR", fx, now: NOW });
    expect(result.forecastRestOfYear).toBe("0");
    expect(result.forecastFullYear).toBe(thisYearActual);
  });

  it("does not double-count this-year actuals (forecastFullYear = thisYear + forecastRestOfYear)", () => {
    const result = aggregateIncome({
      events,
      displayCurrency: "IDR",
      fx,
      now: NOW,
      projectedDividends: [{ amount: "5000", currency: "IDR" }],
    });
    expect(Number(result.forecastFullYear)).toBe(
      Number(result.thisYear) + Number(result.forecastRestOfYear),
    );
  });
});

describe("aggregateIncome — cash interest in the forecasts", () => {
  const now = d("2026-07-01");
  const other = (
    over: Partial<NonNullable<Parameters<typeof aggregateIncome>[0]["otherEvents"]>[number]>,
  ) => ({
    type: "interest",
    amount: "100",
    currency: "EUR",
    executedAt: d("2026-03-01"),
    instrumentId: null,
    ...over,
  });
  const run = (otherEvents: ReturnType<typeof other>[]) =>
    aggregateIncome({
      events: [],
      otherEvents,
      displayCurrency: "EUR",
      fx: () => "1",
      now,
      projectedDividendsNextYear: [{ amount: "30", currency: "EUR" }],
      projectedDividends: [{ amount: "10", currency: "EUR" }],
    });

  it("carries the last twelve months' cash interest into next year and the rest of this one", () => {
    const r = run([other({}), other({ amount: "50", executedAt: d("2025-08-01") })]);
    expect(r.forecastNextYearCashInterest).toBe("150");
    expect(r.forecastNextYear).toBe("180");
    // 2026-07-01 → Dec 31 is 183 days of 365.
    expect(Number(r.forecastRestOfYearCashInterest)).toBeCloseTo((150 * 183) / 365, 8);
    expect(Number(r.forecastRestOfYear)).toBeCloseTo(10 + (150 * 183) / 365, 8);
    expect(Number(r.forecastFullYear)).toBeCloseTo(100 + 10 + (150 * 183) / 365, 8);
  });

  it("leaves out old interest, bonuses, tax debits and an instrument's interest", () => {
    const r = run([
      other({ amount: "70", executedAt: d("2025-06-30") }),
      other({ type: "bonus_cash", amount: "20" }),
      other({ type: "tax", amount: "-5" }),
      other({ amount: "9", instrumentId: "bond" }),
    ]);
    expect(r.forecastNextYearCashInterest).toBe("0");
    expect(r.forecastRestOfYearCashInterest).toBe("0");
    expect(r.forecastNextYear).toBe("30");
    expect(r.forecastRestOfYear).toBe("10");
  });

  it("is zero without cash interest and leaves the forecasts as they were", () => {
    const r = run([]);
    expect(r.forecastNextYearCashInterest).toBe("0");
    expect(r.forecastRestOfYearCashInterest).toBe("0");
    expect(r.forecastNextYear).toBe("30");
    expect(r.forecastRestOfYear).toBe("10");
  });
});

describe("projectDividends", () => {
  // Fixed "now" → source window = (2025-06-15, 2025-12-31]; horizon end = 2026-12-31.
  const NOW = d("2026-06-15");

  /** Minimal IncomeEntry for a dividend transaction. */
  const hist = (id: string, iso: string, amount: string, currency = "USD"): IncomeEntry => ({
    instrumentId: id,
    type: "dividend",
    price: amount,
    currency,
    executedAt: d(iso),
  });

  it("returns empty when the instrument has no recorded position (root cause of the MSFT production bug)", () => {
    // MSFT had dividend transactions imported from the DKB Girokonto CSV but no buy
    // rows — the purchase predated the exported window so no position was ever recorded.
    // projectDividends skips any instrument where heldQty ≤ 0 (income.ts:146-147),
    // so MSFT produced historical income but zero dividend forecast.
    const past = [hist("msft", "2025-09-12", "8.00")]; // inside source window
    const heldQty = new Map<string, string>(); // no position recorded → not in map
    expect(projectDividends(past, heldQty, () => "0", NOW)).toHaveLength(0);
  });

  it("projects nothing on Dec 31: the source window and the horizon are both empty", () => {
    // On Dec 31 the source window (now - 1yr, Dec 31 last year] is a sliver and a payment in it
    // would project to today or earlier, which is not strictly future. Pinned so the year-end
    // boundary is explicit (the API forecast tests freeze the clock mid-year and don't cover it).
    const dec31 = new Date("2026-12-31T12:00:00.000Z");
    const past = [hist("msft", "2025-12-31", "8.00"), hist("msft", "2025-11-15", "8.00")];
    const heldQty = new Map([["msft", "10"]]);
    expect(projectDividends(past, heldQty, () => "10", dec31)).toHaveLength(0);
  });

  it("projects dividends for a held instrument with history in the source window", () => {
    // Once the opening buy is added, both Sep and Dec entries project one year forward.
    const past = [hist("msft", "2025-09-12", "8.00"), hist("msft", "2025-12-12", "8.00")];
    const heldQty = new Map([["msft", "10"]]);
    const result = projectDividends(past, heldQty, () => "10", NOW);
    expect(result).toHaveLength(2);
    expect(result[0].date).toBe("2026-09-12");
    expect(result[1].date).toBe("2026-12-12");
    expect(result.every((r) => r.currency === "USD")).toBe(true);
  });

  it("skips dividends outside the source window (before now-1yr)", () => {
    // Mar 2025 is before pastStart (2025-06-15) → not replayed.
    const past = [hist("msft", "2025-03-12", "7.50")];
    const heldQty = new Map([["msft", "10"]]);
    expect(projectDividends(past, heldQty, () => "10", NOW)).toHaveLength(0);
  });

  it("scales the projected amount by the current/historical quantity ratio", () => {
    // Historical qty = 5 shares; current qty = 10 → amount doubles.
    const past = [hist("msft", "2025-09-12", "4.00")];
    const heldQty = new Map([["msft", "10"]]);
    const result = projectDividends(past, heldQty, () => "5", NOW);
    expect(result).toHaveLength(1);
    expect(Number(result[0].amount)).toBeCloseTo(8.0); // 4.00 × (10 / 5)
  });

  it("emits source: flat on every entry", () => {
    const past = [hist("msft", "2025-09-12", "8.00")];
    const heldQty = new Map([["msft", "10"]]);
    const result = projectDividends(past, heldQty, () => "10", NOW);
    expect(result[0].source).toBe("flat");
  });

  it("without accumulation, projects flat at currentQty (back-compat)", () => {
    const past = [hist("msft", "2025-09-12", "8.00")];
    const heldQty = new Map([["msft", "10"]]);
    const result = projectDividends(past, heldQty, () => "10", NOW);
    expect(result[0].quantity).toBe("10");
    expect(result[0].assumesContributions).toBeUndefined();
  });

  it("scales projected quantity by accumulation rate (assumesContributions flag)", () => {
    // Payment on 2025-09-12 → projected one year forward to 2026-09-12, which is
    // 3 months ahead of NOW (2026-06-15). Accumulation rate = 2 shares/month →
    // projectedQty = 10 + 2×3 = 16.
    const past = [hist("grower", "2025-09-12", "8.00")]; // perShare = 8/10 = 0.8
    const heldQty = new Map([["grower", "10"]]);
    const accumulation = new Map([["grower", "2"]]); // 2 shares/month
    const result = projectDividends(past, heldQty, () => "10", NOW, { accumulation });
    expect(result).toHaveLength(1);
    expect(result[0].assumesContributions).toBe(true);
    expect(Number(result[0].quantity)).toBeCloseTo(16, 4);
    // amount = perShare (0.8) × projectedQty (16) = 12.8
    expect(Number(result[0].amount)).toBeCloseTo(12.8, 4);
    expect(Number(result[0].perShare)).toBeCloseTo(0.8, 4);
  });

  it("nets same-month correction fragments into one payment before replay (US-REIT reclassification)", () => {
    // A real monthly ~8.00 payment in Sep, but Nov is a reclassification month split into
    // 3 small legs (5.00 - 3.00 + 6.00 = 8.00, the same true economic payment). Without
    // bucketing this would emit 4 projected entries (3 for Nov alone, tiny/diluted); with
    // bucketing it must emit exactly 2 — one per calendar month, each netted to 8.00.
    const past = [
      hist("msft", "2025-09-12", "8.00"),
      hist("msft", "2025-11-03", "5.00"),
      hist("msft", "2025-11-14", "-3.00"),
      hist("msft", "2025-11-27", "6.00"),
    ];
    const heldQty = new Map([["msft", "10"]]);
    const result = projectDividends(past, heldQty, () => "10", NOW);
    expect(result).toHaveLength(2);
    expect(result[0].date).toBe("2026-09-12");
    expect(Number(result[0].amount)).toBeCloseTo(8.0);
    // The Nov bucket's representative date is the LATEST leg (11-27) shifted a year.
    expect(result[1].date).toBe("2026-11-27");
    expect(Number(result[1].amount)).toBeCloseTo(8.0);
  });
});

// ---------------------------------------------------------------------------
// projectNextYearDividends — cadence/growth/accumulation engine
// ---------------------------------------------------------------------------

describe("projectNextYearDividends", () => {
  // Fixed NOW = 2026-06-15; next-year window = (Dec 31 2026, Dec 31 2027].
  const NOW = d("2026-06-15");
  const nextYearStart = "2026-12-31";
  const nextYearEnd = "2027-12-31";

  const hist = (id: string, iso: string, amount: string, currency = "USD"): IncomeEntry => ({
    instrumentId: id,
    type: "dividend",
    price: amount,
    currency,
    executedAt: d(iso),
  });

  it("projects one annual payment in the next calendar year for an annual payer", () => {
    // BBCA paid annually in March; project to March 2027.
    const past = [hist("bbca", "2025-03-01", "300")];
    const heldQty = new Map([["bbca", "100"]]);
    const result = projectNextYearDividends(past, heldQty, () => "100", NOW);
    expect(result).toHaveLength(1);
    expect(result[0].date).toBe("2027-03-01");
    expect(result[0].source).toBe("flat"); // only 1 year of data → no growth
    expect(result[0].growthApplied).toBeUndefined();
  });

  it("projects four quarterly payments for a quarterly payer", () => {
    // Quarterly payer with last payment Dec 2025; cadence = 3 months.
    const past = [
      hist("msft", "2025-03-12", "0.75"),
      hist("msft", "2025-06-12", "0.75"),
      hist("msft", "2025-09-12", "0.80"),
      hist("msft", "2025-12-12", "0.80"),
    ];
    const heldQty = new Map([["msft", "10"]]);
    const result = projectNextYearDividends(past, heldQty, () => "10", NOW);
    // 2027: 03, 06, 09, 12 from last payment 2025-12 + 3m steps.
    expect(result).toHaveLength(4);
    expect(result.every((r) => r.date > nextYearStart && r.date <= nextYearEnd)).toBe(true);
    // All dates should be in 2027.
    expect(result.every((r) => r.date.startsWith("2027"))).toBe(true);
  });

  it("projects two semiannual payments for a semiannual payer", () => {
    const past = [hist("bond1", "2025-03-01", "500"), hist("bond1", "2025-09-01", "500")];
    const heldQty = new Map([["bond1", "10"]]);
    const result = projectNextYearDividends(past, heldQty, () => "10", NOW);
    expect(result).toHaveLength(2);
    expect(result.every((r) => r.date.startsWith("2027"))).toBe(true);
  });

  it("applies YoY per-share growth and tags source: grown", () => {
    // Semiannual payer (2 payments/yr = 2 per window) with growing per-share.
    // Rolling windows (NOW = 2026-06-15):
    //   prior  (2024-06-15, 2025-06-15]: 2024-09-01, 2025-03-01 — perShare=10 each
    //   trailing (2025-06-15, 2026-06-15]: 2025-09-01, 2026-03-01 — perShare=11 each
    //   2 payments per window → gate passes; growthFactor = 11/10 = 1.1
    //   base = trailing-12mo mean = 11; perShareFinal = 11 × 1.1 = 12.1
    const past = [
      hist("aapl", "2024-09-01", "100"), // prior window — perShare=10
      hist("aapl", "2025-03-01", "100"), // prior window — perShare=10
      hist("aapl", "2025-09-01", "110"), // trailing window — perShare=11
      hist("aapl", "2026-03-01", "110"), // trailing window — perShare=11
    ];
    const heldQty = new Map([["aapl", "10"]]);
    // qtyAt: always 10 shares (constant position)
    const result = projectNextYearDividends(past, heldQty, () => "10", NOW, {
      applyGrowth: true,
    });
    expect(result).toHaveLength(2); // semiannual → 2 payments in 2027
    expect(result[0].source).toBe("grown");
    expect(result[0].growthApplied).toBeCloseTo(1.1, 5);
    // base = trailing-12mo mean(11); × growthFactor(1.1) × qty(10) = 121
    expect(Number(result[0].amount)).toBeCloseTo(121.0, 2);
  });

  it("clamps growth factor to 0.5 when dividend was cut by more than half", () => {
    // Semiannual payer (2 per window) — ensures gate passes so the clamp is tested.
    // prior window: perShare = 5 each; trailing window: perShare = 0.5 each
    // raw factor = 0.5/5 = 0.1 → clamped to 0.5
    const past = [
      hist("cutco", "2024-09-01", "50"), // prior window — perShare=5
      hist("cutco", "2025-03-01", "50"), // prior window — perShare=5
      hist("cutco", "2025-09-01", "5"), // trailing window — perShare=0.5
      hist("cutco", "2026-03-01", "5"), // trailing window — perShare=0.5
    ];
    const heldQty = new Map([["cutco", "10"]]);
    const result = projectNextYearDividends(past, heldQty, () => "10", NOW, {
      applyGrowth: true,
    });
    expect(result).toHaveLength(2);
    expect(result[0].growthApplied).toBeCloseTo(0.5, 5); // clamped
  });

  it("clamps growth factor to 2.0 when dividend doubled or more", () => {
    // Semiannual payer (2 per window) — ensures gate passes so the clamp is tested.
    // prior window: perShare = 1 each; trailing window: perShare = 10 each
    // raw factor = 10/1 = 10 → clamped to 2.0
    const past = [
      hist("raiseco", "2024-09-01", "10"), // prior window — perShare=1
      hist("raiseco", "2025-03-01", "10"), // prior window — perShare=1
      hist("raiseco", "2025-09-01", "100"), // trailing window — perShare=10
      hist("raiseco", "2026-03-01", "100"), // trailing window — perShare=10
    ];
    const heldQty = new Map([["raiseco", "10"]]);
    const result = projectNextYearDividends(past, heldQty, () => "10", NOW, {
      applyGrowth: true,
    });
    expect(result).toHaveLength(2);
    expect(result[0].growthApplied).toBeCloseTo(2.0, 5); // clamped
  });

  it("excludes one-off dividends from the growth ratio", () => {
    // Prior window: 3 regular quarterly payments at perShare=1 plus 1 special at perShare=30.
    // Trailing window: 3 payments at perShare=4.
    // Without one-off guard: prior mean=(1+1+1+30)/4=8.25; trailing=4; factor=4/8.25≈0.48→clamped 0.5
    // With one-off guard: median of [1,1,1,30]=1; filter >2*1=2 → exclude 30; prior mean=1
    //   factor = trailing(4) / prior(1) = 4 → clamped to 2.0
    const past = [
      hist("spec", "2024-09-01", "10"), // perShare=1 regular — prior window
      hist("spec", "2024-12-01", "10"), // perShare=1 regular — prior window
      hist("spec", "2025-03-01", "10"), // perShare=1 regular — prior window
      hist("spec", "2025-05-01", "300"), // perShare=30 SPECIAL — prior window (excluded)
      hist("spec", "2025-09-01", "40"), // perShare=4 regular — trailing window
      hist("spec", "2025-12-01", "40"), // perShare=4 regular — trailing window
      hist("spec", "2026-03-01", "40"), // perShare=4 regular — trailing window
    ];
    const heldQty = new Map([["spec", "10"]]);
    const result = projectNextYearDividends(past, heldQty, () => "10", NOW, {
      applyGrowth: true,
    });
    expect(result).toHaveLength(4); // quarterly → 4 payments in 2027
    // With one-off guard: prior filtered mean = 1; trailing mean = 4; factor = 4 → clamped to 2.0
    expect(result[0].growthApplied).toBeCloseTo(2.0, 5);
  });

  it("quarterly payer with incomplete current calendar year does not produce false negative growth", () => {
    // Simulates MSFT: 4 quarterly payments in the prior 12-month window at perShare=0.62,
    // then 3 in the trailing window at perShare=0.67 (current year is mid-year, incomplete).
    // Old (calendar-year sums) approach: trailing-year partial sum (1 payment) vs full prior-year
    // sum (4 payments) collapses to 0.25 → clamped to 0.5 (false −50% growth signal).
    // New (rolling per-payment averages): trailing mean 0.67 vs prior mean 0.62 → +8%.
    const past = [
      hist("msft2", "2024-09-13", "0.62"), // prior window — perShare=0.62
      hist("msft2", "2024-12-13", "0.62"), // prior window
      hist("msft2", "2025-03-14", "0.62"), // prior window
      hist("msft2", "2025-06-14", "0.62"), // prior window (just before cutoff12mo)
      hist("msft2", "2025-09-12", "0.67"), // trailing window — perShare=0.67
      hist("msft2", "2025-12-12", "0.67"), // trailing window
      hist("msft2", "2026-03-13", "0.67"), // trailing window
    ];
    const heldQty = new Map([["msft2", "1"]]);
    const result = projectNextYearDividends(past, heldQty, () => "1", NOW, {
      applyGrowth: true,
    });
    expect(result).toHaveLength(4); // quarterly → 4 payments in 2027
    // Rolling means: trailing avg = 0.67, prior avg = 0.62 → factor ≈ 1.08 (positive growth)
    // Old calendar-sum code would clamp to 0.5 (false negative from partial current year)
    expect(result[0].growthApplied).toBeGreaterThan(1.0);
    expect(result[0].growthApplied).toBeLessThan(1.2);
  });

  it("does not apply growth when applyGrowth is false", () => {
    const past = [
      hist("flat", "2024-03-01", "10"),
      hist("flat", "2025-03-01", "20"), // 2× growth
    ];
    const heldQty = new Map([["flat", "10"]]);
    const result = projectNextYearDividends(past, heldQty, () => "10", NOW, {
      applyGrowth: false,
    });
    expect(result[0].source).toBe("flat");
    expect(result[0].growthApplied).toBeUndefined();
    // amount = 20/10 perShare × 1.0 factor × 10 qty = 20
    expect(Number(result[0].amount)).toBeCloseTo(20, 2);
  });

  it("skips instruments not in heldQty (fully sold)", () => {
    const past = [hist("gone", "2025-09-12", "8.00")];
    const heldQty = new Map<string, string>(); // not held
    expect(projectNextYearDividends(past, heldQty, () => "10", NOW)).toHaveLength(0);
  });

  it("skips instruments with no payment in the trailing 24 months", () => {
    // Only payment was in 2023, more than 24 months ago.
    const past = [hist("old", "2023-03-01", "100")];
    const heldQty = new Map([["old", "10"]]);
    expect(projectNextYearDividends(past, heldQty, () => "10", NOW)).toHaveLength(0);
  });

  it("scales projected quantity by accumulation rate (assumesContributions flag)", () => {
    // Annual payer; current qty = 10, accumulation rate = 1 share/month.
    // Next annual payment ≈ 6 months ahead (Dec 2025 + 12 = Dec 2026; next = Dec 2027).
    // monthsAhead ≈ 18; projectedQty = 10 + 1×18 = 28.
    const past = [hist("grower", "2025-12-01", "100")]; // perShare = 100/10 = 10
    const heldQty = new Map([["grower", "10"]]);
    const accumulation = new Map([["grower", "1"]]); // 1 share/month
    const result = projectNextYearDividends(past, heldQty, () => "10", NOW, {
      accumulation,
      applyGrowth: false,
    });
    expect(result).toHaveLength(1);
    expect(result[0].assumesContributions).toBe(true);
    // projectedQty > currentQty (10), so amount > base (10 perShare × 10 qty = 100).
    expect(Number(result[0].amount)).toBeGreaterThan(100);
  });

  it("annual payer (1 payment per 12-month window) projects flat — no spurious growth badge", () => {
    // Regression for MWOF −48% bug: an annual ETF with an accumulating share base
    // appears to have a halving per-share because each 12-month window holds only
    // one data point. MIN_PAYMENTS_FOR_GROWTH = 2 gates the ratio and returns flat.
    //
    // Simulated data mirrors the production case:
    //   2025-02-01: total €77, histQty=100 → perShare=0.77  (inflated by missing transfer-in)
    //   2026-02-01: total €113, histQty=282 → perShare≈0.40 (current run-rate)
    // Raw factor ≈ 0.52 → −48%: but only 1 payment per window → gate → flat.
    // Base = trailing-12mo mean: 2026-02-01 is the only qualifying payment → 113/282 ≈ 0.4006
    const past = [
      hist("mwof", "2025-02-01", "77"), // prior window — perShare=0.77 (inflated)
      hist("mwof", "2026-02-01", "113"), // trailing window — perShare≈0.40 (run-rate)
    ];
    const heldQty = new Map([["mwof", "282"]]);
    // qtyAt: 100 shares before 2026, 282 after (mirrors the gap from the missing transfer-in)
    const qtyAt = (_id: string, at: Date) => (at < d("2026-01-01") ? "100" : "282");
    const result = projectNextYearDividends(past, heldQty, qtyAt, NOW, { applyGrowth: true });
    expect(result).toHaveLength(1); // annual → 1 payment in 2027
    expect(result[0].source).toBe("flat"); // gate blocks the noisy ratio
    expect(result[0].growthApplied).toBeUndefined(); // no badge
    // base = trailing-12mo run-rate: 113/282 ≈ 0.4006 per share × 282 ≈ 113
    expect(Number(result[0].amount)).toBeCloseTo(113, 0);
  });

  it("excludes qty≤0 payments from the per-share base and growth computation", () => {
    // When qtyAt returns 0 at a payment date (e.g. a missing transfer-in like MWOF's
    // DKB Kapitalmaßnahme), the old code fell back to treating the raw total as a
    // per-share figure — manufacturing a huge outlier. This test verifies the entry
    // is excluded entirely so only valid (qty > 0) payments reach the base and growth.
    const past = [
      hist("etf", "2024-03-01", "60"), // qty=0 at this date — MUST be excluded
      hist("etf", "2025-03-01", "93"), // qty=10 → perShare=9.3
      hist("etf", "2026-03-01", "110"), // qty=11 → perShare≈10.0
    ];
    const heldQty = new Map([["etf", "11"]]);
    const qtyAt = (_id: string, at: Date) => {
      if (at < d("2025-01-01")) return "0"; // missing position
      if (at < d("2026-01-01")) return "10";
      return "11";
    };
    // applyGrowth: false so we only test the base; 1 payment/window anyway.
    const result = projectNextYearDividends(past, heldQty, qtyAt, NOW, { applyGrowth: false });
    expect(result).toHaveLength(1);
    // trailing-12mo: 2026-03-01 → perShare = 110/11 = 10.0
    // The 2024-03-01 qty=0 entry must NOT inflate the base
    expect(Number(result[0].perShare)).toBeCloseTo(10.0, 4);
    expect(Number(result[0].amount)).toBeCloseTo(110, 1);
  });

  it("does not let a same-month correction burst dilute the trailing-12mo per-share base", () => {
    // A monthly REIT payer at 7.40/month (perShare 0.074 on qty=100). One month (Sep) is a
    // US-REIT 1099-DIV reclassification split into 3 small legs that net to the SAME true
    // 7.40 payment (5.00 - 3.00 + 5.40 = 7.40). Without bucketing, the trailing-12mo mean
    // would average all 6 raw rows (≈4.93/month, a ~33% understatement); bucketed, each
    // calendar month counts once and the base stays at the true 7.40/month rate.
    const past = [
      hist("reit", "2025-07-15", "7.40"),
      hist("reit", "2025-08-15", "7.40"),
      hist("reit", "2025-09-03", "5.00"),
      hist("reit", "2025-09-14", "-3.00"),
      hist("reit", "2025-09-27", "5.40"),
      hist("reit", "2025-10-15", "7.40"),
    ];
    const heldQty = new Map([["reit", "100"]]);
    const result = projectNextYearDividends(past, heldQty, () => "100", NOW, {
      applyGrowth: false,
    });
    expect(result.length).toBeGreaterThan(0);
    // Bucketed base: mean of 4 monthly totals (7.40 each) = 7.40 → perShare = 0.074.
    // Unbucketed (buggy) base would be ≈4.933/100 = 0.04933 — must NOT match that.
    for (const r of result) {
      expect(Number(r.perShare)).toBeCloseTo(0.074, 4);
    }
  });

  it("feeds forecastNextYear via projectedDividendsNextYear in aggregateIncome", () => {
    // With the event-based input, forecastNextYear = sum of those amounts + coupons.
    const result = aggregateIncome({
      events: [],
      displayCurrency: "IDR",
      now: NOW,
      projectedDividendsNextYear: [
        { amount: "50000", currency: "IDR" },
        { amount: "30000", currency: "IDR" },
      ],
      forecastCoupons: [{ amount: "10000", currency: "IDR" }],
    });
    // 50000 + 30000 + 10000 = 90000
    expect(result.forecastNextYear).toBe("90000");
  });

  it("forecastNextYear falls back to TTM scalar when projectedDividendsNextYear is absent", () => {
    // Backward compat: existing call sites that don't pass projectedDividendsNextYear
    // still get the TTM-based estimate.
    const result = aggregateIncome({
      events: [
        {
          instrumentId: "bbca",
          type: "dividend",
          price: "300",
          currency: "IDR",
          executedAt: d("2026-03-01"),
        },
      ],
      displayCurrency: "IDR",
      now: NOW,
      // no projectedDividendsNextYear → TTM path
    });
    // TTM = 300 IDR; forecastNextYear = 300.
    expect(result.forecastNextYear).toBe("300");
  });

  it("emits perShare and quantity on every projected entry", () => {
    // Quarterly payer; currentQty = 20; four payments should appear.
    const qtrPast = [
      hist("div", "2025-03-01", "40.00"),
      hist("div", "2025-06-01", "40.00"),
      hist("div", "2025-09-01", "40.00"),
      hist("div", "2025-12-01", "40.00"),
    ];
    const heldQty = new Map([["div", "20"]]);
    const result = projectNextYearDividends(qtrPast, heldQty, () => "20", NOW, {
      applyGrowth: false,
    });
    expect(result.length).toBeGreaterThan(0);
    for (const r of result) {
      expect(r.perShare).toBeDefined();
      expect(r.quantity).toBeDefined();
      // perShare × quantity ≈ amount (within floating-point rounding)
      const reconstructed = Number(r.perShare) * Number(r.quantity);
      expect(reconstructed).toBeCloseTo(Number(r.amount), 6);
    }
  });

  it("reflects growth factor in perShare but not in quantity (base = trailing-12mo run-rate)", () => {
    // Semiannual payer (2 per window) with growth.
    // NOW = 2026-06-15; cutoff12mo = 2025-06-15; cutoff24mo = 2024-06-15.
    //
    // prior  (2024-06-15, 2025-06-15]: 2024-09-01, 2025-03-01 → perShare=2.0 each
    // trailing (2025-06-15, 2026-06-15]: 2025-09-01, 2026-03-01 → perShare=2.2 each
    // growthFactor = 2.2/2.0 = 1.1; base = trailing-12mo mean = 2.2
    // perShareFinal = 2.2 × 1.1 = 2.42 (NOT the old 2.1 × 1.1 = 2.31 midpoint bug)
    const past = [
      hist("grw", "2024-09-01", "20.00"), // 20/10 = 2.0 perShare — prior window
      hist("grw", "2025-03-01", "20.00"), // 20/10 = 2.0 perShare — prior window
      hist("grw", "2025-09-01", "22.00"), // 22/10 = 2.2 perShare — trailing window
      hist("grw", "2026-03-01", "22.00"), // 22/10 = 2.2 perShare — trailing window
    ];
    const heldQty = new Map([["grw", "10"]]);
    const result = projectNextYearDividends(past, heldQty, () => "10", NOW, {
      applyGrowth: true,
    });
    expect(result).toHaveLength(2); // semiannual → 2 payments in 2027
    // base = trailing-12mo mean(2.2) × growthFactor(1.1) = 2.42; qty = 10 (no accumulation)
    expect(Number(result[0].perShare)).toBeCloseTo(2.42, 2);
    expect(Number(result[0].quantity)).toBeCloseTo(10, 4);
    const reconstructed = Number(result[0].perShare) * Number(result[0].quantity);
    expect(reconstructed).toBeCloseTo(Number(result[0].amount), 6);
  });
});

// ---------------------------------------------------------------------------
// projectDividends — perShare/quantity fields
// ---------------------------------------------------------------------------

describe("projectDividends — perShare and quantity fields", () => {
  const NOW = d("2026-06-15");

  const hist = (id: string, date: string, price: string): IncomeEntry => ({
    instrumentId: id,
    symbol: id.toUpperCase(),
    type: "dividend",
    price,
    currency: "USD",
    executedAt: d(date),
  });

  it("emits perShare and quantity on rest-of-year projected entries", () => {
    const past = [hist("aapl", "2025-09-01", "10.00")]; // in last-year same-window
    const heldQty = new Map([["aapl", "5"]]);
    const result = projectDividends(past, heldQty, () => "5", NOW);
    expect(result).toHaveLength(1);
    expect(result[0].perShare).toBeDefined();
    expect(result[0].quantity).toBeDefined();
    // currentQty = 5; amount = 10 × (5/5) = 10; perShare = 10/5 = 2; quantity = 5
    expect(Number(result[0].perShare)).toBeCloseTo(2.0, 6);
    expect(Number(result[0].quantity)).toBeCloseTo(5, 6);
    const reconstructed = Number(result[0].perShare) * Number(result[0].quantity);
    expect(reconstructed).toBeCloseTo(Number(result[0].amount), 6);
  });

  it("scales perShare correctly when qty increases", () => {
    // histQty = 5, currentQty = 10: amount doubles but perShare stays same
    const past = [hist("msft", "2025-09-01", "4.00")];
    const heldQty = new Map([["msft", "10"]]);
    const result = projectDividends(past, heldQty, () => "5", NOW);
    expect(result).toHaveLength(1);
    // amount = 4 × (10/5) = 8; perShare = 8/10 = 0.8; qty = 10
    expect(Number(result[0].amount)).toBeCloseTo(8.0, 6);
    expect(Number(result[0].perShare)).toBeCloseTo(0.8, 6);
    expect(Number(result[0].quantity)).toBeCloseTo(10, 6);
  });
});

describe("aggregateIncome — non-instrument income (#1167)", () => {
  // A 100 IDR dividend, 50 IDR of account interest, a EUR 10 broker bonus (= 170,000 IDR at the
  // fixed rate) and a standalone tax debit of 20 IDR (it reduces income and is not a payment).
  const dividend: IncomeEntry = {
    instrumentId: "bbca",
    symbol: "BBCA",
    name: "BCA",
    assetClass: "equity",
    type: "dividend",
    price: "100",
    currency: "IDR",
    executedAt: d("2026-03-01"),
  };
  const other = [
    { type: "interest", amount: "50", currency: "IDR", executedAt: d("2026-04-01") },
    { type: "bonus_cash", amount: "10", currency: "EUR", executedAt: d("2026-05-01") },
    { type: "tax", amount: "-20", currency: "IDR", executedAt: d("2026-06-01") },
  ];
  const stats = aggregateIncome({
    events: [dividend],
    otherEvents: other,
    displayCurrency: "IDR",
    fx,
    now: NOW,
  });

  it("adds back the year's withholding and tax debits as taxWithheld, converted like the net", () => {
    const withTax = aggregateIncome({
      events: [{ ...dividend, tax: "15" }],
      otherEvents: [
        { ...other[0]!, tax: "5" },
        { ...other[1]!, tax: "1" },
        // The tax debit's amount is tax: 20 IDR.
        { ...other[2]!, tax: "20" },
      ],
      displayCurrency: "IDR",
      fx,
      now: NOW,
    });
    // 15 + 5 + 1 EUR × 17,000 + 20 = 17,040; the net is unchanged.
    expect(withTax.byYear).toEqual([
      // The 50 IDR account interest is the year's cash interest (net, inside `total`).
      { year: "2026", total: "170130", paymentCount: 3, taxWithheld: "17040", cashInterest: "50" },
    ]);
  });

  it("counts it in every total, so the page agrees with the summary's income", () => {
    expect(stats.lifetimeTotal).toBe("170130"); // 100 + 50 + 170000 - 20
    expect(stats.thisYear).toBe("170130");
    expect(stats.ttm).toBe("170130");
    expect(stats.byYear).toEqual([
      { year: "2026", total: "170130", paymentCount: 3, taxWithheld: "0", cashInterest: "50" },
    ]);
    // Interest paid by an instrument (a bond's interest row) is income but not cash interest.
    const bondInterest = aggregateIncome({
      events: [],
      otherEvents: [{ ...other[0]!, instrumentId: "bond" }],
      displayCurrency: "IDR",
      fx,
      now: NOW,
    });
    expect(bondInterest.byYear[0]).toMatchObject({ total: "50", cashInterest: "0" });
    expect(stats.monthly).toEqual([
      { month: "2026-03", total: "100" },
      { month: "2026-04", total: "50" },
      { month: "2026-05", total: "170000" },
      { month: "2026-06", total: "-20" },
    ]);
  });

  it("does not count a tax debit as a payment", () => {
    expect(stats.paymentCount).toBe(3); // dividend, interest, bonus
    // The average is of the three payments (100 + 50 + 170000) / 3, not of the total net of the
    // tax debit: the debit is neither a payment nor part of the mean (170150 / 3 at 20 digits).
    expect(stats.averagePerPayment).toBe("56716.666666666666667");
  });

  it("keeps the per-instrument bars about securities: shares of what they paid, summing to 100%", () => {
    expect(stats.byInstrument).toHaveLength(1);
    expect(stats.byInstrument[0]).toMatchObject({
      symbol: "BBCA",
      total: "100",
      pct: 1,
      paymentCount: 1,
    });
  });

  it("books the rest under the cash class, so the classes add up to the lifetime total", () => {
    const by = Object.fromEntries(stats.byAssetClass.map((c) => [c.assetClass, c.total]));
    expect(by).toEqual({ equity: "100", cash: "170030" }); // 50 + 170000 - 20
    const byTtm = Object.fromEntries(stats.byAssetClassTtm.map((c) => [c.assetClass, c.total]));
    expect(byTtm).toEqual({ equity: "100", cash: "170030" });
  });

  it("adds it to the per-currency totals in native and normalized terms", () => {
    const idr = stats.byCurrency.find((c) => c.currency === "IDR");
    const eur = stats.byCurrency.find((c) => c.currency === "EUR");
    expect(idr).toMatchObject({ totalNative: "130", totalNormalized: "130" }); // 100 + 50 - 20
    expect(eur).toMatchObject({ totalNative: "10", totalNormalized: "170000" });
    expect(stats.byCurrencyTtm).toEqual(stats.byCurrency);
  });

  it("is unchanged when there are none; only the cash interest feeds the forecast", () => {
    const without = aggregateIncome({ events: [dividend], displayCurrency: "IDR", fx, now: NOW });
    expect(without.lifetimeTotal).toBe("100");
    // The dividend run-rate is untouched; the 50 of cash interest is carried forward, the bonus
    // and the tax debit are not.
    expect(stats.forecastNextYearCashInterest).toBe("50");
    expect(Number(stats.forecastNextYear)).toBe(Number(without.forecastNextYear) + 50);
  });

  it("does not divide by a non-positive total when tax debits outweigh income", () => {
    const negative = aggregateIncome({
      events: [],
      otherEvents: [{ type: "tax", amount: "-5", currency: "IDR", executedAt: d("2026-02-01") }],
      displayCurrency: "IDR",
      now: NOW,
    });
    expect(negative.lifetimeTotal).toBe("-5");
    expect(negative.byAssetClass).toEqual([{ assetClass: "cash", total: "-5", pct: 0 }]);
    expect(negative.byAssetClassTtm).toEqual([{ assetClass: "cash", total: "-5", pct: 0 }]);
    expect(negative.paymentCount).toBe(0);
    expect(negative.averagePerPayment).toBe("0");
  });
});
