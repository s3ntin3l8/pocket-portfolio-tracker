import { describe, expect, it } from "vitest";
import { labelTier } from "../src/lib/holdings-map/label-tier";

describe("labelTier", () => {
  it.each([
    // [width, height, ticker length, tier]
    [52, 25, 4, "none"],
    [53, 24, 4, "none"],
    [53, 25, 4, "ticker"],
    [85, 200, 4, "ticker"],
    [86, 65, 4, "ticker"],
    [86, 66, 4, "three-line"],
    [175, 400, 4, "three-line"],
    [176, 127, 4, "three-line"],
    [176, 128, 4, "full"],
    [600, 400, 4, "full"],
    [122, 46, 4, "ticker"],
    [123, 45, 4, "ticker"],
    [123, 46, 4, "two-line"],
    [400, 65, 4, "two-line"],
    [207, 30, 4, "ticker"],
    [208, 26, 4, "ticker"],
    [208, 27, 4, "one-line"],
    [400, 30, 4, "one-line"],
    [400, 45, 4, "one-line"],
    [208, 46, 4, "two-line"],
    [600, 46, 4, "two-line"],
  ] as const)("%s × %s, ticker of %s → %s", (w, h, len, tier) => {
    expect(labelTier(w, h, len)).toBe(tier);
  });

  it("needs 96px of width for a ticker longer than four characters", () => {
    expect(labelTier(95, 300, 5)).toBe("none");
    expect(labelTier(96, 300, 5)).toBe("three-line");
    expect(labelTier(96, 25, 8)).toBe("ticker");
    expect(labelTier(95, 25, 4)).toBe("ticker");
    expect(labelTier(208, 30, 6)).toBe("one-line");
  });
});
