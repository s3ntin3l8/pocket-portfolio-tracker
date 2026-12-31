import type { Ledger } from "../ledger.js";

// Per-year depot FSA allocation (docs/tax.md "Per-depot FSA usage"): a depot allocated 600
// today and 1,000 for 2023, with 700 EUR of fully taxable cash interest in each of 2023 and
// 2024. The 2023 row is written through the route in the golden test.
//
// Today's allocation (`portfolios.taxAllowanceAnnual`) = 600; 2023 row = 1,000. 2024 has no
// row, so it falls back to today's 600.
// Cash interest has no Teilfreistellung, and there is no loss carry-forward, so each year's
// whole 700 lands in the general pot:
//
//   2023: general pot 700; allocation 1,000 (the year row)
//         used = min(700, 1,000) = 700; taxable excess = max(0, 700 − 1,000) = 0
//         allowanceAnnual = 1,000.00; holderDistribution totalAllocated = 1,000.00
//   2024: general pot 700; allocation 600 (no row → today's value)
//         used = min(700, 600) = 600; taxable excess = 700 − 600 = 100
//         allowanceAnnual = 600.00; holderDistribution totalAllocated = 600.00
//   year-less: the request resolves the current year (2025), which has no row → 600.
//
// The holder cap is 1,000 (statutory from 2023, and set on the holder), so 2023 is allocated
// in full (remaining 0.00) and 2024 leaves 400.00 unallocated.
export const deTaxDepotAllocationYear: Ledger = {
  name: "de-tax-depot-allocation-year",
  asOf: "2025-06-30T12:00:00.000Z",
  displayCurrency: "EUR",
  holders: { me: { name: "Holder", taxAllowanceAnnual: "1000" } },
  portfolios: {
    depot: {
      name: "Depot",
      baseCurrency: "EUR",
      cashCounted: false,
      holder: "me",
      taxAllowanceAnnual: "600",
    },
  },
  instruments: {},
  transactions: ["2023", "2024"].map((year) => ({
    portfolio: "depot",
    type: "interest" as const,
    price: "700",
    currency: "EUR",
    at: `${year}-06-15T10:00:00.000Z`,
  })),
};

/** The 2023 row, written through `PUT /portfolios/:id/tax-allocation`. */
export const deTaxDepotAllocationRow = { taxYear: 2023, taxAllowanceAnnual: "1000" };

export const deTaxDepotAllocationYearExpected = {
  y2023: {
    year: 2023,
    allowanceAnnual: "1000.00",
    used: "700.00",
    taxableExcess: "0.00",
    totalAllocated: "1000.00",
    remainingToDistribute: "0.00",
  },
  y2024: {
    year: 2024,
    allowanceAnnual: "600.00",
    used: "600.00",
    taxableExcess: "100.00",
    totalAllocated: "600.00",
    remainingToDistribute: "400.00",
  },
};
