import { describe, it, expect } from "vitest";
import type { IncomeEvent, UpcomingPayment } from "@portfolio/api-client";
import { lastPayment, nextExDividend } from "../src/lib/instrument-income";

const event = (p: Partial<IncomeEvent>): IncomeEvent => ({
  instrumentId: "i1",
  symbol: "ABC",
  name: null,
  displayName: null,
  type: "dividend",
  date: "2026-05-01",
  amount: "10",
  currency: "USD",
  ...p,
});

const upcoming = (p: Partial<UpcomingPayment>): UpcomingPayment => ({
  instrumentId: "i1",
  symbol: "ABC",
  name: null,
  displayName: null,
  date: "2027-02-19",
  amount: "8.3",
  currency: "USD",
  kind: "dividend",
  status: "announced",
  perShare: "0.83",
  quantity: "10",
  market: "US",
  assetClass: "equity",
  portfolioIds: [],
  ...p,
});

describe("lastPayment", () => {
  it("picks the latest date for the instrument, whatever the array order", () => {
    expect(
      lastPayment(
        [
          event({ date: "2026-08-01", amount: "3" }),
          event({ date: "2026-11-25", amount: "3.91" }),
          event({ date: "2026-02-01", amount: "2" }),
          event({ instrumentId: "other", date: "2026-12-01", amount: "99" }),
        ],
        "i1",
      ),
    ).toEqual({ date: "2026-11-25", amount: "3.91", currency: "USD", tax: null });
  });

  it("sums one payment booked in two depots on the same day", () => {
    expect(
      lastPayment(
        [
          event({ date: "2026-11-25", amount: "1.1" }),
          event({ date: "2026-11-25", amount: "2.2" }),
        ],
        "i1",
      ),
    ).toEqual({ date: "2026-11-25", amount: "3.3", currency: "USD", tax: null });
  });

  it("skips a day a same-day reversal nets to zero, and takes the payment before it", () => {
    expect(
      lastPayment(
        [
          event({ date: "2026-08-01", amount: "3" }),
          event({ date: "2026-11-25", amount: "3.91" }),
          event({ date: "2026-11-25", amount: "-3.91" }),
        ],
        "i1",
      ),
    ).toEqual({ date: "2026-08-01", amount: "3", currency: "USD", tax: null });
  });

  it("shows nothing when a reversal is dated after the latest payment", () => {
    expect(
      lastPayment(
        [
          event({ date: "2026-11-25", amount: "3.91" }),
          event({ date: "2026-11-30", amount: "-3.91" }),
        ],
        "i1",
      ),
    ).toBeNull();
    expect(lastPayment([event({ amount: "-2" })], "i1")).toBeNull();
  });

  it("keeps a same-day reissue after a reversal", () => {
    expect(
      lastPayment(
        [
          event({ date: "2026-11-25", amount: "3.91" }),
          event({ date: "2026-11-25", amount: "-3.91" }),
          event({ date: "2026-11-25", amount: "4.1" }),
        ],
        "i1",
      ),
    ).toEqual({ date: "2026-11-25", amount: "4.1", currency: "USD", tax: null });
  });

  it("sums the withheld tax of the day's rows, or null when none is carried", () => {
    expect(
      lastPayment(
        [
          event({ date: "2026-08-01", amount: "3", tax: "0.4" }),
          event({ date: "2026-11-25", amount: "1.1", tax: "0.2" }),
          event({ date: "2026-11-25", amount: "2.2", tax: "0.49" }),
        ],
        "i1",
      ),
    ).toEqual({ date: "2026-11-25", amount: "3.3", currency: "USD", tax: "0.69" });
    expect(lastPayment([event({ date: "2026-11-25", amount: "3.91", tax: "0" })], "i1")).toEqual({
      date: "2026-11-25",
      amount: "3.91",
      currency: "USD",
      tax: null,
    });
    expect(lastPayment([event({ date: "2026-11-25", amount: "3.91" })], "i1")).toEqual({
      date: "2026-11-25",
      amount: "3.91",
      currency: "USD",
      tax: null,
    });
  });

  it("shows nothing when the latest day mixes currencies, or there is no payment", () => {
    expect(
      lastPayment(
        [event({ date: "2026-11-25" }), event({ date: "2026-11-25", currency: "EUR" })],
        "i1",
      ),
    ).toBeNull();
    expect(lastPayment([event({ instrumentId: "other" })], "i1")).toBeNull();
    expect(lastPayment([], "i1")).toBeNull();
  });
});

describe("nextExDividend", () => {
  it("takes the earliest announced or paid ex-date only", () => {
    const rows = [
      upcoming({ date: "2027-05-20", status: "announced" }),
      upcoming({ date: "2027-02-19", status: "paid" }),
      upcoming({ date: "2027-01-05", status: "projected" }),
      upcoming({ instrumentId: "other", date: "2026-12-20" }),
    ];
    expect(nextExDividend(rows, "i1")?.date).toBe("2027-02-19");
  });

  it("never offers a projected or grown estimate as an ex-date", () => {
    expect(
      nextExDividend(
        [upcoming({ status: "projected" }), upcoming({ status: "grown", date: "2027-03-01" })],
        "i1",
      ),
    ).toBeNull();
  });
});
