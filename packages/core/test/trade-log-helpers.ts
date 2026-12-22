import { computeTrades, type CoreTransaction, type ComputeTradesInput } from "../src/index.js";

export const INST = "inst-1";

export function tx(p: Partial<CoreTransaction>): CoreTransaction {
  return {
    instrumentId: INST,
    type: "buy",
    quantity: "0",
    price: "0",
    fees: "0",
    currency: "EUR",
    executedAt: new Date("2021-01-01"),
    ...p,
  };
}

export function run(txns: CoreTransaction[], opts: Partial<ComputeTradesInput> = {}) {
  return computeTrades({
    transactions: txns,
    prices: { [INST]: { price: "100", currency: "EUR" } },
    instruments: { [INST]: { assetClass: "gold" } },
    displayCurrency: "EUR",
    now: new Date("2024-01-01"),
    ...opts,
  });
}
