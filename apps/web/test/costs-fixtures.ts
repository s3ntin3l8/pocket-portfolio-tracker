import type { FeesReport } from "@portfolio/api-client";

/** A small fees report in the `GET …/fees` shape (synthetic figures). */
export const totals = (
  o: Partial<Record<"order" | "savingsPlan" | "account" | "financing" | "other" | "total", string>>,
) => ({
  order: "0",
  savingsPlan: "0",
  account: "0",
  financing: "0",
  other: "0",
  total: "0",
  ...o,
});

const traded = { buys: "0", sells: "0", total: "0" };

export const sampleReport = (): FeesReport => ({
  currency: "EUR",
  year: null,
  total: totals({
    order: "17.07",
    savingsPlan: "2.5",
    account: "12",
    financing: "30",
    other: "0.5",
    total: "62.07",
  }),
  traded: { buys: "1900.5", sells: "1308", total: "3208.5" },
  tradingCostShare: "0.006",
  byYear: [
    { year: 2024, ...totals({}), traded, tradingCostShare: null },
    {
      year: 2025,
      ...totals({
        order: "13.02",
        savingsPlan: "2.5",
        account: "12",
        financing: "24",
        other: "0.5",
        total: "52.02",
      }),
      traded: { buys: "1900.5", sells: "1200", total: "3100.5" },
      tradingCostShare: "0.005",
    },
    {
      year: 2026,
      ...totals({ order: "4.05", financing: "6", total: "10.05" }),
      traded: { buys: "0", sells: "108", total: "108" },
      tradingCostShare: "0.0375",
    },
  ],
  byPortfolio: [],
  byInstrument: [
    { instrumentId: null, ...totals({ account: "12", total: "12" }) },
    { instrumentId: "a", ...totals({ order: "2", total: "2" }) },
    { instrumentId: "b", ...totals({ order: "9", total: "9" }) },
  ],
  byCurrency: [],
  notIncluded: ["fund_ongoing_charges"],
  fxMissingCurrencies: [],
});
