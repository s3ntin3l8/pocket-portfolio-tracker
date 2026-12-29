import type { Ledger, LedgerTx } from "../ledger.js";

const currency = "IDR";
const depot = { name: "Financed gold", baseCurrency: currency, cashCounted: false };
const gold = {
  market: "GALERI24",
  assetClass: "gold" as const,
  currency,
  name: "Gold",
  price: "1200",
};
const terms = {
  purchasePrice: "10000",
  principal: "6000",
  marginTotal: "400",
  tenorMonths: 2,
  startDate: "2025-07-01",
  currency,
};

function financedSale(portfolio: string, full: boolean): LedgerTx[] {
  const row = { portfolio, currency };
  const financing = { ...row, loan: portfolio };
  const contractAt = `${terms.startDate}T00:00:00Z`;
  const sale = {
    ...row,
    type: "sell" as const,
    instrument: portfolio,
    quantity: "5",
    price: "1200",
  };
  return [
    // Contract imports give these legs the same timestamp. Insert the fee first
    // to exercise a ledger read that returns it before the buy.
    { ...financing, type: "fee", price: "100", at: contractAt },
    { ...financing, type: "loan_drawdown", price: "6000", at: contractAt },
    {
      ...financing,
      type: "buy",
      instrument: portfolio,
      quantity: "10",
      price: "1000",
      at: contractAt,
    },
    {
      ...financing,
      type: "loan_repayment",
      price: "3000",
      fees: "200",
      installmentN: 1,
      at: "2025-08-01T10:00:00Z",
    },
    { ...sale, at: "2025-08-15T10:00:00Z" },
    ...(full
      ? [
          {
            ...financing,
            type: "loan_repayment" as const,
            price: "3000",
            fees: "200",
            installmentN: 2,
            at: "2025-09-01T10:00:00Z",
          },
          { ...sale, at: "2025-09-15T10:00:00Z" },
        ]
      : []),
  ];
}

export const financedSaleLedger: Ledger = {
  name: "financed-sale",
  asOf: "2025-09-16T12:00:00Z",
  displayCurrency: currency,
  portfolios: { half: depot, full: depot },
  instruments: {
    half: { ...gold, symbol: "HALF" },
    full: { ...gold, symbol: "FULL" },
  },
  loans: {
    half: { portfolio: "half", instrument: "half", ...terms },
    full: { portfolio: "full", instrument: "full", ...terms },
  },
  transactions: [...financedSale("half", false), ...financedSale("full", true)],
};

export const financedSaleExpected = {
  // First sale releases half of 100 admin + 200 margin = 150 financing. Each
  // half has basis 5,000 + 150 and proceeds or market value 6,000.
  half: { cost: "5150", realized: "850", unrealized: "850", invested: "10300" },
  // Second installment adds 200 to the remaining 150. The second sale realizes
  // 6,000 − (5,000 + 350) = 650. Total realized is 850 + 650 with no open basis.
  full: { cost: "0", realized: "1500", unrealized: "0", invested: "10500" },
} as const;
