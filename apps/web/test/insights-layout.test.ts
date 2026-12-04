import { describe, it, expect } from "vitest";
import { insightsPlacement, shareColumns, type InsightsBoxKey } from "../src/lib/insights-layout";

const ALL: InsightsBoxKey[] = [
  "hero",
  "yearly",
  "bestWorst",
  "risk",
  "streaks",
  "benchmark",
  "rebalancing",
  "concentration",
  "composition",
];
const span = (cls: string | undefined) =>
  Number(/@min-\[72rem\]:col-span-(\d+)/.exec(cls ?? "")?.[1]);

describe("shareColumns", () => {
  it("keeps exact weights that already sum to 14", () => {
    expect(shareColumns([5, 5, 4])).toEqual([5, 5, 4]);
    expect(shareColumns([4, 10])).toEqual([4, 10]);
  });

  it("spreads 14 columns over any subset, every entry at least 1", () => {
    for (const w of [[5, 4], [4, 5], [5], [4, 5, 5], [1, 1, 1, 1]]) {
      const s = shareColumns(w);
      expect(s.reduce((a, b) => a + b, 0)).toBe(14);
      expect(Math.min(...s)).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("insightsPlacement", () => {
  it("places the sketch's four desktop rows when every box is shown", () => {
    const p = insightsPlacement(new Set(ALL));
    expect([span(p.hero), span(p.yearly)]).toEqual([4, 10]);
    expect([span(p.bestWorst), span(p.risk), span(p.streaks)]).toEqual([5, 5, 4]);
    expect([span(p.benchmark), span(p.rebalancing), span(p.concentration)]).toEqual([4, 5, 5]);
    expect(span(p.composition)).toBe(14);
  });

  it("gives a missing box's columns to the rest of its row", () => {
    // No insights payload: only the hero, rebalancing and the allocation boxes are left.
    const p = insightsPlacement(
      new Set<InsightsBoxKey>(["hero", "rebalancing", "concentration", "composition"]),
    );
    expect(span(p.hero)).toBe(14);
    expect(span(p.rebalancing) + span(p.concentration)).toBe(14);
    expect(p.yearly).toBeUndefined();
  });

  it("spans the wide boxes across both tablet columns", () => {
    const p = insightsPlacement(new Set(ALL));
    for (const k of ["yearly", "bestWorst", "composition"] as const) {
      expect(p[k]).toContain("tab:col-span-2");
    }
    for (const k of [
      "hero",
      "risk",
      "streaks",
      "benchmark",
      "rebalancing",
      "concentration",
    ] as const) {
      expect(p[k]).toContain("tab:col-span-1");
    }
  });
});
