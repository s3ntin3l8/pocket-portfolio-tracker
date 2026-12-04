import { describe, it, expect } from "vitest";
import { taxDePlacement, taxIdPlacement } from "../src/lib/tax-bento-layout";

/** The desktop column span a class string gives (`@min-[72rem]:col-span-N`). */
const desk = (cls: string) => Number(/@min-\[72rem\]:col-span-(\d+)/.exec(cls)?.[1] ?? NaN);

describe("taxDePlacement", () => {
  it("lays out the sketch's rows when every box is there: 4·5·5 twice", () => {
    const p = taxDePlacement({ distribution: true, forecast: true, carryForward: true });
    expect([p.hero, p.coverage, p.distribution].map(desk)).toEqual([4, 5, 5]);
    expect([p.vorab, p.forecast, p.carryForward].map(desk)).toEqual([4, 5, 5]);
    expect(desk(p.harvest)).toBe(14);
    expect([p.disposals, p.income].map(desk)).toEqual([8, 6]);
    expect(desk(p.byYear)).toBe(14);
  });

  it("closes a row when a box is left out", () => {
    const p = taxDePlacement({ distribution: false, forecast: false, carryForward: true });
    expect([p.hero, p.coverage].map(desk)).toEqual([6, 8]);
    expect([p.vorab, p.carryForward].map(desk)).toEqual([6, 8]);
    expect(p.distribution).toBe("");
    expect(p.forecast).toBe("");
    const only = taxDePlacement({ distribution: true, forecast: false, carryForward: false });
    expect(desk(only.vorab)).toBe(14);
  });

  it("pairs the small boxes on a tablet, the odd one out spanning both columns", () => {
    const five = taxDePlacement({ distribution: true, forecast: true, carryForward: false });
    const tabSpans = [five.hero, five.coverage, five.distribution, five.vorab, five.forecast].map(
      (c) => c.includes("tab:col-span-2"),
    );
    expect(tabSpans).toEqual([false, false, false, false, true]);
    const six = taxDePlacement({ distribution: true, forecast: true, carryForward: true });
    expect(six.carryForward).not.toContain("tab:col-span-2");
    // Tables never sit in half the tablet width.
    for (const c of [six.harvest, six.disposals, six.income, six.byYear]) {
      expect(c).toContain("tab:col-span-2");
    }
  });
});

describe("taxIdPlacement", () => {
  it("puts the estimate beside the sales, and foreign income beside by year", () => {
    const p = taxIdPlacement({ foreign: true, byYear: true });
    expect([p.hero, p.sales].map(desk)).toEqual([5, 9]);
    expect(desk(p.income)).toBe(14);
    expect([p.foreign, p.byYear].map(desk)).toEqual([7, 7]);
  });

  it("gives the remaining table the whole row when the other is left out", () => {
    const p = taxIdPlacement({ foreign: false, byYear: true });
    expect(desk(p.byYear)).toBe(14);
  });
});
