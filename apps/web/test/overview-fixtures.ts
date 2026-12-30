import type { FeeTotals, YearLedger, YearLedgerRow } from "@portfolio/api-client";

/** Synthetic year-ledger rows (docs/years.md example shape), oldest first. */
export const fees = (o: Partial<FeeTotals> = {}): FeeTotals => ({
  order: "0",
  savingsPlan: "0",
  account: "0",
  financing: "0",
  other: "0",
  total: "0",
  ...o,
});

export const row = (year: number, o: Partial<YearLedgerRow> = {}): YearLedgerRow => ({
  year,
  ytd: false,
  netContributed: "1000",
  income: {
    net: "40",
    taxWithheld: "10",
    gross: "50",
    payments: 1,
    cashInterest: "0",
    expectedRestOfYear: null,
  },
  realizedGains: "0",
  fees: fees(),
  tax: { estimated: "10.55", allowanceUsed: "50.00", unavailable: null, partial: false },
  netWorthYearEnd: { value: "1100", date: `${year}-12-31` },
  netWorthYearStart: null,
  gain: null,
  twr: "0.1",
  xirr: "0.11",
  ...o,
});

export const sampleLedger = (): YearLedger => ({
  currency: "EUR",
  regime: "DE",
  years: [
    row(2024),
    row(2025, {
      netContributed: "-500",
      income: {
        net: "47",
        taxWithheld: "3",
        gross: "50",
        payments: 2,
        cashInterest: "30",
        expectedRestOfYear: null,
      },
      realizedGains: "250",
      fees: fees({ account: "5", order: "2.5", total: "7.5" }),
      tax: { estimated: "71.21", allowanceUsed: "1000.00", unavailable: null, partial: true },
      netWorthYearEnd: { value: "800", date: "2025-12-31" },
      netWorthYearStart: { value: "1100", date: "2024-12-31" },
      gain: "200",
      twr: "0.4545",
      xirr: "-0.05",
    }),
    row(2026, {
      ytd: true,
      netContributed: "100",
      income: {
        net: "0",
        taxWithheld: "0",
        gross: "0",
        payments: 0,
        cashInterest: "0",
        expectedRestOfYear: "0",
      },
      realizedGains: "-20",
      tax: { estimated: "0.00", allowanceUsed: "0.00", unavailable: null, partial: false },
      netWorthYearEnd: { value: "950", date: "2026-03-14" },
      netWorthYearStart: { value: "800", date: "2025-12-31" },
      gain: "50",
      twr: "0.0555",
      xirr: null,
    }),
  ],
  basis: { costBasisMode: "purchase_price", realizedMethod: "average", currentSettings: true },
  fxMissingCurrencies: [],
});
