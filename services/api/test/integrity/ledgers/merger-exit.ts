import type { Ledger } from "../ledger.js";
import { merger } from "./merger.js";

// The `merger` ledger followed by a full sale of the new fund. Cash outside the boundary.
//
//   FUNDA  buy 10 @ 100 (2025-01-10)                       cost 1,000
//   merger 2025-06-01:  sell 10 FUNDA @ 150 / buy 20 FUNDB @ 75   (basis stepped up to 1,500)
//   FUNDB  sell 20 @ 90 (2025-09-01)                       proceeds 1,800
//
// realized: (1,500 − 1,000) on the merger sale leg + (1,800 − 1,500) on the exit = 800.
// Nothing is held: value, open cost and unrealized are 0.
// net contributed: 1,000 went in and the exit withdraws that same 1,000 — not the 1,500
// stepped-up basis, which would leave −500 with nothing held.
export const mergerExit: Ledger = {
  ...merger,
  name: "merger-exit",
  transactions: [
    ...merger.transactions,
    {
      portfolio: "depot",
      type: "sell",
      instrument: "b",
      quantity: "20",
      price: "90",
      currency: "EUR",
      at: "2025-09-01T10:00:00.000Z",
    },
  ],
};

export const mergerExitExpected = {
  value: "0",
  costOfOpen: "0",
  unrealized: "0",
  realized: "800",
  income: "0",
  netContributed: "0",
};
