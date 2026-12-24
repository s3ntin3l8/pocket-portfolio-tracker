import type { Ledger } from "../ledger.js";

// The German year summary (`GET /networth/tax/summary`, docs/tax.md "Year summary") for tax year
// 2025. One holder, one depot, allowance EUR 200, statutory 26.375%. Every amount is EUR except
// the NOK share, which has no rate and is excluded as a whole (never read 1:1).
//
// STOCK POT (equity, no Teilfreistellung)
//   SHA  buy 5 @ 100 (Jan 10), buy 5 @ 180 (Feb 10), sell 10 @ 150 (Mar 10). FIFO legs:
//        5 × (150 − 100) = +250 and 5 × (150 − 180) = −150. ONE sale, result +100 → a gain of
//        100, not a gain of 250 plus a loss of 150. The sell's tax 26.38 is itemised by its
//        document: KapESt 25.00 + Soli 1.38.
//   SHB  buy 10 @ 50, sell 10 @ 30 → −200 (a loss).
//   stock: gains 100, losses 200, net −100 (same after Teilfreistellung).
//
// GENERAL POT
//   ETF  (etf, 30% TF) buy 10 @ 100, sell 10 @ 120 → +200 gross; × 0.7 = 140; exempt 60.
//   BND  (bond, no TF) buy 10 @ 100, sell 10 @ 90 → −100.
//   disposals: gross gains 200, losses 100, net 100; after TF gains 140, losses 100, net 40.
//
// INCOME (gross = net received + tax)
//   SHC  US share dividend: 75 net + 25 tax = 100. Two documents (CSV and PDF) itemise the same
//        tax: Quellensteuer 15, KapESt 9.48, Soli 0.52 — counted ONCE.
//   SHD  CH share dividend: 65 + 35 = 100, Quellensteuer 35 (above the 25% cap).
//   IDS  IDX share dividend: 90 + 10 = 100, no document: the 10 is Indonesian withholding,
//        credited (docs/tax.md "Foreign withholding") and NOT itemised.
//   SHE  DE share dividend: 147.25 + 52.75 = 200, no document: German tax, NOT itemised.
//   ETF  distribution 50 (fund dividend → "distributions"); × 0.7 = 35, exempt 15.
//   BND  coupon 40.  Cash interest 100.
//   dividends 100 + 100 + 100 + 200 = 500; distributions 50; interest 100; coupons 40;
//   total gross 690; after TF 690 − 15 = 675.
//
// VORABPAUSCHALE (deemed received 2 Jan 2025 → tax year 2025)
//   ETF2 broker row with base 20 (booked), its tax debit 5.28 (a `tax` row: not itemised).
//        × 0.7 = 14, exempt 6.
//   ETF3 no broker row for 2024: estimated. Start 2024 close 100 (29 Dec 2023), end 110
//        (31 Dec 2024), Basiszins 2024 2.29%: 100 × 0.0229 × 0.7 = 1.603 per unit, below the
//        increase of 10, held all year: 10 × 1.603 = 16.03. × 0.7 = 11.221, exempt 4.809.
//   booked 20, estimated 16.03, credited 0; net 36.03; after TF 14 + 11.221 = 25.221 → 25.22.
//
// POTS: stock −100; general 40 + 675 + 25.221 = 740.221 (→ 740.22). One-way netting: the stock
//   loss does not touch the general pot. Counted 740.221, allowance 200 → used 200,
//   taxable excess 540.221 (→ 540.22).
//
// FOREIGN TAX (row cap 25% of the taxable gross, TF 0 here: 25 per 100 gross)
//   US 15 withheld → creditable 15. CH 35 → 25 (10 not creditable). ID 10 → 10.
//   withheld 60, creditable 50; year cap = KapESt on the excess 540.221 × 25% = 135.06 > 50
//   → credited 50, not creditable 60 − 50 = 10. By country (credited ∝ creditable, all fits):
//   CH 35/25/25/10, ID 10/10/10/0, US 15/15/15/0.
//
// ESTIMATED TAX: (135.05525 − 50) × 1.055 = 89.73328875 → 89.73.
//   Split from the response's own cents: Abgeltungsteuer 540.22 × 0.25 − 50 = 85.055 → 85.06,
//   Soli the residual 89.73 − 85.06 = 4.67, church tax 0. Sum 89.73.
//
// WITHHELD (one bucket per transaction): itemised SHA 25 + 1.38, SHC 15 + 9.48 + 0.52, SHD 35;
//   not itemised IDS 10, SHE 52.75, ETF2's tax row 5.28.
//   KapESt 25 + 9.48 = 34.48; Soli 1.38 + 0.52 = 1.90; KiSt 0; Quellensteuer 15 + 35 = 50;
//   not itemised 10 + 52.75 + 5.28 = 68.03; total 34.48 + 1.90 + 50 + 68.03 = 154.41.
//   3 transactions itemised, 3 not. German tax withheld: 34.48 + 1.90 + 52.75 + 5.28 = 94.41
//   (the IDS 10 is foreign) → estimated − withheld = 89.73 − 94.41 = −4.68, includes not
//   itemised.
//
// TRANSACTIONS BEHIND EACH BUCKET (`withheld.transactionIds`, `byCountry[].transactionIds`), by
//   instrument and type: KapESt and Soli SHA's sell and SHC's dividend; KiSt none; Quellensteuer
//   SHC's and SHD's dividends; not itemised IDS's and SHE's dividends and ETF2's tax row.
//   CH = SHD's dividend, ID = IDS's, US = SHC's. Already credited by the bank: not derivable.
//
// TEILFREISTELLUNG: ETF 60 + 15 = 75; ETF2 6; ETF3 4.809 → 4.81; total 85.809 → 85.81.
//
// FILING: capital income 100 + 140 + 675 + 25.221 = 940.221 → 940.22; stock gains 100;
//   losses excl. stocks 100; stock losses 200; allowance used 200.
//
// NOK: buy 10 @ 100 NOK and a dividend with Quellensteuer — no NOK rate: excluded, flagged.
const T = (iso: string) => `${iso}T10:00:00.000Z`;

export const deTaxSummary: Ledger = {
  name: "de-tax-summary",
  asOf: "2026-02-15T12:00:00.000Z",
  displayCurrency: "EUR",
  holders: { me: { name: "Holder", taxAllowanceAnnual: "200" } },
  portfolios: {
    depot: {
      name: "Depot",
      baseCurrency: "EUR",
      cashCounted: false,
      holder: "me",
      taxAllowanceAnnual: "200",
    },
  },
  instruments: {
    sha: {
      symbol: "SHA",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Share A",
      price: "150",
      isin: "DE000TYS0001",
    },
    shb: {
      symbol: "SHB",
      market: "NYSE",
      assetClass: "equity",
      currency: "EUR",
      name: "Share B",
      price: "30",
      isin: "US000TYS0002",
    },
    shc: {
      symbol: "SHC",
      market: "NYSE",
      assetClass: "equity",
      currency: "EUR",
      name: "Share C",
      price: "100",
      isin: "US000TYS0003",
    },
    shd: {
      symbol: "SHD",
      market: "SIX",
      assetClass: "equity",
      currency: "EUR",
      name: "Share D",
      price: "100",
      isin: "CH000TYS0004",
    },
    ids: {
      symbol: "IDS",
      market: "IDX",
      assetClass: "equity",
      currency: "EUR",
      name: "Share IDX",
      price: "100",
    },
    she: {
      symbol: "SHE",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Share E",
      price: "100",
      isin: "DE000TYS0005",
    },
    etf: {
      symbol: "ETF",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
      name: "Equity ETF",
      price: "120",
      isin: "IE000TYS0006",
    },
    bnd: {
      symbol: "BND",
      market: "XETRA",
      assetClass: "bond",
      currency: "EUR",
      name: "Bond",
      price: "90",
      isin: "DE000TYS0007",
    },
    etf2: {
      symbol: "ETF2",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
      name: "Equity ETF 2",
      price: "50",
      isin: "IE000TYS0008",
    },
    etf3: {
      symbol: "ETF3",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
      name: "Equity ETF 3",
      price: "110",
      isin: "IE000TYS0009",
    },
    nok: {
      symbol: "NOKS",
      market: "OSE",
      assetClass: "equity",
      currency: "NOK",
      name: "Share NOK",
      price: "100",
      isin: "NO000TYS0010",
    },
  },
  prices: [
    { instrument: "etf3", date: "2023-12-29", close: "100" },
    { instrument: "etf3", date: "2024-12-31", close: "110" },
  ],
  transactions: [
    // Stock pot
    {
      portfolio: "depot",
      type: "buy",
      instrument: "sha",
      quantity: "5",
      price: "100",
      currency: "EUR",
      at: T("2025-01-10"),
    },
    {
      portfolio: "depot",
      type: "buy",
      instrument: "sha",
      quantity: "5",
      price: "180",
      currency: "EUR",
      at: T("2025-02-10"),
    },
    {
      portfolio: "depot",
      type: "sell",
      instrument: "sha",
      quantity: "10",
      price: "150",
      tax: "26.38",
      currency: "EUR",
      at: T("2025-03-10"),
      sources: [
        {
          type: "pdf",
          taxComponents: { kapitalertragsteuer: "25.00", solidaritaetszuschlag: "1.38" },
        },
      ],
    },
    {
      portfolio: "depot",
      type: "buy",
      instrument: "shb",
      quantity: "10",
      price: "50",
      currency: "EUR",
      at: T("2025-01-10"),
    },
    {
      portfolio: "depot",
      type: "sell",
      instrument: "shb",
      quantity: "10",
      price: "30",
      currency: "EUR",
      at: T("2025-04-10"),
    },
    // Dividends
    {
      portfolio: "depot",
      type: "buy",
      instrument: "shc",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: T("2025-01-10"),
    },
    {
      portfolio: "depot",
      type: "dividend",
      instrument: "shc",
      price: "75",
      tax: "25",
      currency: "EUR",
      at: T("2025-06-02"),
      sources: [
        {
          type: "csv",
          taxComponents: {
            quellensteuer: "15",
            kapitalertragsteuer: "9.48",
            solidaritaetszuschlag: "0.52",
          },
        },
        {
          type: "pdf",
          taxComponents: {
            quellensteuer: "15",
            kapitalertragsteuer: "9.48",
            solidaritaetszuschlag: "0.52",
          },
        },
      ],
    },
    {
      portfolio: "depot",
      type: "buy",
      instrument: "shd",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: T("2025-01-10"),
    },
    {
      portfolio: "depot",
      type: "dividend",
      instrument: "shd",
      price: "65",
      tax: "35",
      currency: "EUR",
      at: T("2025-06-03"),
      sources: [{ type: "pdf", taxComponents: { quellensteuer: "35" } }],
    },
    {
      portfolio: "depot",
      type: "buy",
      instrument: "ids",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: T("2025-01-10"),
    },
    {
      portfolio: "depot",
      type: "dividend",
      instrument: "ids",
      price: "90",
      tax: "10",
      currency: "EUR",
      at: T("2025-06-04"),
    },
    {
      portfolio: "depot",
      type: "buy",
      instrument: "she",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: T("2025-01-10"),
    },
    {
      portfolio: "depot",
      type: "dividend",
      instrument: "she",
      price: "147.25",
      tax: "52.75",
      currency: "EUR",
      at: T("2025-06-05"),
    },
    // General pot
    {
      portfolio: "depot",
      type: "buy",
      instrument: "etf",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: T("2025-01-15"),
    },
    {
      portfolio: "depot",
      type: "dividend",
      instrument: "etf",
      price: "50",
      currency: "EUR",
      at: T("2025-05-02"),
    },
    {
      portfolio: "depot",
      type: "sell",
      instrument: "etf",
      quantity: "10",
      price: "120",
      currency: "EUR",
      at: T("2025-06-10"),
    },
    {
      portfolio: "depot",
      type: "buy",
      instrument: "bnd",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: T("2025-01-15"),
    },
    {
      portfolio: "depot",
      type: "coupon",
      instrument: "bnd",
      price: "40",
      currency: "EUR",
      at: T("2025-03-01"),
    },
    {
      portfolio: "depot",
      type: "sell",
      instrument: "bnd",
      quantity: "10",
      price: "90",
      currency: "EUR",
      at: T("2025-07-10"),
    },
    { portfolio: "depot", type: "interest", price: "100", currency: "EUR", at: T("2025-08-01") },
    // Vorabpauschale
    {
      portfolio: "depot",
      type: "buy",
      instrument: "etf2",
      quantity: "10",
      price: "50",
      currency: "EUR",
      at: T("2024-03-01"),
    },
    {
      portfolio: "depot",
      type: "tax",
      kind: "vorabpauschale",
      instrument: "etf2",
      vorabBase: "20",
      price: "5.28",
      currency: "EUR",
      at: "2025-01-02T00:00:00.000Z",
    },
    {
      portfolio: "depot",
      type: "buy",
      instrument: "etf3",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: T("2023-06-01"),
    },
    // No NOK rate: the whole instrument is excluded.
    {
      portfolio: "depot",
      type: "buy",
      instrument: "nok",
      quantity: "10",
      price: "100",
      currency: "NOK",
      at: T("2025-01-10"),
    },
    {
      portfolio: "depot",
      type: "dividend",
      instrument: "nok",
      price: "75",
      tax: "25",
      currency: "NOK",
      at: T("2025-06-06"),
      sources: [{ type: "pdf", taxComponents: { quellensteuer: "25" } }],
    },
  ],
};

export const deTaxSummaryExpected = {
  year: 2025,
  fxMissingCurrencies: ["NOK"],
  disposals: {
    stock: {
      gross: { gains: "100.00", losses: "200.00", net: "-100.00" },
      afterPartialExemption: { gains: "100.00", losses: "200.00", net: "-100.00" },
    },
    general: {
      gross: { gains: "200.00", losses: "100.00", net: "100.00" },
      afterPartialExemption: { gains: "140.00", losses: "100.00", net: "40.00" },
    },
  },
  partialExemption: {
    total: "85.81",
    // keyed by instrument symbol key; disposals / income / vorabpauschale / total
    byInstrument: {
      etf: {
        rate: "0.3",
        disposals: "60.00",
        income: "15.00",
        vorabpauschale: "0.00",
        total: "75.00",
      },
      etf2: {
        rate: "0.3",
        disposals: "0.00",
        income: "0.00",
        vorabpauschale: "6.00",
        total: "6.00",
      },
      etf3: {
        rate: "0.3",
        disposals: "0.00",
        income: "0.00",
        vorabpauschale: "4.81",
        total: "4.81",
      },
    },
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
  pots: { stockNet: "-100.00", generalNet: "740.22" },
  allowanceUsed: "200.00",
  taxableExcess: "540.22",
  withheld: {
    kapitalertragsteuer: "34.48",
    solidaritaetszuschlag: "1.90",
    kirchensteuer: "0.00",
    quellensteuer: "50.00",
    notItemised: "68.03",
    total: "154.41",
    transactions: { itemised: 3, notItemised: 3 },
  },
  foreignTax: {
    withheld: "60.00",
    creditableBeforeCap: "50.00",
    credited: "50.00",
    notCreditable: "10.00",
    byCountry: [
      {
        country: "CH",
        withheld: "35.00",
        creditableBeforeCap: "25.00",
        credited: "25.00",
        notCreditable: "10.00",
      },
      {
        country: "ID",
        withheld: "10.00",
        creditableBeforeCap: "10.00",
        credited: "10.00",
        notCreditable: "0.00",
      },
      {
        country: "US",
        withheld: "15.00",
        creditableBeforeCap: "15.00",
        credited: "15.00",
        notCreditable: "0.00",
      },
    ],
  },
  estimatedTax: {
    total: "89.73",
    abgeltungsteuer: "85.06",
    solidaritaetszuschlag: "4.67",
    kirchensteuer: "0.00",
    split: "statutory",
    splitUnavailable: null,
  },
  withheldIds: {
    kapitalertragsteuer: ["SHA:sell", "SHC:dividend"],
    solidaritaetszuschlag: ["SHA:sell", "SHC:dividend"],
    kirchensteuer: [],
    quellensteuer: ["SHC:dividend", "SHD:dividend"],
    notItemised: ["ETF2:tax", "IDS:dividend", "SHE:dividend"],
  },
  byCountryIds: { CH: ["SHD:dividend"], ID: ["IDS:dividend"], US: ["SHC:dividend"] },
  withheldVsEstimated: {
    germanTaxWithheld: "94.41",
    estimatedTax: "89.73",
    difference: "-4.68",
    includesNotItemised: true,
  },
  filing: {
    capitalIncome: "940.22",
    stockGains: "100.00",
    lossesExcludingStocks: "100.00",
    stockLosses: "200.00",
    allowanceUsed: "200.00",
    kapitalertragsteuer: "34.48",
    solidaritaetszuschlag: "1.90",
    kirchensteuer: "0.00",
    foreignTaxCreditable: "50.00",
  },
};

// Church tax and a holder-specific rate (docs/tax.md "Year summary", estimated tax split).
//   CHURCH: allowance 100, cash interest 1,100 → excess 1,000. Rate with k = 9%:
//     e = 0.25 / 1.0225 = 0.24449877…, × (1 + 0.055 + 0.09) = 0.27995110… → 0.279951 (6 dp).
//     tax = 1,000 × 0.279951 = 279.951 → 279.95.
//     Abgeltungsteuer 279.95 / 1.145 = 244.4978… → 244.50; church tax 244.50 × 0.09 = 22.005
//     → 22.01 (half up); Soli the residual 279.95 − 244.50 − 22.01 = 13.44. Sum 279.95.
//   CUSTOM: allowance 100, interest 1,100, holder rate 30% → tax 300.00, not split (null,
//     "custom_rate").
export const deTaxSummaryRates: Ledger = {
  name: "de-tax-summary-rates",
  asOf: "2026-02-15T12:00:00.000Z",
  displayCurrency: "EUR",
  holders: {
    church: { name: "Church", taxAllowanceAnnual: "100", churchTax: true },
    custom: { name: "Custom", taxAllowanceAnnual: "100", capitalGainsTaxRate: "0.3" },
  },
  portfolios: {
    churchDepot: {
      name: "Church depot",
      baseCurrency: "EUR",
      cashCounted: false,
      holder: "church",
      taxAllowanceAnnual: "100",
    },
    customDepot: {
      name: "Custom depot",
      baseCurrency: "EUR",
      cashCounted: false,
      holder: "custom",
      taxAllowanceAnnual: "100",
    },
  },
  instruments: {},
  transactions: [
    {
      portfolio: "churchDepot",
      type: "interest",
      price: "1100",
      currency: "EUR",
      at: T("2025-05-01"),
    },
    {
      portfolio: "customDepot",
      type: "interest",
      price: "1100",
      currency: "EUR",
      at: T("2025-05-01"),
    },
  ],
};

export const deTaxSummaryRatesExpected = {
  year: 2025,
  church: {
    taxRate: "0.279951",
    estimatedTax: {
      total: "279.95",
      abgeltungsteuer: "244.50",
      solidaritaetszuschlag: "13.44",
      kirchensteuer: "22.01",
      split: "church_tax",
      splitUnavailable: null,
    },
  },
  custom: {
    taxRate: "0.3",
    estimatedTax: {
      total: "300.00",
      abgeltungsteuer: null,
      solidaritaetszuschlag: null,
      kirchensteuer: null,
      split: null,
      splitUnavailable: "custom_rate",
    },
  },
};

// Church tax with a foreign credit (docs/tax.md "Foreign withholding"): no explicit rate, k = 9%,
// allowance 100. One CH dividend: 700 net + 400 tax = 1,100 gross, itemised as Quellensteuer 100.
//   Taxable excess 1,100 − 100 = 1,000. Creditable min(100, 25% × 1,100 = 275) = 100.
//   e = 0.25 / 1.0225 = 0.24449877…; KapESt 1,000 × e = 244.4988 ≥ 100, so 100 is credited and
//   144.4988 remains. × (1 + 0.055 + 0.09) = 165.4511 → 165.45.
//   Split: Abgeltungsteuer 144.50; church tax 144.50 × 0.09 = 13.005 → 13.01 (half up); Soli the
//   residual 165.45 − 144.50 − 13.01 = 7.94.
export const deTaxChurchCredit: Ledger = {
  name: "de-tax-summary-church-credit",
  asOf: "2026-02-15T12:00:00.000Z",
  displayCurrency: "EUR",
  holders: { church: { name: "Church", taxAllowanceAnnual: "100", churchTax: true } },
  portfolios: {
    depot: {
      name: "Church depot",
      baseCurrency: "EUR",
      cashCounted: false,
      holder: "church",
      taxAllowanceAnnual: "100",
    },
  },
  instruments: {
    chf: {
      symbol: "CHS",
      market: "SIX",
      assetClass: "equity",
      currency: "EUR",
      name: "Share CH",
      price: "100",
      isin: "CH000TYS0011",
    },
  },
  transactions: [
    {
      portfolio: "depot",
      type: "buy",
      instrument: "chf",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: T("2025-01-10"),
    },
    {
      portfolio: "depot",
      type: "dividend",
      instrument: "chf",
      price: "700",
      tax: "400",
      currency: "EUR",
      at: T("2025-06-03"),
      sources: [{ type: "pdf", taxComponents: { quellensteuer: "100" } }],
    },
  ],
};

export const deTaxChurchCreditExpected = {
  year: 2025,
  taxRate: "0.279951",
  taxableExcess: "1000.00",
  foreignTaxCredit: "100.00",
  estimatedTax: {
    total: "165.45",
    abgeltungsteuer: "144.50",
    solidaritaetszuschlag: "7.94",
    kirchensteuer: "13.01",
    split: "church_tax",
    splitUnavailable: null,
  },
};
