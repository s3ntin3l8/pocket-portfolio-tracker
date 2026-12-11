import type { TaxYearSummary, TaxYearSummaryEntry } from "@portfolio/api-client";

/** A synthetic German year summary (API-SHAPES "tax year summary"), consistent by construction. */
export function taxSummary(over: Partial<TaxYearSummary> = {}): TaxYearSummary {
  return {
    year: 2025,
    currency: "EUR",
    basis: { holderSettings: "current", partialExemptionRates: "current", fxRate: "today" },
    disposals: {
      stock: {
        gross: { gains: "100.00", losses: "200.00", net: "-100.00" },
        afterPartialExemption: { gains: "100.00", losses: "200.00", net: "-100.00" },
      },
      general: {
        gross: { gains: "200.00", losses: "100.00", net: "100.00" },
        afterPartialExemption: { gains: "140.00", losses: "70.00", net: "70.00" },
      },
    },
    partialExemption: {
      total: "81.00",
      byInstrument: [
        {
          instrumentId: "fund-1",
          rate: "0.3",
          disposals: "60.00",
          income: "15.00",
          vorabpauschale: "0.00",
          total: "75.00",
        },
        {
          instrumentId: "fund-2",
          rate: "0.3",
          disposals: "0.00",
          income: "0.00",
          vorabpauschale: "6.00",
          total: "6.00",
        },
      ],
    },
    income: {
      dividends: "500.00",
      distributions: "50.00",
      interest: "100.00",
      coupons: "40.00",
      totalGross: "690.00",
      totalAfterPartialExemption: "675.00",
    },
    vorabpauschale: {
      booked: "20.00",
      estimated: "16.03",
      credited: "0.00",
      net: "36.03",
      netAfterPartialExemption: "25.22",
    },
    pots: {
      stock: { net: "-100.00", carryForwardApplied: "0.00", used: "0.00" },
      general: { net: "740.22", carryForwardApplied: "12.00", used: "740.22" },
    },
    withheld: {
      kapitalertragsteuer: "34.48",
      solidaritaetszuschlag: "1.90",
      kirchensteuer: "0.00",
      quellensteuer: "50.00",
      notItemised: "68.03",
      total: "154.41",
      transactions: { itemised: 3, notItemised: 3 },
      transactionIds: {
        kapitalertragsteuer: ["k1"],
        solidaritaetszuschlag: ["k1"],
        kirchensteuer: [],
        quellensteuer: ["q1"],
        notItemised: ["n1", "n2", "n3"],
      },
    },
    foreignTax: {
      withheld: "60.00",
      creditableBeforeCap: "50.00",
      credited: "50.00",
      notCreditable: "10.00",
      byCountry: [
        {
          country: "US",
          withheld: "45.00",
          creditableBeforeCap: "40.00",
          credited: "40.00",
          notCreditable: "5.00",
          transactionIds: ["q1"],
        },
        {
          country: null,
          withheld: "15.00",
          creditableBeforeCap: "10.00",
          credited: "10.00",
          notCreditable: "5.00",
          transactionIds: [],
        },
      ],
      bankCredited: { status: "unavailable", reason: "not_in_source_documents" },
    },
    estimatedTax: {
      total: "89.73",
      abgeltungsteuer: "85.06",
      solidaritaetszuschlag: "4.67",
      kirchensteuer: "0.00",
      split: "statutory",
      splitUnavailable: null,
    },
    withheldVsEstimated: {
      germanTaxWithheld: "94.41",
      estimatedTax: "89.73",
      difference: "-4.68",
      includesNotItemised: true,
    },
    filing: {
      capitalIncome: "940.22",
      stockGains: "100.00",
      lossesExcludingStocks: "70.00",
      stockLosses: "200.00",
      allowanceUsed: "740.22",
      kapitalertragsteuer: "34.48",
      solidaritaetszuschlag: "1.90",
      kirchensteuer: "0.00",
      foreignTaxCreditable: "50.00",
    },
    ...over,
  } as TaxYearSummary;
}

export function taxEntry(
  over: {
    id?: string;
    summary?: Partial<TaxYearSummary>;
    rate?: string | null;
    fx?: string[];
  } = {},
): TaxYearSummaryEntry & { regime: "DE" } {
  return {
    regime: "DE",
    holder: {
      id: over.id ?? "h1",
      taxAllowanceAnnual: "1000",
      capitalGainsTaxRate: over.rate ?? null,
      churchTax: false,
      taxResidence: "DE",
    },
    year: 2025,
    currency: "EUR",
    allowanceUsage: {
      usedYtd: "740.22",
      remaining: "259.78",
      allowanceAnnual: "1000.00",
      taxableExcess: "0.00",
      foreignTaxCredit: "0.00",
      estimatedTax: "0.00",
      taxRate: "0.26375",
      currency: "EUR",
    },
    carryForwardApplied: true,
    distribution: {
      currency: "EUR",
      holderAllowanceCap: "1000.00",
      totalAllocated: "1000.00",
      remainingToDistribute: "0.00",
      overAllocated: false,
      depots: [],
    },
    summary: taxSummary(over.summary),
    fxMissingCurrencies: over.fx ?? [],
  } as unknown as TaxYearSummaryEntry & { regime: "DE" };
}
