import type { Ledger } from "../ledger.js";

// Per-depot FSA usage (docs/tax.md "Per-depot FSA usage"): each depot nets only its own bookings
// against only its own allocation, as its bank does; the holder figure nets the merged pots against
// the holder's cap. Tax year 2025, holder cap EUR 1,000, allocated 300 (depot a) + 700 (depot b).
// The ETFs use the default 30% Teilfreistellung, so they count at × 0.7.
//
// depot a (allocation 300):
//   STOCK  buy 10 @ 100 (2025-01-10), sell 10 @ 150 (2025-04-10)
//          realized 10 × (150 − 100) = 500                         -> stock pot   +500
//   FUNDA  buy 10 @ 100 (2024-06-10), still held
//          broker Vorabpauschale, base 100 (2025-01-20): 100 × 0.7 = 70   -> general pot  +70
//          distribution EUR 100 (2025-06-01):          100 × 0.7 = 70   -> general pot  +70
//   pots: stock 500, general 140 -> counts 640
//   used = min(640, 300) = 300; taxable excess = 640 − 300 = 340 (over its allocation)
//
// depot b (allocation 700):
//   FUNDB  buy 10 @ 100 (2025-02-10), sell 10 @ 80 (2025-08-10)
//          realized 10 × (80 − 100) = −200; × 0.7 = −140            -> general pot −140
//   cash interest EUR 100 (2025-09-01), no instrument, no Teilfreistellung -> general pot +100
//   pots: stock 0, general −40 -> counts max(0, 0 − 40) = 0
//   used = 0; taxable excess = 0 (the 40 loss stays at depot b during the year)
//
// holder (merged): stock 500, general 140 − 40 = 100 -> counts 600 <= cap 1,000
//   usedYtd = 600; taxable excess 0.
//
// The gap: Σ depot used = 300 + 0 = 300, holder usedYtd = 600. 600 − 300 = 300
//   = depot a's excess 340 (absorbed by the holder's cap headroom, not by depot b's unused
//     allocation during the year) − depot b's loss 40 (netted only in the merged pots).
export const deTaxDepots: Ledger = {
  name: "de-tax-depots",
  asOf: "2026-02-15T12:00:00.000Z",
  displayCurrency: "EUR",
  holders: { me: { name: "Holder", taxAllowanceAnnual: "1000" } },
  portfolios: {
    a: {
      name: "Depot A",
      baseCurrency: "EUR",
      cashCounted: false,
      holder: "me",
      taxAllowanceAnnual: "300",
    },
    b: {
      name: "Depot B",
      baseCurrency: "EUR",
      cashCounted: false,
      holder: "me",
      taxAllowanceAnnual: "700",
    },
  },
  instruments: {
    stock: {
      symbol: "STOCK",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Stock AG",
      price: "150",
    },
    fundA: {
      symbol: "FUNDA",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
      name: "World ETF",
      price: "110",
    },
    fundB: {
      symbol: "FUNDB",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
      name: "Europe ETF",
      price: "80",
    },
  },
  transactions: [
    {
      portfolio: "a",
      type: "buy",
      instrument: "stock",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: "2025-01-10T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "sell",
      instrument: "stock",
      quantity: "10",
      price: "150",
      currency: "EUR",
      at: "2025-04-10T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "buy",
      instrument: "fundA",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: "2024-06-10T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "tax",
      kind: "vorabpauschale",
      instrument: "fundA",
      vorabBase: "100",
      currency: "EUR",
      at: "2025-01-20T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "dividend",
      instrument: "fundA",
      price: "100",
      currency: "EUR",
      at: "2025-06-01T10:00:00.000Z",
    },
    {
      portfolio: "b",
      type: "buy",
      instrument: "fundB",
      quantity: "10",
      price: "100",
      currency: "EUR",
      at: "2025-02-10T10:00:00.000Z",
    },
    {
      portfolio: "b",
      type: "sell",
      instrument: "fundB",
      quantity: "10",
      price: "80",
      currency: "EUR",
      at: "2025-08-10T10:00:00.000Z",
    },
    {
      portfolio: "b",
      type: "interest",
      price: "100",
      currency: "EUR",
      at: "2025-09-01T10:00:00.000Z",
    },
  ],
};

export const deTaxDepotsExpected = {
  year: 2025,
  holder: {
    stockPot: "500",
    generalPot: "100", // 70 + 70 − 140 + 100
    usedYtd: "600",
    taxableExcess: "0",
  },
  depots: {
    a: {
      allocated: "300.00",
      used: "300.00",
      taxableExcess: "340.00",
      stockPot: "500",
      generalPot: "140",
      vorabAccrued: "70",
    },
    b: {
      allocated: "700.00",
      used: "0.00",
      taxableExcess: "0.00",
      stockPot: "0",
      generalPot: "-40",
    },
  },
  // 600 − (300 + 0): depot a's excess 340 less depot b's loss 40.
  holderMinusDepots: "300",
};
