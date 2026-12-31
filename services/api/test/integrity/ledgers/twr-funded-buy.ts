import type { Ledger } from "../ledger.js";

const dates = Array.from({ length: 7 }, (_, i) => `2026-06-0${i + 1}`);
const fundedDate = "2026-06-03";

// A holds 100,000 throughout. B starts at 10; on June 3 its snapshot records a
// marketValue of 4,995 with an effectiveFlow of 5,000 (a 5,000 buy whose position
// closed slightly lower). The aggregate starts at 100,010 and on June 3 reaches
// 100,000 + 4,995 = 104,995 with flow 5,000, so that day's growth is
// (104,995 − 5,000) / 100,010 = 99,995 / 100,010 and cumulative TWR is
// (104,995 − 5,000 − 100,010) / 100,010 = −15 / 100,010 ≈ −0.014998500149985%.
// All other days have zero gain and no flow, so the percentage stays there.
export const twrFundedBuy: Ledger = {
  name: "twr-funded-buy",
  asOf: "2026-06-07T12:00:00.000Z",
  displayCurrency: "EUR",
  portfolios: {
    large: { name: "Large depot", baseCurrency: "EUR", cashCounted: false },
    small: { name: "Small depot", baseCurrency: "EUR", cashCounted: false },
  },
  instruments: {},
  snapshots: dates.flatMap((date) => {
    const smallValue = date < fundedDate ? "10" : "4995";
    return [
      { portfolio: "large", date, netWorth: "100000", marketValue: "100000" },
      {
        portfolio: "small",
        date,
        netWorth: smallValue,
        marketValue: smallValue,
        effectiveFlow: date === fundedDate ? "5000" : "0",
      },
    ];
  }),
  transactions: [],
};

export const twrFundedBuyExpected = dates.map((date) => ({
  date,
  pct: date < fundedDate ? "0" : "-0.014998500149985",
}));
