import { describe, it, expect } from "vitest";
import { epochToIso } from "../src/quote-time.js";

describe("epochToIso", () => {
  it("converts seconds and milliseconds epochs to the same ISO instant", () => {
    const iso = new Date("2026-03-01T10:00:00.000Z").toISOString();
    const ms = Date.parse(iso);
    expect(epochToIso(ms, 1)).toBe(iso);
    expect(epochToIso(ms / 1000, 1000)).toBe(iso);
  });

  it("keeps a future instant instead of clamping it to now", () => {
    const future = Math.floor(Date.now() / 1000) + 3600;
    expect(epochToIso(future, 1000)).toBe(new Date(future * 1000).toISOString());
  });

  it("returns null for zero, negative, non-numeric and out-of-range values", () => {
    expect(epochToIso(0, 1000)).toBeNull();
    expect(epochToIso(-1, 1000)).toBeNull();
    expect(epochToIso(null, 1000)).toBeNull();
    expect(epochToIso(undefined, 1000)).toBeNull();
    expect(epochToIso("1700000000", 1000)).toBeNull();
    expect(epochToIso(1e20, 1)).toBeNull();
  });
});
