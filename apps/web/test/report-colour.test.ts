import { describe, expect, it } from "vitest";
import {
  INCOME_BAR_CLASS,
  INCOME_OUTLINE_BAR_CLASS,
  NEUTRAL_STEPS,
  gainLossBarClass,
  gainLossTextClass,
  neutralStep,
  neutralStepStyle,
} from "../src/lib/reports/report-colour";

describe("neutral steps", () => {
  it("are the five ink steps 100/62/40/24/12%", () => {
    expect([...NEUTRAL_STEPS]).toEqual([1, 0.62, 0.4, 0.24, 0.12]);
    expect([0, 1, 2, 3, 4].map(neutralStep)).toEqual([1, 0.62, 0.4, 0.24, 0.12]);
  });

  it("stay on the faintest step past the fifth kind and clamp bad input to the first", () => {
    expect(neutralStep(5)).toBe(0.12);
    expect(neutralStep(99)).toBe(0.12);
    expect(neutralStep(-1)).toBe(1);
    expect(neutralStep(Number.NaN)).toBe(1);
    expect(neutralStep(1.7)).toBe(0.62);
  });

  it("fill with the ink, never a hue", () => {
    expect(neutralStepStyle(0)).toEqual({ backgroundColor: "var(--foreground)" });
    expect(neutralStepStyle(1)).toEqual({
      backgroundColor: "color-mix(in srgb, var(--foreground) 62%, transparent)",
    });
    expect(neutralStepStyle(4).backgroundColor).toBe(
      "color-mix(in srgb, var(--foreground) 12%, transparent)",
    );
  });
});

describe("money colours", () => {
  it("colour gains green and losses red, zero and unknown stay neutral", () => {
    expect(gainLossTextClass(5)).toBe("text-success");
    expect(gainLossTextClass(-5)).toBe("text-destructive");
    expect(gainLossTextClass(0)).toBe("");
    expect(gainLossTextClass(null)).toBe("");
    expect(gainLossBarClass(5)).toBe("bg-success");
    expect(gainLossBarClass(-5)).toBe("bg-destructive");
    expect(gainLossBarClass(0)).toBe("bg-muted-foreground");
  });

  it("draws received income green", () => {
    expect(INCOME_BAR_CLASS).toBe("bg-success");
  });

  it("draws income beside realized gains as the same green, pale with a green outline", () => {
    expect(INCOME_OUTLINE_BAR_CLASS).toContain("bg-success/");
    expect(INCOME_OUTLINE_BAR_CLASS).toContain("var(--success)");
    expect(INCOME_OUTLINE_BAR_CLASS).not.toBe(INCOME_BAR_CLASS);
  });
});
