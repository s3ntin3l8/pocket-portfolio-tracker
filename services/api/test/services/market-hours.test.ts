import { describe, it, expect } from "vitest";
import { isIdxOpen, isGoldOpen, isMarketOpen } from "../../src/services/market-hours.js";

// 2026-02-09 is a Monday; 2026-02-14 a Saturday; 2026-02-15 a Sunday.
const monday = (h: number, m = 0) => new Date(Date.UTC(2026, 1, 9, h, m, 0));

describe("isIdxOpen", () => {
  it("is open inside the 02:00–09:00 UTC weekday window", () => {
    expect(isIdxOpen(monday(3))).toBe(true);
    expect(isIdxOpen(monday(2))).toBe(true);
  });

  it("is closed before/after the window", () => {
    expect(isIdxOpen(monday(1, 59))).toBe(false);
    expect(isIdxOpen(monday(9))).toBe(false);
  });

  it("is closed on weekends", () => {
    expect(isIdxOpen(new Date(Date.UTC(2026, 1, 14, 3)))).toBe(false); // Sat
    expect(isIdxOpen(new Date(Date.UTC(2026, 1, 15, 3)))).toBe(false); // Sun
  });
});

describe("isGoldOpen", () => {
  it("is open on weekdays", () => {
    expect(isGoldOpen(monday(3))).toBe(true);
    expect(isGoldOpen(monday(23))).toBe(true);
  });

  it("is closed all of Saturday", () => {
    expect(isGoldOpen(new Date(Date.UTC(2026, 1, 14, 12)))).toBe(false);
  });

  it("opens Sunday at 22:00 UTC", () => {
    expect(isGoldOpen(new Date(Date.UTC(2026, 1, 15, 21)))).toBe(false);
    expect(isGoldOpen(new Date(Date.UTC(2026, 1, 15, 22)))).toBe(true);
  });

  it("closes Friday at 22:00 UTC", () => {
    expect(isGoldOpen(new Date(Date.UTC(2026, 1, 13, 21)))).toBe(true);
    expect(isGoldOpen(new Date(Date.UTC(2026, 1, 13, 22)))).toBe(false);
  });
});

describe("isMarketOpen", () => {
  const saturday = new Date(Date.UTC(2026, 1, 14, 14));

  it("routes IDX and XAU to their own sessions", () => {
    expect(isMarketOpen("IDX", monday(3))).toBe(true);
    expect(isMarketOpen("IDX", monday(9))).toBe(false);
    expect(isMarketOpen("XAU", monday(3))).toBe(true);
    expect(isMarketOpen("XAU", saturday)).toBe(false);
  });

  // [markets, first open minute, first closed minute], both as [hour, minute] UTC.
  it.each([
    [
      ["US", "TSX"],
      [13, 30],
      [21, 30],
    ],
    [
      ["XETRA", "AMS", "PAR", "MIL", "MCE", "SWX"],
      [7, 0],
      [17, 0],
    ],
    [["STU"], [6, 0], [21, 30]],
    [["SGX"], [1, 0], [9, 30]],
  ])("applies the weekday window of %s", (markets, [openH, openM], [closeH, closeM]) => {
    for (const market of markets) {
      expect(isMarketOpen(market, monday(openH, openM)), market).toBe(true);
      expect(isMarketOpen(market, monday(closeH, closeM - 1)), market).toBe(true);
      expect(isMarketOpen(market, monday(openH, openM - 1)), market).toBe(false);
      expect(isMarketOpen(market, monday(closeH, closeM)), market).toBe(false);
      expect(isMarketOpen(market, saturday), market).toBe(false);
    }
  });

  it("keeps CRYPTO open on weekends", () => {
    expect(isMarketOpen("CRYPTO", new Date(Date.UTC(2026, 1, 15, 3)))).toBe(true);
  });

  it.each(["ANTAM", "GALERI24", "UBS", "NASDAQ"])(
    "opens %s all day on weekdays and closes it on weekends",
    (market) => {
      expect(isMarketOpen(market, new Date(Date.UTC(2026, 1, 11, 23)))).toBe(true); // Wed night
      expect(isMarketOpen(market, saturday)).toBe(false);
      expect(isMarketOpen(market, new Date(Date.UTC(2026, 1, 15, 12)))).toBe(false); // Sun
    },
  );
});
