import type { Ledger } from "../ledger.js";

// Per-year holder tax settings (docs/tax.md "Per-year holder settings"). The holder sets no cap,
// no explicit rate and has church tax off today; only 2024 has its own row: churchTax true.
//
//   2023-06-15  cash interest 2000   (no row: today's church tax = off)
//        allowance: statutory 1000 (from 2023), taxable excess 2000 − 1000 = 1000
//        rate 25% × 1.055 = 0.26375, tax = 1000 × 0.26375 = 263.75
//        church tax came from the holder's current value -> basis "current"
//   2024-06-15  cash interest 2000   (row: church tax on, 9%)
//        allowance: statutory 1000, taxable excess 1000
//        e = 0.25 / (1 + 0.25 × 0.09) = 0.25 / 1.0225 = 0.244498777506…
//        rate = e × (1 + 0.055 + 0.09) = e × 1.145 = 0.279951100… -> "0.279951"
//        tax = 1000 × e × 1.145 = 279.951100… -> 279.95
//        split: Abgeltungsteuer 1000 × e = 244.498… -> 244.50; church tax 244.50 × 0.09 = 22.005
//        -> 22.01; Soli the rest 279.95 − 244.50 − 22.01 = 13.44
//        cap from the statutory table, church tax from the row, nothing from today -> "year"
export const deTaxYearSettings: Ledger = {
  name: "de-tax-year-settings",
  asOf: "2025-02-15T12:00:00.000Z",
  displayCurrency: "EUR",
  holders: { me: { name: "Holder" } },
  portfolios: {
    depot: {
      name: "Depot",
      baseCurrency: "EUR",
      cashCounted: false,
      holder: "me",
      taxAllowanceAnnual: "1000",
    },
  },
  instruments: {},
  transactions: ["2023", "2024"].map((year) => ({
    portfolio: "depot",
    type: "interest",
    price: "2000",
    currency: "EUR",
    at: `${year}-06-15T10:00:00.000Z`,
  })),
};

/** The one year row, written through `PUT /account-holders/:holderId/tax-settings`. */
export const deTaxYearSettingsRow = { taxYear: 2024, churchTax: true };

export const deTaxYearSettingsExpected = {
  y2023: {
    year: 2023,
    allowanceAnnual: "1000.00",
    taxableExcess: "1000",
    taxRate: "0.26375",
    estimatedTax: "263.75",
    holderSettings: "current",
  },
  y2024: {
    year: 2024,
    allowanceAnnual: "1000.00",
    taxableExcess: "1000",
    taxRate: "0.279951",
    estimatedTax: "279.95",
    holderSettings: "year",
    split: {
      abgeltungsteuer: "244.50",
      kirchensteuer: "22.01",
      solidaritaetszuschlag: "13.44",
    },
  },
};
