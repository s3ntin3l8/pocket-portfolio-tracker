import { describe, it, expect } from "vitest";
import {
  daysBetweenKeys,
  hasObservedPriceSeries,
  periodPriceChange,
  yearToDateChange,
  type CorporateAction,
} from "../src/index.js";

const split = (ratio: string, exDate: string, type: CorporateAction["type"] = "split") => ({
  instrumentId: "x",
  type,
  ratio,
  exDate: new Date(`${exDate}T00:00:00.000Z`),
});

const base = {
  instrumentId: "x",
  corporateActions: [] as CorporateAction[],
  asOf: "2026-06-30",
};

describe("hasObservedPriceSeries", () => {
  it.each(["equity", "etf", "gold", "crypto", "derivative"])("allows %s closes", (assetClass) => {
    expect(hasObservedPriceSeries({ assetClass, manualPrice: null })).toBe(true);
  });

  it.each([null, "0", "-1"])("excludes bonds with manual price %s", (manualPrice) => {
    expect(hasObservedPriceSeries({ assetClass: "bond", manualPrice })).toBe(false);
  });

  it("allows bonds with a positive manual price", () => {
    expect(hasObservedPriceSeries({ assetClass: "bond", manualPrice: "102" })).toBe(true);
  });

  it.each([null, "102"])("excludes mutual funds with manual price %s", (manualPrice) => {
    expect(hasObservedPriceSeries({ assetClass: "mutual_fund", manualPrice })).toBe(false);
  });
});

describe("periodPriceChange", () => {
  it("is end over start minus one, as a fraction", () => {
    // 100 / 80 − 1 = 0.25
    expect(
      periodPriceChange({
        ...base,
        start: { close: "80", date: "2025-12-30" },
        end: { close: "100", date: "2026-06-30" },
      }),
    ).toEqual({ ok: true, pct: 0.25 });
  });

  it("divides each price by the split factor at its own date", () => {
    // 4:1 split ex 2026-03-02: start 200 / 4 = 50, end 75 / 1 → 75 / 50 − 1 = 0.5
    expect(
      periodPriceChange({
        ...base,
        corporateActions: [split("4", "2026-03-02")],
        start: { close: "200", date: "2025-12-31" },
        end: { close: "75", date: "2026-06-29" },
      }),
    ).toEqual({ ok: true, pct: 0.5 });
  });

  it("takes the end factor at the end price's own date, so a close before a split stays pre-split", () => {
    // 2:1 split ex 2026-06-27; last close 50 on 2026-06-25 (pre-split terms). Start factor at
    // 2025-12-30 = 2, end factor at 2026-06-25 = 2: (50 / 2) / (100 / 2) − 1 = −0.5.
    const input = {
      ...base,
      corporateActions: [split("2", "2026-06-27")],
      start: { close: "100", date: "2025-12-30" },
      end: { close: "50", date: "2026-06-25" },
    };
    expect(periodPriceChange(input)).toEqual({ ok: true, pct: -0.5 });
  });

  it("adjusts for a bonus issue by 1 + ratio, and ignores other action types", () => {
    // 1:1 bonus (ratio 1 → factor 2): start 100 / 2 = 50, end 75 → 75 / 50 − 1 = 0.5. The
    // rights issue does not adjust the price.
    const r = periodPriceChange({
      ...base,
      corporateActions: [split("1", "2026-02-01", "bonus"), split("9", "2026-02-01", "rights")],
      start: { close: "100", date: "2025-12-30" },
      end: { close: "75", date: "2026-06-30" },
    });
    expect(r).toEqual({ ok: true, pct: 0.5 });
  });

  it("ignores another instrument's split", () => {
    const r = periodPriceChange({
      ...base,
      corporateActions: [{ ...split("4", "2026-03-02"), instrumentId: "y" }],
      start: { close: "80", date: "2025-12-30" },
      end: { close: "100", date: "2026-06-30" },
    });
    expect(r).toEqual({ ok: true, pct: 0.25 });
  });

  it("is missing without a start, without an end, or with a start that is not positive", () => {
    const end = { close: "100", date: "2026-06-30" };
    expect(periodPriceChange({ ...base, start: null, end })).toEqual({
      ok: false,
      reason: "missing",
    });
    expect(
      periodPriceChange({ ...base, start: { close: "80", date: "2025-12-30" }, end: null }),
    ).toEqual({ ok: false, reason: "missing" });
    expect(periodPriceChange({ ...base, start: { close: "0", date: "2025-12-30" }, end })).toEqual({
      ok: false,
      reason: "missing",
    });
  });

  it("is stale when the end price is older than the carry-forward window", () => {
    const start = { close: "80", date: "2025-12-30" };
    // 10 days back is still inside the window, 11 is not.
    expect(
      periodPriceChange({ ...base, start, end: { close: "100", date: "2026-06-20" } }).ok,
    ).toBe(true);
    expect(
      periodPriceChange({ ...base, start, end: { close: "100", date: "2026-06-19" } }),
    ).toEqual({ ok: false, reason: "stale" });
  });

  it("is invalid when a split factor is zero", () => {
    expect(
      periodPriceChange({
        ...base,
        corporateActions: [split("0", "2026-03-02")],
        start: { close: "80", date: "2025-12-30" },
        end: { close: "100", date: "2026-06-30" },
      }),
    ).toEqual({ ok: false, reason: "invalid" });
  });

  it("rejects moves beyond the period sanity gate, keeping the rejected value", () => {
    const end = { close: "100", date: "2026-06-30" };
    // 100 / 25 − 1 = 3 > 2 (PERIOD_GAIN_MAX_PCT 200%)
    expect(periodPriceChange({ ...base, start: { close: "25", date: "2025-12-30" }, end })).toEqual(
      { ok: false, reason: "implausible", pct: 3 },
    );
    // 100 / 2000 − 1 = −0.95 < −0.9 (PERIOD_LOSS_MAX_PCT 90%)
    const loss = periodPriceChange({ ...base, start: { close: "2000", date: "2025-12-30" }, end });
    expect(loss).toMatchObject({ ok: false, reason: "implausible" });
    // 100 / 50 − 1 = 1: a doubling is inside the gate
    expect(periodPriceChange({ ...base, start: { close: "50", date: "2025-12-30" }, end })).toEqual(
      { ok: true, pct: 1 },
    );
  });
});

describe("yearToDateChange", () => {
  const end = { close: "100", date: "2026-06-30" };

  it("is the period change from the last close before 1 January", () => {
    expect(yearToDateChange({ ...base, start: { close: "80", date: "2025-12-31" }, end })).toBe(
      0.25,
    );
  });

  it("is null, not 0, for an instrument first priced during the year", () => {
    expect(yearToDateChange({ ...base, start: { close: "100", date: "2026-01-01" }, end })).toBe(
      null,
    );
    expect(yearToDateChange({ ...base, start: { close: "100", date: "2026-03-15" }, end })).toBe(
      null,
    );
    expect(yearToDateChange({ ...base, start: null, end })).toBe(null);
  });

  it("is null, not 0, when the end price is stale or the move is implausible", () => {
    const start = { close: "100", date: "2025-12-30" };
    expect(yearToDateChange({ ...base, start, end: { close: "100", date: "2026-05-01" } })).toBe(
      null,
    );
    expect(yearToDateChange({ ...base, start, end: { close: "400", date: "2026-06-30" } })).toBe(
      null,
    );
  });

  it("is a real 0 for an unchanged price", () => {
    expect(yearToDateChange({ ...base, start: { close: "100", date: "2025-12-30" }, end })).toBe(0);
  });
});

describe("daysBetweenKeys", () => {
  it("is the signed whole-day distance between two date keys", () => {
    expect(daysBetweenKeys("2026-06-20", "2026-06-30")).toBe(10);
    expect(daysBetweenKeys("2026-06-30", "2026-06-20")).toBe(-10);
    expect(daysBetweenKeys("2025-12-31", "2026-01-01")).toBe(1);
    expect(daysBetweenKeys("2026-03-28", "2026-03-30")).toBe(2);
  });
});
