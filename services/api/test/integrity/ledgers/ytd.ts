import type { Ledger } from "../ledger.js";

// Year-to-date price change per holding (`ytdChangePct`): the instrument's price move since the
// last close before 1 January of the current year, split adjusted, in its own currency, as a
// percent (a decimal string, like `dayChangePct`): (end / start − 1) × 100. asOf 2026-06-30, so the start is the last stored close dated before 2026-01-01 and
// the end is the quote each row is valued at. Two depots, cash outside the boundary.
//
//   aaa  closes 2025-12-01 @ 50, 2025-12-30 @ 80, 2026-01-01 @ 70, 2026-01-02 @ 90; quote 100.
//        Start = the 2025-12-30 close (the last one BEFORE 1 January: neither the 1 January
//        close nor anything later). (100 / 80 − 1) × 100 = 0.25 × 100 = 25.
//   spl  close 2025-12-31 @ 200; 4:1 split ex 2026-03-02; quote 75 (post-split terms).
//        Held in both depots. Start factor at 2025-12-31 = 4 (the split is after it), end
//        factor at asOf = 1: ((75 / 1) / (200 / 4) − 1) × 100 = (75 / 50 − 1) × 100 = 50 on the
//        merged row and on each depot row. Unadjusted it would read (75 / 200 − 1) × 100 = −62.5;
//        with the split applied twice (two depots' copies of it) (75 / 12.5 − 1) × 100 = 500,
//        which the gate turns into null.
//   mar  first close 2026-03-15 @ 40; quote 50. No close before 1 January → null (not 25).
//   noq  closes 2025-12-30 @ 30 and 2026-06-10 @ 33, no quote. 2026-06-10 is 20 days before
//        asOf, beyond the 10-day carry-forward window, so the row is valued at cost → null.
//   big  close 2025-12-30 @ 10; quote 40. (40 / 10 − 1) × 100 = 300 > PERIOD_GAIN_MAX_PCT
//        (200) → null.
//   chf  close 2025-12-30 @ 100; quote 120, in CHF with no CHF→EUR rate → fxMissing → null
//        (the price move alone would be 20).
export const ytd: Ledger = {
  name: "ytd",
  asOf: "2026-06-30T12:00:00.000Z",
  displayCurrency: "EUR",
  portfolios: {
    a: { name: "Depot A", baseCurrency: "EUR", cashCounted: false },
    b: { name: "Depot B", baseCurrency: "EUR", cashCounted: false },
  },
  instruments: {
    aaa: {
      symbol: "AAA",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Steady AG",
      price: "100",
    },
    spl: {
      symbol: "SPL",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Split AG",
      price: "75",
    },
    mar: {
      symbol: "MAR",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "March Listing AG",
      price: "50",
    },
    noq: {
      symbol: "NOQ",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Silent Feed AG",
    },
    big: {
      symbol: "BIG",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Implausible AG",
      price: "40",
    },
    chf: {
      symbol: "CHF",
      market: "SIX",
      assetClass: "equity",
      currency: "CHF",
      name: "No Rate AG",
      price: "120",
    },
  },
  prices: [
    { instrument: "aaa", date: "2025-12-01", close: "50" },
    { instrument: "aaa", date: "2025-12-30", close: "80" },
    { instrument: "aaa", date: "2026-01-01", close: "70" },
    { instrument: "aaa", date: "2026-01-02", close: "90" },
    { instrument: "spl", date: "2025-12-31", close: "200" },
    { instrument: "mar", date: "2026-03-15", close: "40" },
    { instrument: "noq", date: "2025-12-30", close: "30" },
    { instrument: "noq", date: "2026-06-10", close: "33" },
    { instrument: "big", date: "2025-12-30", close: "10" },
    { instrument: "chf", date: "2025-12-30", close: "100" },
  ],
  corporateActions: [{ instrument: "spl", type: "split", ratio: "4", exDate: "2026-03-02" }],
  transactions: [
    {
      portfolio: "a",
      type: "buy",
      instrument: "aaa",
      quantity: "10",
      price: "50",
      currency: "EUR",
      at: "2025-11-20T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "buy",
      instrument: "spl",
      quantity: "10",
      price: "190",
      currency: "EUR",
      at: "2025-11-10T10:00:00.000Z",
    },
    {
      portfolio: "b",
      type: "buy",
      instrument: "spl",
      quantity: "4",
      price: "195",
      currency: "EUR",
      at: "2025-12-01T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "buy",
      instrument: "mar",
      quantity: "5",
      price: "40",
      currency: "EUR",
      at: "2026-03-16T10:00:00.000Z",
    },
    {
      portfolio: "b",
      type: "buy",
      instrument: "noq",
      quantity: "3",
      price: "30",
      currency: "EUR",
      at: "2025-12-15T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "buy",
      instrument: "big",
      quantity: "2",
      price: "10",
      currency: "EUR",
      at: "2025-12-10T10:00:00.000Z",
    },
    {
      portfolio: "b",
      type: "buy",
      instrument: "chf",
      quantity: "1",
      price: "100",
      currency: "CHF",
      at: "2025-12-10T10:00:00.000Z",
    },
  ],
};

/** Hand-derived above (percent strings). 1.25 and 1.5 are exact in binary floating point. */
export const ytdExpected: Record<string, string | null> = {
  aaa: "25",
  spl: "50",
  mar: null,
  noq: null,
  big: null,
  chf: null,
};
