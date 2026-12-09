import type { Ledger } from "../ledger.js";

// A financed gold purchase (cicilan, docs/loans.md "What a financed purchase contributes"),
// once in a cash-OUTSIDE depot and once in a cash-INSIDE savings depot. Display and base IDR,
// so no FX. The same contract in both:
//
//   2025-07-01  buy 10 g @ 1,000,000            purchase price 10,000,000
//               loan_drawdown 6,000,000          borrowed → down payment 10,000,000 − 6,000,000 = 4,000,000
//               admin fee leg 50,000             a financing cost
//   2025-08-01, 2025-09-01, 2025-10-01: loan_repayment principal 1,000,000 + margin 100,000
//   quote at asOf (2025-10-15): 1,100,000 / g  → gold 11,000,000, unrealized 1,000,000
//   outstanding principal 6,000,000 − 3 × 1,000,000 = 3,000,000
//   financing costs paid: margin 3 × 100,000 + admin 50,000 = 350,000
//
// CASH OUTSIDE ("gold")
//   value        = gold − outstanding = 11,000,000 − 3,000,000 = 8,000,000
//   contributed  = buy 10,000,000 − drawdown 6,000,000 + admin 50,000 + 3 × 1,100,000
//                = 4,050,000 + 3,300,000 = 7,350,000 (all inflow; nothing withdrawn)
//   value − contributed = 650,000 = gain 1,000,000 − financing 350,000
//   totalReturnPct = (8,000,000 + 0 received − 7,350,000) / 7,350,000 = 650,000 / 7,350,000 = 13/147
//   XIRR flows: 2025-07-01 −10,000,000 + 6,000,000 − 50,000 = −4,050,000; −1,100,000 on each of
//               08-01, 09-01, 10-01; terminal +8,000,000 at asOf.
//
// CASH INSIDE ("savings"): deposit 8,000,000 on 2025-06-20, then the same contract.
//   cash         = 8,000,000 + 6,000,000 − 10,000,000 − 50,000 − 3 × 1,100,000 = 650,000
//   value        = gold + cash − outstanding = 11,000,000 + 650,000 − 3,000,000 = 8,650,000
//   contributed  = deposits − withdrawals = 8,000,000 (the loan legs never cross this boundary)
//   value − contributed = 650,000 = the same gain − financing as cash outside
//   XIRR flows: 2025-06-20 −8,000,000; terminal +8,650,000 at asOf.
//
// AGGREGATE (/networth, boundary "mixed"): value 16,650,000; netContributed 15,350,000;
//   costOfOpen 20,000,000; unrealized 2,000,000.
const T = (iso: string) => `${iso}T10:00:00.000Z`;

function contract(portfolio: string, instrument: string, loan: string) {
  return [
    {
      portfolio,
      type: "buy" as const,
      instrument,
      quantity: "10",
      price: "1000000",
      currency: "IDR",
      loan,
      at: T("2025-07-01"),
    },
    {
      portfolio,
      type: "loan_drawdown" as const,
      price: "6000000",
      currency: "IDR",
      loan,
      at: T("2025-07-01"),
    },
    { portfolio, type: "fee" as const, price: "50000", currency: "IDR", loan, at: T("2025-07-01") },
    ...[1, 2, 3].map((n) => ({
      portfolio,
      type: "loan_repayment" as const,
      price: "1000000",
      fees: "100000",
      currency: "IDR",
      loan,
      installmentN: n,
      at: T(`2025-${String(7 + n).padStart(2, "0")}-01`),
    })),
  ];
}

const loanTerms = {
  purchasePrice: "10000000",
  principal: "6000000",
  marginTotal: "600000",
  tenorMonths: 6,
  startDate: "2025-07-01",
  currency: "IDR",
};

export const financedPurchase: Ledger = {
  name: "financed-purchase",
  asOf: "2025-10-15T12:00:00.000Z",
  displayCurrency: "IDR",
  portfolios: {
    gold: { name: "Gold depot", baseCurrency: "IDR", cashCounted: false },
    savings: { name: "Gold savings", baseCurrency: "IDR", cashCounted: true },
  },
  instruments: {
    g1: {
      symbol: "FP-G1",
      market: "GALERI24",
      assetClass: "gold",
      currency: "IDR",
      name: "Gold 10g (outside)",
      price: "1100000",
    },
    g2: {
      symbol: "FP-G2",
      market: "GALERI24",
      assetClass: "gold",
      currency: "IDR",
      name: "Gold 10g (inside)",
      price: "1100000",
    },
  },
  loans: {
    lo: { portfolio: "gold", instrument: "g1", ...loanTerms },
    li: { portfolio: "savings", instrument: "g2", ...loanTerms },
  },
  transactions: [
    {
      portfolio: "savings",
      type: "deposit",
      price: "8000000",
      currency: "IDR",
      at: T("2025-06-20"),
    },
    ...contract("gold", "g1", "lo"),
    ...contract("savings", "g2", "li"),
  ],
};

export const financedPurchaseExpected = {
  gold: {
    gain: {
      boundary: "outside",
      value: "8000000",
      costOfOpen: "10000000",
      unrealized: "1000000",
      realized: "0",
      income: "0",
      netContributed: "7350000",
    },
    totalContributed: "7350000",
    totalWithdrawn: "0",
    // Per month: July 4,050,000, then 1,100,000 in each of August, September, October.
    series: [
      { month: "2025-07", contributed: "4050000" },
      { month: "2025-08", contributed: "1100000" },
      { month: "2025-09", contributed: "1100000" },
      { month: "2025-10", contributed: "1100000" },
    ],
    totalReturnPct: 13 / 147,
    flows: [
      { date: T("2025-07-01"), amount: -4050000 },
      { date: T("2025-08-01"), amount: -1100000 },
      { date: T("2025-09-01"), amount: -1100000 },
      { date: T("2025-10-01"), amount: -1100000 },
    ],
    terminal: 8000000,
  },
  savings: {
    gain: {
      boundary: "inside",
      value: "8650000",
      costOfOpen: "10000000",
      unrealized: "1000000",
      realized: "0",
      income: "0",
      netContributed: "8000000",
    },
    cash: "650000",
    liabilities: "3000000",
    flows: [{ date: T("2025-06-20"), amount: -8000000 }],
    terminal: 8650000,
  },
  all: {
    boundary: "mixed",
    value: "16650000",
    costOfOpen: "20000000",
    unrealized: "2000000",
    netContributed: "15350000",
  },
};
