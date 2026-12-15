import { describe, expect, it } from "vitest";
import type { UpcomingPayment } from "@portfolio/api-client";
import {
  HEAT_OPACITY,
  calendarWindow,
  comingUp,
  findUpcoming,
  heatBounds,
  heatStep,
  isUpcomingKey,
  paymentState,
  todayKey,
  upcomingKey,
} from "../src/lib/reports/income";

const up = (
  symbol: string,
  date: string,
  partial: Partial<UpcomingPayment> = {},
): UpcomingPayment => ({
  instrumentId: `i-${symbol}`,
  symbol,
  name: symbol,
  displayName: null,
  date,
  amount: "10",
  currency: "EUR",
  kind: "dividend",
  status: "projected",
  market: null,
  assetClass: null,
  portfolioIds: [],
  ...partial,
});

describe("payment keys", () => {
  it("keys an upcoming payment by instrument and date, apart from transaction ids", () => {
    const p = up("MSFT", "2026-12-18");
    expect(upcomingKey(p)).toBe("c-i-MSFT-2026-12-18");
    expect(isUpcomingKey(upcomingKey(p))).toBe(true);
    expect(isUpcomingKey("0b6e2c3a-7f1d-4c55-9a0e-1f2d3c4b5a69")).toBe(false);
  });

  it("finds the upcoming payment a key names, and nothing for a transaction id", () => {
    const list = [up("MSFT", "2026-12-18"), up("VWCE", "2026-12-23")];
    expect(findUpcoming(list, "c-i-VWCE-2026-12-23")?.symbol).toBe("VWCE");
    expect(findUpcoming(list, "c-i-VWCE-2027-01-01")).toBeNull();
    expect(findUpcoming(list, "tx-1")).toBeNull();
  });
});

describe("comingUp", () => {
  it("takes the next payments from today on, earliest first, without paid ones", () => {
    const list = [
      up("LATE", "2027-02-15"),
      up("PAST", "2026-10-01"),
      up("PAID", "2026-11-01", { status: "paid" }),
      up("B", "2026-11-20"),
      up("A", "2026-11-20"),
      up("TODAY", "2026-10-15"),
    ];
    expect(comingUp(list, "2026-10-15", 3).map((p) => p.symbol)).toEqual(["TODAY", "A", "B"]);
    expect(comingUp(list, "2026-10-15")).toHaveLength(4);
  });

  it("reads today as a UTC day", () => {
    expect(todayKey(new Date("2026-10-15T23:30:00Z"))).toBe("2026-10-15");
  });
});

describe("seasonality steps", () => {
  it("is none for nothing received, else one of five fifths of the busiest month", () => {
    expect(heatStep(0, 100)).toBe(0);
    expect(heatStep(-5, 100)).toBe(0);
    expect(heatStep(5, 0)).toBe(0);
    expect(heatStep(1, 100)).toBe(1);
    expect(heatStep(20, 100)).toBe(1);
    expect(heatStep(21, 100)).toBe(2);
    expect(heatStep(60, 100)).toBe(3);
    expect(heatStep(100, 100)).toBe(5);
  });

  it("names each step's upper bound and draws the round-6 opacities", () => {
    expect(heatBounds(100)).toEqual([20, 40, 60, 80, 100]);
    expect(HEAT_OPACITY).toEqual([0, 0.2, 0.38, 0.58, 0.78, 1]);
  });
});

describe("paymentState", () => {
  it("names a payment announced, scheduled or projected", () => {
    expect(paymentState("announced")).toBe("announced");
    expect(paymentState("paid")).toBe("announced");
    expect(paymentState("scheduled")).toBe("scheduled");
    expect(paymentState("projected")).toBe("projected");
    expect(paymentState("grown")).toBe("projected");
  });
});

describe("calendarWindow", () => {
  it("spans this month and the eleven after it", () => {
    const { from, to } = calendarWindow(new Date("2026-12-07T10:00:00Z"));
    expect(from.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(to.toISOString().slice(0, 10)).toBe("2027-11-01");
  });
});
