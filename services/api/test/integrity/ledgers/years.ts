import type { Ledger } from "../ledger.js";

// The year ledger (`GET /networth/years`, docs/years.md). Display EUR, one holder (DE, allowance
// and FSA 10, statutory 26.375%), one invest-only depot (cash outside the boundary). asOf
// 2026-03-15, so the rows are 2024, 2025 and 2026 (year to date).
//
// TRANSACTIONS
//   2024-02-01 buy 10 A @ 100.                 2024-06-01 dividend on A: 40 net + 10 tax.
//   2025-01-02 a standalone tax debit of 3.    2025-03-01 sell 5 A @ 150.
//   2025-07-01 cash interest 30.               2025-08-01 broker bonus (bonus_cash) 20.
//   2025-10-01 account fee 5.                  2026-02-01 buy 2 B @ 50.
//
// NET CONTRIBUTED (cash outside: buys in, a sell out at its cost)
//   2024: +1,000. 2025: −5 × 100 = −500. 2026: +100.
// INCOME (net received; tax withheld adds back to the gross)
//   2024: net 40, tax 10, gross 50, 1 payment.
//   2025: interest 30 + bonus 20 − tax debit 3 = net 47; tax 3; gross 50; 2 payments (the
//         tax debit is not a payment).   2026: nothing.
// REALIZED (average cost): 2025: 5 × (150 − 100) = 250.
// FEES: 2025: account 5. Otherwise zero.
// TAX (DE, FIFO trade log, allowance 10):
//   2024: dividend gross 50 (general pot) → excess 40 → 40 × 25% = 10 × 1.055 = 10.55.
//   2025: stock pot 250 + interest 30 (the bonus and the tax debit are not capital income)
//         = 280 → excess 270 → 270 × 0.26375 = 71.2125 → 71.21.
//   2026: nothing realized or received → 0.00.
// ALLOWANCE USED (DE, allowance 10): 2024 counted 50 → 10.00; 2025 280 → 10.00; 2026 0 → 0.00.
// CASH INTEREST (of income.net, interest with no paying instrument): 2025 the 30; else 0. The
//   bonus is not interest, and the 2024 dividend is an instrument's payment.
// EXPECTED REST OF YEAR (ytd row only, /income's forecastRestOfYear on 2026-03-15):
//   dividends: none. A's only dividend (2024-06-01) is older than the last twelve months, which
//   is what the projection repeats. Coupons: no bond. Cash interest: the trailing twelve months'
//   30 (2025-07-01) × days left ÷ days in the year. Left after 03-15: 16 (rest of March) + 30 +
//   31 + 30 + 31 + 31 + 30 + 31 + 30 + 31 = 291 of 365. So 30 × 291 / 365.
//   Finished years: null.
// SNAPSHOTS (net worth = market value, no cash inside) and TWR (growth = (V − flow) / V_prev):
//   2024-02-01 V 1,000 flow 1,000 (first point)   2024-12-31 V 1,100 → g 1.1
//   2025-03-01 V 750 flow −750 → g 1,500 / 1,100  2025-12-31 V 800 → g 800 / 750
//   2026-02-01 V 900 flow 100 → g 800 / 800 = 1   2026-03-14 V 950 → g 950 / 900
//   TWR 2024 (inception: first point to last) = 1.1 − 1 = 0.1.
//   TWR 2025 = (1.1 × 1,500/1,100 × 800/750) / 1.1 − 1 = 1.6 / 1.1 − 1 = 5/11.
//   TWR 2026 = 950/900 − 1 = 1/18.
// NET WORTH AT YEAR START: the last snapshot before 1 Jan. 2024 none; 2025 1,100 (2024-12-31);
//   2026 800 (2025-12-31).
// GAIN = end − start − net external flows. Cash outside, so a sale leaves at its proceeds and
//   dividends are paid out (the per-year XIRR's flows); money put in counts against the gain.
//   2024: no start → null.
//   2025: 800 − 1,100 + 750 (sold 5 × 150; no dividend) = 450.
//   2026: 950 − 800 − 100 (bought 2 × 50) = 50.
// NET WORTH AT YEAR END: 2024 1,100 (12-31); 2025 800 (12-31); 2026 950 (03-14, year to date).
const T = (iso: string) => `${iso}T10:00:00.000Z`;

export const years: Ledger = {
  name: "years",
  asOf: "2026-03-15T12:00:00.000Z",
  displayCurrency: "EUR",
  holders: { me: { name: "Holder", taxAllowanceAnnual: "10" } },
  portfolios: {
    depot: {
      name: "Depot",
      baseCurrency: "EUR",
      cashCounted: false,
      holder: "me",
      taxAllowanceAnnual: "10",
    },
  },
  instruments: {
    a: {
      symbol: "A",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "A",
      price: "190",
    },
    b: {
      symbol: "B",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "B",
      price: "50",
    },
  },
  snapshots: [
    {
      portfolio: "depot",
      date: "2024-02-01",
      netWorth: "1000",
      marketValue: "1000",
      effectiveFlow: "1000",
    },
    { portfolio: "depot", date: "2024-12-31", netWorth: "1100", marketValue: "1100" },
    {
      portfolio: "depot",
      date: "2025-03-01",
      netWorth: "750",
      marketValue: "750",
      effectiveFlow: "-750",
    },
    { portfolio: "depot", date: "2025-12-31", netWorth: "800", marketValue: "800" },
    {
      portfolio: "depot",
      date: "2026-02-01",
      netWorth: "900",
      marketValue: "900",
      effectiveFlow: "100",
    },
    { portfolio: "depot", date: "2026-03-14", netWorth: "950", marketValue: "950" },
  ],
  transactions: [
    {
      portfolio: "depot",
      type: "buy",
      instrument: "a",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: T("2024-02-01"),
    },
    {
      portfolio: "depot",
      type: "dividend",
      instrument: "a",
      price: "40",
      tax: "10",
      currency: "EUR",
      at: T("2024-06-01"),
    },
    { portfolio: "depot", type: "tax", price: "3", currency: "EUR", at: T("2025-01-02") },
    {
      portfolio: "depot",
      type: "sell",
      instrument: "a",
      quantity: "5",
      price: "150",
      currency: "EUR",
      at: T("2025-03-01"),
    },
    { portfolio: "depot", type: "interest", price: "30", currency: "EUR", at: T("2025-07-01") },
    { portfolio: "depot", type: "bonus_cash", price: "20", currency: "EUR", at: T("2025-08-01") },
    { portfolio: "depot", type: "fee", price: "5", currency: "EUR", at: T("2025-10-01") },
    {
      portfolio: "depot",
      type: "buy",
      instrument: "b",
      quantity: "2",
      price: "50",
      currency: "EUR",
      at: T("2026-02-01"),
    },
  ],
};

export const yearsExpected = {
  rows: [
    {
      year: 2024,
      ytd: false,
      netContributed: "1000",
      income: { net: "40", taxWithheld: "10", gross: "50", payments: 1, cashInterest: "0" },
      expectedRestOfYear: null,
      allowanceUsed: "10.00",
      realizedGains: "0",
      feesTotal: "0",
      tax: "10.55",
      netWorthYearEnd: { value: "1100", date: "2024-12-31" },
      netWorthYearStart: null,
      gain: null,
      twr: { numerator: "1.1", denominator: "1" },
    },
    {
      year: 2025,
      ytd: false,
      netContributed: "-500",
      income: { net: "47", taxWithheld: "3", gross: "50", payments: 2, cashInterest: "30" },
      expectedRestOfYear: null,
      allowanceUsed: "10.00",
      realizedGains: "250",
      feesTotal: "5",
      tax: "71.21",
      netWorthYearEnd: { value: "800", date: "2025-12-31" },
      netWorthYearStart: { value: "1100", date: "2024-12-31" },
      gain: "450",
      twr: { numerator: "1.6", denominator: "1.1" },
    },
    {
      year: 2026,
      ytd: true,
      netContributed: "100",
      income: { net: "0", taxWithheld: "0", gross: "0", payments: 0, cashInterest: "0" },
      expectedRestOfYear: { numerator: "8730", denominator: "365" },
      allowanceUsed: "0.00",
      realizedGains: "0",
      feesTotal: "0",
      tax: "0.00",
      netWorthYearEnd: { value: "950", date: "2026-03-14" },
      netWorthYearStart: { value: "800", date: "2025-12-31" },
      gain: "50",
      twr: { numerator: "950", denominator: "900" },
    },
  ],
};

// A held position and an FX move, no trades (`netWorthYearStart`/`gain`). Display EUR, one
// invest-only PLN depot (no other ledger quotes PLN: fx_rates are shared between scenarios).
// asOf 2025-12-31.
//   2024-03-01 buy 10 P @ 100 PLN.
//   PLN→EUR: 0.20 on 2024-03-01 and 2024-12-31, 0.25 on 2025-12-31.
//   Snapshots (PLN): 1,000 on 2024-03-01 (flow 1,000), 1,000 on 2024-12-31 and on 2025-12-31.
//   2025: start = 1,000 × 0.20 = 200; end = 1,000 × 0.25 = 250; no flow → gain = 50, the FX move
//   on the value side. netContributed stays 0.
export const yearsFx: Ledger = {
  name: "years-fx",
  asOf: "2025-12-31T12:00:00.000Z",
  displayCurrency: "EUR",
  portfolios: { depot: { name: "Depot", baseCurrency: "PLN", cashCounted: false } },
  instruments: {
    p: {
      symbol: "P",
      market: "WSE",
      assetClass: "equity",
      currency: "PLN",
      name: "P",
      price: "100",
    },
  },
  fx: [
    { base: "PLN", quote: "EUR", rate: "0.20", date: "2024-03-01" },
    { base: "PLN", quote: "EUR", rate: "0.20", date: "2024-12-31" },
    { base: "PLN", quote: "EUR", rate: "0.25", date: "2025-12-31" },
  ],
  snapshots: [
    {
      portfolio: "depot",
      date: "2024-03-01",
      netWorth: "1000",
      marketValue: "1000",
      effectiveFlow: "1000",
    },
    { portfolio: "depot", date: "2024-12-31", netWorth: "1000", marketValue: "1000" },
    { portfolio: "depot", date: "2025-12-31", netWorth: "1000", marketValue: "1000" },
  ],
  transactions: [
    {
      portfolio: "depot",
      type: "buy",
      instrument: "p",
      quantity: "10",
      price: "100",
      currency: "PLN",
      at: T("2024-03-01"),
    },
  ],
};

export const yearsFxExpected = {
  netWorthYearStart: { value: "200", date: "2024-12-31" },
  netWorthYearEnd: { value: "250", date: "2025-12-31" },
  gain: "50",
};
