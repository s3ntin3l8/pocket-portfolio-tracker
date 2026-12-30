import type { Ledger } from "../ledger.js";

// Year-to-date price change per holding (`ytdChangePct`): the instrument's price move since the
// last close before 1 January of the current year, split adjusted, in its own currency, as a
// percent (a decimal string, like `dayChangePct`): (end / start − 1) × 100. asOf 2026-06-30, so
// the start is the last stored close dated before 2026-01-01, and the end is the price each row
// is valued at, split adjusted at the date it belongs to. A live quote (`price` below) is
// undated: it is measured as of asOf unless a split falls after the instrument's latest stored
// close and on or before asOf (then null). A stored close carried forward by the valuation is
// dated by its own day. Two depots, cash outside the boundary.
//
//   aaa  closes 2025-12-01 @ 50, 2025-12-30 @ 80, 2026-01-01 @ 70, 2026-01-02 @ 90; quote 100.
//        Start = the 2025-12-30 close (the last one BEFORE 1 January: neither the 1 January
//        close nor anything later). (100 / 80 − 1) × 100 = 0.25 × 100 = 25.
//   spl  closes 2025-12-31 @ 200 and 2026-06-29 @ 75; 4:1 split ex 2026-03-02; quote 75
//        (post-split terms; the 2026-06-29 close postdates the split, so the undated quote is
//        measurable). Held in both depots. Start factor at 2025-12-31 = 4 (the split is after
//        it), end factor at asOf = 1: ((75 / 1) / (200 / 4) − 1) × 100 = (75 / 50 − 1) × 100 = 50
//        on the merged row and on each depot row. Unadjusted it would read
//        (75 / 200 − 1) × 100 = −62.5; with the split applied twice (two depots' copies of it)
//        (75 / 12.5 − 1) × 100 = 500, which the gate turns into null.
//   mar  first close 2026-03-15 @ 40; quote 50. No close before 1 January → null (not 25).
//   noq  closes 2025-12-30 @ 30 and 2026-06-10 @ 33, no quote. 2026-06-10 is 20 days before
//        asOf, beyond the 10-day carry-forward window, so the row is valued at cost → null.
//   big  close 2025-12-30 @ 10; quote 40. (40 / 10 − 1) × 100 = 300 > PERIOD_GAIN_MAX_PCT
//        (200) → null.
//   chf  close 2025-12-30 @ 100; quote 120, in CHF with no CHF→EUR rate → fxMissing → null
//        (the price move alone would be 20).
//   sil  a split inside a silent-feed window. Closes 2025-12-30 @ 100 and 2026-06-25 @ 50, no
//        quote; 2:1 split ex 2026-06-27. The valuation carries the 2026-06-25 close forward
//        (5 days old, inside the 10-day window), so the row is priced at 50, dated 2026-06-25,
//        in pre-split terms. Start factor at 2025-12-30 = 2, end factor at 2026-06-25 = 2:
//        ((50 / 2) / (100 / 2) − 1) × 100 = (25 / 50 − 1) × 100 = −50. Dating the close at asOf
//        (end factor 1) would read (50 / 50 − 1) × 100 = 0: a halving shown as flat.
//   unk  close 2025-12-30 @ 100; 4:1 split ex 2026-05-01; quote 30 (undated), no stored close
//        after the split. The quote could be pre- or post-split terms → null (it would read
//        −70 or +20).
//   bnd  a bond with a manual price, no live quote. Close 2025-12-30 @ 96; manual price 102 set
//        2026-04-01, 90 days before asOf (far beyond the 10-day carry-forward window). A manual
//        price is the user's statement of the current value, so it is dated asOf and never
//        stale: (102 / 96 − 1) × 100 = 0.0625 × 100 = 6.25.
//   par  a bond with no manual price, valued at face value 100. Both stored closes are
//        synthetic par values of 100, so the move is unmeasured → null.
//   nav  a mutual fund with the latest NAV of 125 repeated in both stored closes. The end
//        uses the recent stored close, but there is no historical observation → null.
//   dual merged row and depot rows disagree. Close 2025-12-30 @ 80, quote 100, EUR. Depot a
//        bought it in EUR: priced, (100 / 80 − 1) × 100 = 25. Depot b bought it in CHF (no
//        rate): its row is fxMissing → null. The merged row OR-merges fxMissing → null.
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
    sil: {
      symbol: "SIL",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Silent Split AG",
    },
    unk: {
      symbol: "UNK",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Unknown Terms AG",
      price: "30",
    },
    dual: {
      symbol: "DUAL",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Two Depots AG",
      price: "100",
    },
    bnd: {
      symbol: "BND",
      market: "IDX",
      assetClass: "bond",
      currency: "EUR",
      name: "Manual Price Bond",
      manualPrice: { price: "102", at: "2026-04-01T09:00:00.000Z" },
    },
    par: {
      symbol: "PAR",
      market: "IDX",
      assetClass: "bond",
      currency: "EUR",
      name: "Par Bond",
      faceValue: "100",
    },
    nav: {
      symbol: "NAV",
      market: "IDX",
      assetClass: "mutual_fund",
      currency: "EUR",
      name: "Flat NAV Fund",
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
    { instrument: "spl", date: "2026-06-29", close: "75" },
    { instrument: "mar", date: "2026-03-15", close: "40" },
    { instrument: "noq", date: "2025-12-30", close: "30" },
    { instrument: "noq", date: "2026-06-10", close: "33" },
    { instrument: "big", date: "2025-12-30", close: "10" },
    { instrument: "chf", date: "2025-12-30", close: "100" },
    { instrument: "sil", date: "2025-12-30", close: "100" },
    { instrument: "sil", date: "2026-06-25", close: "50" },
    { instrument: "unk", date: "2025-12-30", close: "100" },
    { instrument: "dual", date: "2025-12-30", close: "80" },
    { instrument: "bnd", date: "2025-12-30", close: "96" },
    { instrument: "par", date: "2025-12-30", close: "100" },
    { instrument: "par", date: "2026-06-29", close: "100" },
    { instrument: "nav", date: "2025-12-30", close: "125" },
    { instrument: "nav", date: "2026-06-29", close: "125" },
  ],
  corporateActions: [
    { instrument: "spl", type: "split", ratio: "4", exDate: "2026-03-02" },
    { instrument: "sil", type: "split", ratio: "2", exDate: "2026-06-27" },
    { instrument: "unk", type: "split", ratio: "4", exDate: "2026-05-01" },
  ],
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
    {
      portfolio: "a",
      type: "buy",
      instrument: "sil",
      quantity: "4",
      price: "90",
      currency: "EUR",
      at: "2025-12-05T10:00:00.000Z",
    },
    {
      portfolio: "b",
      type: "buy",
      instrument: "unk",
      quantity: "2",
      price: "100",
      currency: "EUR",
      at: "2025-12-05T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "buy",
      instrument: "dual",
      quantity: "1",
      price: "80",
      currency: "EUR",
      at: "2025-12-05T10:00:00.000Z",
    },
    {
      portfolio: "b",
      type: "buy",
      instrument: "dual",
      quantity: "1",
      price: "80",
      currency: "CHF",
      at: "2025-12-05T10:00:00.000Z",
    },
    {
      portfolio: "b",
      type: "buy",
      instrument: "bnd",
      quantity: "10",
      price: "96",
      currency: "EUR",
      at: "2025-12-05T10:00:00.000Z",
    },
    {
      portfolio: "b",
      type: "buy",
      instrument: "par",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: "2025-12-05T10:00:00.000Z",
    },
    {
      portfolio: "b",
      type: "buy",
      instrument: "nav",
      quantity: "10",
      price: "125",
      currency: "EUR",
      at: "2025-12-05T10:00:00.000Z",
    },
  ],
};

/**
 * Merged `/networth` rows, hand-derived above (percent strings). 1.25, 1.5, 0.5 and 1.0625 are
 * exact in binary floating point.
 */
export const ytdExpected: Record<string, string | null> = {
  aaa: "25",
  spl: "50",
  sil: "-50",
  unk: null,
  dual: null,
  mar: null,
  noq: null,
  big: null,
  chf: null,
  bnd: "6.25",
  par: null,
  nav: null,
};

/** Each depot's own rows (`byPortfolio[].holdings`), hand-derived above. */
export const ytdExpectedByDepot: Record<"a" | "b", Record<string, string | null>> = {
  a: { aaa: "25", spl: "50", mar: null, big: null, sil: "-50", dual: "25" },
  b: { spl: "50", noq: null, chf: null, unk: null, dual: null, bnd: "6.25", par: null, nav: null },
};
