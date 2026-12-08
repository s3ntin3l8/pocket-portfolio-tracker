import { describe, expect, it } from "vitest";
import { forecastValue } from "@portfolio/core";
import {
  MIN_HISTORY_SHARE,
  Y_HEADROOM,
  clampNumber,
  historyShare,
  niceTicks,
  parseProjectionView,
  projectScenarios,
  projectionHref,
  projectionTickStep,
  projectionYMax,
  scenarioRates,
  separateLabels,
  yearsToTarget,
} from "@/lib/reports/savings";

const params = (q: string) => new URLSearchParams(q);

describe("parseProjectionView", () => {
  it("is off by default", () => {
    expect(parseProjectionView(params(""))).toEqual({ on: false, years: null });
  });
  it("reads the switch and the horizon", () => {
    expect(parseProjectionView(params("projection=1&years=25"))).toEqual({ on: true, years: 25 });
  });
  it("ignores an invalid or out-of-range horizon", () => {
    expect(parseProjectionView(params("projection=1&years=abc")).years).toBeNull();
    expect(parseProjectionView(params("projection=1&years=0")).years).toBeNull();
    expect(parseProjectionView(params("projection=1&years=51")).years).toBeNull();
    expect(parseProjectionView(params("projection=1&years=2.5")).years).toBeNull();
  });
  it("only `1` turns it on", () => {
    expect(parseProjectionView(params("projection=true")).on).toBe(false);
  });
});

describe("projectionHref", () => {
  it("sets both params while on and keeps the others", () => {
    expect(projectionHref("http://x/en/savings?scope=all&plan=a", true, 10)).toBe(
      "/en/savings?scope=all&plan=a&projection=1&years=10",
    );
  });
  it("removes both when off", () => {
    expect(projectionHref("http://x/en/savings?projection=1&years=10&scope=all", false, 10)).toBe(
      "/en/savings?scope=all",
    );
  });
});

describe("scenarios", () => {
  it("spreads three points either side, never below zero", () => {
    expect(scenarioRates(7)).toEqual({ pessimistic: 4, expected: 7, optimistic: 10 });
    expect(scenarioRates(1)).toEqual({ pessimistic: 0, expected: 1, optimistic: 4 });
  });

  it("uses the core forecast for every scenario", () => {
    const p = projectScenarios({
      presentValue: "10000",
      netContributed: "8000",
      monthly: 200,
      ratePct: 6,
      years: 10,
    });
    expect(p.months).toBe(120);
    expect(p.series.expected).toHaveLength(121);
    expect(p.series.expected[0]).toBe(10000);
    const core = (rate: string) =>
      Number(
        forecastValue({
          presentValue: "10000",
          monthlyContribution: "200",
          annualReturnRate: rate,
          horizonMonths: 120,
        }),
      );
    expect(p.end.expected).toBeCloseTo(core("0.06"), 6);
    expect(p.end.pessimistic).toBeCloseTo(core("0.03"), 6);
    expect(p.end.optimistic).toBeCloseTo(core("0.09"), 6);
    // Contributed continues from today's net contributed plus the plan amount.
    expect(p.contributed[0]).toBe(8000);
    expect(p.end.contributed).toBe(8000 + 200 * 120);
    expect(p.end.pessimistic).toBeLessThan(p.end.expected);
    expect(p.end.expected).toBeLessThan(p.end.optimistic);
  });
});

describe("historyShare", () => {
  it("is the whole width with no projection", () => {
    expect(historyShare(2000, 0)).toBe(1);
  });
  it("keeps history's own share when that is larger than 40%", () => {
    // ~6 years of history, 2-year horizon: history is ~75% of the span.
    expect(historyShare(2160, 24)).toBeCloseTo(2160 / (2160 + 24 * (365.25 / 12)), 6);
  });
  it("never lets history fall below 40% (10 and 25 years after ~6 years)", () => {
    expect(historyShare(2160, 120)).toBe(MIN_HISTORY_SHARE);
    expect(historyShare(2160, 300)).toBe(MIN_HISTORY_SHARE);
  });
});

describe("projectionYMax (the scale rule)", () => {
  it("is capped at the expected end, not the optimistic end", () => {
    const p = projectScenarios({
      presentValue: "30000",
      netContributed: "25000",
      monthly: 285,
      ratePct: 7,
      years: 25,
    });
    const top = projectionYMax({
      historyMax: 30000,
      expectedEnd: p.end.expected,
      contributedEnd: p.end.contributed,
    });
    expect(top).toBeCloseTo(p.end.expected * Y_HEADROOM, 6);
    // The optimistic edge runs off the top of the plot (clipped).
    expect(p.end.optimistic).toBeGreaterThan(top);
  });
  it("follows history when history's own maximum is higher", () => {
    expect(projectionYMax({ historyMax: 50000, expectedEnd: 40000, contributedEnd: 30000 })).toBe(
      50000 * Y_HEADROOM,
    );
  });
  it("keeps the contributed line in view when it ends above the expected value", () => {
    expect(projectionYMax({ historyMax: 10, expectedEnd: 100, contributedEnd: 120 })).toBe(
      120 * Y_HEADROOM,
    );
  });
  it("without a projection is history's maximum plus headroom", () => {
    expect(projectionYMax({ historyMax: 1000 })).toBe(1000 * Y_HEADROOM);
    expect(projectionYMax({ historyMax: 0 })).toBe(1);
  });
});

describe("helpers", () => {
  it("picks the projection tick step from the horizon", () => {
    expect([1, 6, 7, 12, 13, 30, 31].map(projectionTickStep)).toEqual([1, 1, 2, 2, 5, 5, 10]);
  });
  it("pushes labels apart, keeping their input order", () => {
    expect(separateLabels([50, 40, 45], 20)).toEqual([80, 40, 60]);
    expect(separateLabels([0, 100], 20)).toEqual([0, 100]);
  });
  it("clamps", () => {
    expect(clampNumber(NaN, 1, 5)).toBe(1);
    expect(clampNumber(9, 1, 5)).toBe(5);
  });
  it("finds the years to a target age", () => {
    const base = { retirementAge: 67, currentYear: 2026 };
    expect(yearsToTarget({ ...base, birthYear: 2020, portfolioType: "child" })).toBe(12);
    expect(yearsToTarget({ ...base, birthYear: 1990, portfolioType: "standard" })).toBe(31);
    expect(yearsToTarget({ ...base, birthYear: 2009, portfolioType: "child" })).toBe(1);
    // Already 18 or retired: no preset.
    expect(yearsToTarget({ ...base, birthYear: 2000, portfolioType: "child" })).toBeNull();
    expect(yearsToTarget({ ...base, birthYear: 1950, portfolioType: "standard" })).toBeNull();
    expect(yearsToTarget({ ...base, birthYear: null, portfolioType: "child" })).toBeNull();
    expect(
      yearsToTarget({ ...base, retirementAge: null, birthYear: 1990, portfolioType: "standard" }),
    ).toBeNull();
  });
});

describe("niceTicks", () => {
  it("uses round steps and never exceeds the capped top", () => {
    expect(niceTicks(1_031_000)).toEqual([0, 500_000, 1_000_000]);
    expect(niceTicks(1_000_000)).toEqual([0, 250_000, 500_000, 750_000, 1_000_000]);
    expect(niceTicks(973_710_000)).toEqual([0, 250e6, 500e6, 750e6]);
    expect(niceTicks(9)).toEqual([0, 2.5, 5, 7.5]);
    expect(niceTicks(0)).toEqual([0]);
  });
});
