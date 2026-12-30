import { describe, it, expect } from "vitest";
import { ytdChangeFor, type YtdInputs } from "../../src/services/ytd-change.js";

// ytdChangeFor is pure; the golden ledger (test/integrity/ledgers/ytd.ts) covers it end to end.
const inputs = (over: Partial<YtdInputs> = {}): YtdInputs => ({
  asOf: "2026-06-30",
  unmeasuredIds: new Set(),
  startPrices: new Map([["x", { close: "80", date: "2025-12-30" }]]),
  lastCloseDates: new Map([["x", "2026-06-29"]]),
  corporateActions: [],
  ...over,
});
const row = { instrumentId: "x", price: "100" };
const split = (exDate: string) => ({
  instrumentId: "x",
  type: "split" as const,
  ratio: "2",
  exDate: new Date(`${exDate}T00:00:00.000Z`),
});

describe("ytdChangeFor", () => {
  it("is a percent decimal string: (100 / 80 − 1) × 100 = 25", () => {
    expect(ytdChangeFor(row, null, inputs())).toBe("25");
  });

  it("is null for a row without a price, at cost or without an FX rate", () => {
    expect(ytdChangeFor({ ...row, price: null }, null, inputs())).toBeNull();
    expect(ytdChangeFor({ ...row, valuedAtCost: true }, null, inputs())).toBeNull();
    expect(ytdChangeFor({ ...row, fxMissing: true }, null, inputs())).toBeNull();
  });

  it("an undated price is null when a split falls after the last stored close, up to today", () => {
    const after = inputs({ corporateActions: [split("2026-06-30")] });
    expect(ytdChangeFor(row, null, after)).toBeNull();
    // A split on the last close's own day or before it: that close is already post-split.
    // Start 80 / 2 = 40: (100 / 40 − 1) × 100 = 150.
    const onDay = inputs({ corporateActions: [split("2026-06-29")] });
    expect(ytdChangeFor(row, null, onDay)).toBe("150");
    // A split after today does not adjust anything yet.
    const future = inputs({ corporateActions: [split("2026-07-01")] });
    expect(ytdChangeFor(row, null, future)).toBe("25");
    // No stored close at all: any split up to today makes it unknown.
    const noClose = inputs({ lastCloseDates: new Map(), corporateActions: [split("2026-02-01")] });
    expect(ytdChangeFor(row, null, noClose)).toBeNull();
  });

  it("an undated price ignores a rights issue or merger after the last stored close", () => {
    // Neither changes the terms a price is quoted in, so the figure stays (100 / 80 − 1) × 100.
    const other = (type: "rights" | "merger") => ({ ...split("2026-06-30"), type });
    expect(ytdChangeFor(row, null, inputs({ corporateActions: [other("rights")] }))).toBe("25");
    expect(ytdChangeFor(row, null, inputs({ corporateActions: [other("merger")] }))).toBe("25");
  });

  it("a dated price is split adjusted at its own date and goes stale like a close", () => {
    // Price 50 dated 2026-06-25, split ex 2026-06-27: start 80 / 2 = 40, end 50 / 2 = 25:
    // (25 / 40 − 1) × 100 = −37.5.
    const s = inputs({ corporateActions: [split("2026-06-27")] });
    expect(ytdChangeFor({ ...row, price: "50" }, "2026-06-25", s)).toBe("-37.5");
    // 2026-06-19 is 11 days before asOf: beyond the 10-day window.
    expect(ytdChangeFor(row, "2026-06-19", inputs())).toBeNull();
  });
});
