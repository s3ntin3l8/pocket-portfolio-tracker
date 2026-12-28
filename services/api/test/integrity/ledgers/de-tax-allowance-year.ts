import type { Ledger } from "../ledger.js";

// The statutory Sparerpauschbetrag follows the tax year when the holder sets no cap
// (§20 Abs. 9 EStG): EUR 801 until 2022, EUR 1,000 from 2023. Default rate 25% × 1.055 = 26.375%.
//
//   2022-06-15  cash interest 1100
//        allowance 801, used 801, taxable excess 1100 − 801 = 299
//        tax = 299 × 0.26375 = 78.86125 -> 78.86
//   2024-06-15  cash interest 1200
//        allowance 1000, used 1000, taxable excess 1200 − 1000 = 200
//        tax = 200 × 0.26375 = 52.75
//
// The depot's allocation (900) only makes the holder appear on the holder routes; the holder
// figures net against the cap, which is also what the distribution reports:
// It lies between the two caps, so the distribution flips with the year:
//   2022: cap 801, 900 > 801: over-allocated, remaining to distribute max(0, 801 − 900) = 0
//   2024: cap 1000, 900 < 1000: not over-allocated, remaining to distribute 1000 − 900 = 100
export const deTaxAllowanceYear: Ledger = {
  name: "de-tax-allowance-year",
  asOf: "2025-02-15T12:00:00.000Z",
  displayCurrency: "EUR",
  holders: { me: { name: "Holder" } },
  portfolios: {
    depot: {
      name: "Depot",
      baseCurrency: "EUR",
      cashCounted: false,
      holder: "me",
      taxAllowanceAnnual: "900",
    },
  },
  instruments: {},
  transactions: [
    {
      portfolio: "depot",
      type: "interest",
      price: "1100",
      currency: "EUR",
      at: "2022-06-15T10:00:00.000Z",
    },
    {
      portfolio: "depot",
      type: "interest",
      price: "1200",
      currency: "EUR",
      at: "2024-06-15T10:00:00.000Z",
    },
  ],
};

export const deTaxAllowanceYearExpected = {
  y2022: {
    year: 2022,
    allowanceAnnual: "801.00",
    taxableExcess: "299",
    estimatedTax: "78.86",
    remainingToDistribute: "0.00",
    overAllocated: true,
  },
  y2024: {
    year: 2024,
    allowanceAnnual: "1000.00",
    taxableExcess: "200",
    estimatedTax: "52.75",
    remainingToDistribute: "100.00",
    overAllocated: false,
  },
};
