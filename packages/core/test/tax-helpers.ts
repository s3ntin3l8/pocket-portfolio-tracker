import type { TradeLog } from "../src/tax.js";

// ---------------------------------------------------------------------------
// Helpers to build minimal TradeLog fixtures
// ---------------------------------------------------------------------------
export function makeTradeLog(overrides: Partial<TradeLog> = {}): TradeLog {
  return {
    displayCurrency: "EUR",
    method: "fifo",
    trades: [],
    totalRealized: "0",
    totalDividends: "0",
    totalReturn: "0",
    winRate: null,
    realizedByYear: [],
    dividendsByYear: [],
    bonusesByYear: [],
    ...overrides,
  };
}
