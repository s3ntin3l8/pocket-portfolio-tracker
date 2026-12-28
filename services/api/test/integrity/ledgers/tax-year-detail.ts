import type { Ledger } from "../ledger.js";

// The rows behind the German Tax page (`/tax/detail`, docs/tax.md "Year detail"), tax year 2025:
// one holder, two EUR depots.
//
//   FUND (ETF, default Teilfreistellung 30%), depot A:
//        buy 4 @ 100 (2025-01-10), buy 6 @ 110 (2025-02-10), sell 5 then 5 @ 150 on 2025-05-10.
//        FIFO: the first sale takes 4 @ 100 + 1 @ 110, the second 5 @ 110. One row, one lot
//        per consumed slice: (4: cost 400, proceeds 600, gain 200), (1: 110, 150, 40),
//        (5: 550, 750, 200).
//        quantity 10, cost 1,060, proceeds 1,500, gain 440; after 30%: 440 × 0.7 = 308.
//        average buy 1,060 / 10 = 106, sell 1,500 / 10 = 150.
//   DIV  (equity, held in A): dividend 10 units × 2.50 (2025-06-01), fees 1, tax 6
//        net = 25 − 1 = 24, gross = 24 + 6 = 30.
//   cash interest 10.005 at each depot (2025-12-30): one row per depot, 10.01 each, but the
//        currency total rounds the merged 20.01 once.
//        A second interest row in A is a draft (99) and counts nowhere.
//   totals EUR: gross 30 + 20.01 = 50.01, tax 6, net 24 + 20.01 = 44.01.
export const taxYearDetailLedger: Ledger = {
  name: "tax-year-detail",
  asOf: "2026-02-15T12:00:00.000Z",
  displayCurrency: "EUR",
  holders: { me: { name: "Holder", taxAllowanceAnnual: "1000" } },
  portfolios: {
    a: {
      name: "Depot A",
      baseCurrency: "EUR",
      cashCounted: false,
      holder: "me",
      taxAllowanceAnnual: "600",
    },
    b: {
      name: "Depot B",
      baseCurrency: "EUR",
      cashCounted: true,
      holder: "me",
      taxAllowanceAnnual: "400",
    },
  },
  instruments: {
    fund: {
      symbol: "FUND",
      market: "XETRA",
      assetClass: "etf",
      currency: "EUR",
      name: "World ETF",
      price: "150",
    },
    div: {
      symbol: "DIV",
      market: "XETRA",
      assetClass: "equity",
      currency: "EUR",
      name: "Dividend AG",
      price: "50",
    },
  },
  transactions: [
    {
      portfolio: "a",
      type: "buy",
      instrument: "fund",
      quantity: "4",
      price: "100",
      currency: "EUR",
      at: "2025-01-10T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "buy",
      instrument: "fund",
      quantity: "6",
      price: "110",
      currency: "EUR",
      at: "2025-02-10T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "sell",
      instrument: "fund",
      quantity: "5",
      price: "150",
      currency: "EUR",
      at: "2025-05-10T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "sell",
      instrument: "fund",
      quantity: "5",
      price: "150",
      currency: "EUR",
      at: "2025-05-10T11:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "buy",
      instrument: "div",
      quantity: "10",
      price: "50",
      currency: "EUR",
      at: "2025-02-01T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "dividend",
      instrument: "div",
      quantity: "10",
      price: "2.50",
      fees: "1",
      tax: "6",
      currency: "EUR",
      at: "2025-06-01T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "interest",
      price: "10.005",
      currency: "EUR",
      at: "2025-12-30T10:00:00.000Z",
    },
    {
      portfolio: "b",
      type: "interest",
      price: "10.005",
      currency: "EUR",
      at: "2025-12-30T10:00:00.000Z",
    },
    {
      portfolio: "a",
      type: "interest",
      price: "99",
      currency: "EUR",
      status: "draft",
      at: "2025-12-30T11:00:00.000Z",
    },
  ],
};

export const taxYearDetailExpected = {
  year: 2025,
  disposal: {
    symbol: "TAX-YEAR-DETAIL:FUND",
    when: "2025-05-10",
    quantity: "10",
    cost: "1060.00",
    proceeds: "1500.00",
    gain: "440.00",
    tfRate: "0.3",
    gainAdjusted: "308.00",
    avgBuyPrice: "106",
    sellPrice: "150",
  },
  // [quantity, proceeds, gain] per lot, oldest acquisition first.
  lots: [
    ["4", "600", "200"],
    ["1", "150", "40"],
    ["5", "750", "200"],
  ],
  dividend: {
    symbol: "TAX-YEAR-DETAIL:DIV",
    currency: "EUR",
    gross: "30.00",
    tax: "6.00",
    net: "24.00",
  },
  cashRow: {
    symbol: "interest",
    cashType: "interest",
    currency: "EUR",
    gross: "10.01",
    tax: "0.00",
    net: "10.01",
  },
  totals: [{ currency: "EUR", gross: "50.01", tax: "6.00", net: "44.01" }],
};
