import { describe, it, expect } from "vitest";
import { monthTicks, pointDate } from "../src/components/charts/price-chart";

const days = (from: string, n: number) => {
  const start = new Date(`${from}T00:00:00Z`).getTime();
  return Array.from({ length: n }, (_, i) => ({
    date: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
  }));
};

describe("monthTicks", () => {
  it("puts one tick on the first point of each month, never a month twice", () => {
    const ticks = monthTicks(days("2026-03-15", 120))!;
    expect(ticks).toEqual(["2026-03-15", "2026-04-01", "2026-05-01", "2026-06-01", "2026-07-01"]);
  });

  it("thins a long series to at most eight evenly spaced months", () => {
    const ticks = monthTicks(days("2022-01-01", 365 * 5))!;
    expect(ticks.length).toBeLessThanOrEqual(8);
    expect(new Set(ticks.map((t) => t.slice(0, 7))).size).toBe(ticks.length);
  });

  it("leaves short or non-daily series to the chart's own ticks", () => {
    expect(monthTicks(days("2026-11-03", 30))).toBeUndefined();
    expect(monthTicks([{ date: "14:30" }, { date: "15:00" }])).toBeUndefined();
  });
});

describe("pointDate", () => {
  it("reads a bare calendar day as that local day, whatever the timezone", () => {
    const d = pointDate("2026-03-01");
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 2, 1, 0]);
  });

  it("keeps the time of a full timestamp", () => {
    expect(pointDate("2026-03-01T14:30:00Z").toISOString()).toBe("2026-03-01T14:30:00.000Z");
  });
});
