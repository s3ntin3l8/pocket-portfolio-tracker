import type { Ledger } from "../ledger.js";

// Fees and costs (`GET /networth/fees`, docs/fees.md). Display EUR. Every amount converts at its
// own transaction date (rates carried forward from the last earlier `fx` row).
//   DKK→EUR: 0.134 from 2025-06-01, 0.135 from 2026-01-14.   IDR→EUR: 0.00006 throughout.
//   NOK: no rate at all → the NOK share is left out of every converted figure (flagged).
//
// EU DEPOT (EUR)
//   A  buy 10 @ 100, fees 5 (2025-03-03)          order 5      traded buys 1,000
//      dividend 20, fees 0.5 (2025-06-15)         other 0.5
//      sell 10 @ 120, fees 4 (2025-09-01)         order 4      traded sells 1,200
//   B  savings_plan 2 @ 50, fees 1 (2025-04-01)   savingsPlan 1    buys 100
//      buy 2 @ 50 with a savingsPlanId, fees 1.5 (2025-05-01) → savingsPlan 1.5, buys 100
//   D  (DKK) buy 10 @ 75, fees 30 DKK (2025-06-02): order 30 × 0.134 = 4.02; buys 750 × 0.134 = 100.5
//      sell 10 @ 80, fees 30 DKK (2026-01-15): order 30 × 0.135 = 4.05; sells 800 × 0.135 = 108
//   account fee 12 (2025-12-31)                    account 12 (no instrument)
//   N  (NOK) buy 10 @ 100, fees 20 NOK (2025-07-01): no rate → only in byCurrency (NOK 20).
//
// GOLD DEPOT (IDR), a financed gold plan (loan L on G)
//   buy 10 G @ 1,000,000 (2025-02-03), no fees    traded buys 10,000,000 × 0.00006 = 600
//   loan_drawdown 8,000,000 (2025-02-03)          no cost
//   admin fee leg 200,000 (2025-02-03)            financing
//   repayments: 2025-03-03, 2025-12-01, 2026-01-02, each principal 1,000,000 + margin 100,000
//   financing 2025: 200,000 + 100,000 + 100,000 = 400,000 × 0.00006 = 24
//   financing 2026: 100,000 × 0.00006 = 6. Attributed to G (the loan's buy leg).
//
// 2025: order 5 + 4 + 4.02 = 13.02; savingsPlan 2.5; account 12; financing 24; other 0.5;
//       total 52.02. traded buys 1,000 + 100 + 100 + 100.5 + 600 = 1,900.5; sells 1,200;
//       total 3,100.5. Trading cost share (13.02 + 2.5) / 3,100.5.
// 2026: order 4.05; financing 6; total 10.05; traded sells 108; share 4.05 / 108 = 0.0375.
// ALL:  order 17.07; savingsPlan 2.5; account 12; financing 30; other 0.5; total 62.07;
//       traded buys 1,900.5, sells 1,308, total 3,208.5.
//
// ONE YEAR (`?year=2026`): byPortfolio / byInstrument / byCurrency cover 2026's rows only — the
//   D sell (EU depot, D, DKK 30 → order 4.05) and the third repayment (gold depot, G, IDR 100,000
//   margin → financing 6); both depots are listed, a depot without a 2026 cost at zero. They sum
//   to 2026's byYear row: 4.05 + 6 = 10.05. Total, traded and byYear stay lifetime.
//
// FEE KIND PER ROW (the list's `feeKind`, `hasFees`/`feeKind` filters): order 5 (A buy, A sell,
//   D buy, D sell, N buy — no FX rate does not change what a row is), savingsPlan 2 (the plan
//   execution and the plan-linked buy), account 1 (the 12 fee), financing 4 (the admin fee leg
//   and the three repayments), other 1 (the dividend's 0.5) = 13 rows. The G buy and the drawdown
//   carry no cost (feeKind null).
//
// TRANSACTION SUMMARY PARITY (the rule FEES_TRADING_PARITY): totalInvested = 1,005 + 101 +
//   101.5 + (750 + 30) × 0.134 + 600 = 1,912.02 → buy fees 1,912.02 − 1,900.5 = 11.52;
//   totalProceeds = 1,196 + (800 − 30) × 0.135 = 1,299.95 → sell fees 1,308 − 1,299.95 = 8.05;
//   11.52 + 8.05 = 19.57 = order 17.07 + savingsPlan 2.5.
const T = (iso: string) => `${iso}T10:00:00.000Z`;

export const fees: Ledger = {
  name: "fees",
  asOf: "2026-02-15T12:00:00.000Z",
  displayCurrency: "EUR",
  portfolios: {
    eu: { name: "EU depot", baseCurrency: "EUR", cashCounted: false },
    gold: { name: "Gold depot", baseCurrency: "IDR", cashCounted: false },
  },
  instruments: {
    a: {
      symbol: "A",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "A",
      price: "120",
    },
    b: { symbol: "B", market: "XETRA", assetClass: "etf", currency: "EUR", name: "B", price: "50" },
    d: {
      symbol: "D",
      market: "CPH",
      assetClass: "equity",
      currency: "DKK",
      name: "D",
      price: "80",
    },
    n: {
      symbol: "N",
      market: "OSE",
      assetClass: "equity",
      currency: "NOK",
      name: "N",
      price: "100",
    },
    g: {
      symbol: "G",
      market: "ANTAM",
      assetClass: "gold",
      currency: "IDR",
      name: "G",
      price: "1000000",
    },
  },
  fx: [
    { base: "DKK", quote: "EUR", rate: "0.134", date: "2025-06-01" },
    { base: "DKK", quote: "EUR", rate: "0.135", date: "2026-01-14" },
    { base: "DKK", quote: "EUR", rate: "0.135", date: "2026-02-10" },
    { base: "IDR", quote: "EUR", rate: "0.00006", date: "2025-01-01" },
    { base: "IDR", quote: "EUR", rate: "0.00006", date: "2026-02-10" },
  ],
  loans: {
    l: {
      portfolio: "gold",
      instrument: "g",
      purchasePrice: "10000000",
      principal: "8000000",
      marginTotal: "800000",
      tenorMonths: 8,
      startDate: "2025-02-03",
      currency: "IDR",
    },
  },
  transactions: [
    {
      portfolio: "eu",
      type: "buy",
      instrument: "a",
      quantity: "10",
      price: "100",
      fees: "5",
      currency: "EUR",
      at: T("2025-03-03"),
    },
    {
      portfolio: "eu",
      type: "dividend",
      instrument: "a",
      price: "20",
      fees: "0.5",
      currency: "EUR",
      at: T("2025-06-15"),
    },
    {
      portfolio: "eu",
      type: "sell",
      instrument: "a",
      quantity: "10",
      price: "120",
      fees: "4",
      currency: "EUR",
      at: T("2025-09-01"),
    },
    {
      portfolio: "eu",
      type: "savings_plan",
      instrument: "b",
      quantity: "2",
      price: "50",
      fees: "1",
      currency: "EUR",
      at: T("2025-04-01"),
    },
    {
      portfolio: "eu",
      type: "buy",
      instrument: "b",
      quantity: "2",
      price: "50",
      fees: "1.5",
      savingsPlanId: "plan-b",
      currency: "EUR",
      at: T("2025-05-01"),
    },
    {
      portfolio: "eu",
      type: "buy",
      instrument: "d",
      quantity: "10",
      price: "75",
      fees: "30",
      currency: "DKK",
      at: T("2025-06-02"),
    },
    {
      portfolio: "eu",
      type: "sell",
      instrument: "d",
      quantity: "10",
      price: "80",
      fees: "30",
      currency: "DKK",
      at: T("2026-01-15"),
    },
    { portfolio: "eu", type: "fee", price: "12", currency: "EUR", at: T("2025-12-31") },
    {
      portfolio: "eu",
      type: "buy",
      instrument: "n",
      quantity: "10",
      price: "100",
      fees: "20",
      currency: "NOK",
      at: T("2025-07-01"),
    },
    {
      portfolio: "gold",
      type: "buy",
      instrument: "g",
      quantity: "10",
      price: "1000000",
      loan: "l",
      currency: "IDR",
      at: T("2025-02-03"),
    },
    {
      portfolio: "gold",
      type: "loan_drawdown",
      price: "8000000",
      loan: "l",
      currency: "IDR",
      at: T("2025-02-03"),
    },
    {
      portfolio: "gold",
      type: "fee",
      price: "200000",
      loan: "l",
      currency: "IDR",
      at: T("2025-02-03"),
    },
    {
      portfolio: "gold",
      type: "loan_repayment",
      price: "1000000",
      fees: "100000",
      loan: "l",
      installmentN: 1,
      currency: "IDR",
      at: T("2025-03-03"),
    },
    {
      portfolio: "gold",
      type: "loan_repayment",
      price: "1000000",
      fees: "100000",
      loan: "l",
      installmentN: 2,
      currency: "IDR",
      at: T("2025-12-01"),
    },
    {
      portfolio: "gold",
      type: "loan_repayment",
      price: "1000000",
      fees: "100000",
      loan: "l",
      installmentN: 3,
      currency: "IDR",
      at: T("2026-01-02"),
    },
  ],
};

const kinds = (
  order: string,
  savingsPlan: string,
  account: string,
  financing: string,
  other: string,
  total: string,
) => ({
  order,
  savingsPlan,
  account,
  financing,
  other,
  total,
});

export const feesExpected = {
  fxMissingCurrencies: ["NOK"],
  total: kinds("17.07", "2.5", "12", "30", "0.5", "62.07"),
  traded: { buys: "1900.5", sells: "1308", total: "3208.5" },
  byYear: {
    2025: {
      ...kinds("13.02", "2.5", "12", "24", "0.5", "52.02"),
      traded: { buys: "1900.5", sells: "1200", total: "3100.5" },
      tradingCostShare: { numerator: "15.52", denominator: "3100.5" },
    },
    2026: {
      ...kinds("4.05", "0", "0", "6", "0", "10.05"),
      traded: { buys: "0", sells: "108", total: "108" },
      tradingCostShare: { numerator: "4.05", denominator: "108" },
    },
  },
  byPortfolio: {
    eu: kinds("17.07", "2.5", "12", "0", "0.5", "32.07"),
    gold: kinds("0", "0", "0", "30", "0", "30"),
  },
  byInstrument: {
    a: kinds("9", "0", "0", "0", "0.5", "9.5"),
    b: kinds("0", "2.5", "0", "0", "0", "2.5"),
    d: kinds("8.07", "0", "0", "0", "0", "8.07"),
    g: kinds("0", "0", "0", "30", "0", "30"),
    none: kinds("0", "0", "12", "0", "0", "12"),
  },
  byCurrency: {
    DKK: { ...kinds("60", "0", "0", "0", "0", "60"), fxMissing: false },
    EUR: { ...kinds("9", "2.5", "12", "0", "0.5", "24"), fxMissing: false },
    IDR: { ...kinds("0", "0", "0", "500000", "0", "500000"), fxMissing: false },
    NOK: { ...kinds("20", "0", "0", "0", "0", "20"), fxMissing: true },
  },
  summary: { totalInvested: "1912.02", totalProceeds: "1299.95" },
  year2026: {
    byPortfolio: {
      eu: kinds("4.05", "0", "0", "0", "0", "4.05"),
      gold: kinds("0", "0", "0", "6", "0", "6"),
    },
    byInstrument: {
      d: kinds("4.05", "0", "0", "0", "0", "4.05"),
      g: kinds("0", "0", "0", "6", "0", "6"),
    },
    byCurrency: {
      DKK: kinds("30", "0", "0", "0", "0", "30"),
      IDR: kinds("0", "0", "0", "100000", "0", "100000"),
    },
  },
  rowKinds: { order: 5, savingsPlan: 2, account: 1, financing: 4, other: 1 },
};
