import type { AllocationBreakdown } from "@portfolio/api-client";

/** A small generic allocation for the Insights box tests. */
export const ALLOCATION: AllocationBreakdown = {
  byAssetClass: [
    { key: "etf", value: "6000", pct: 60 },
    { key: "equity", value: "3000", pct: 30 },
    { key: "cash", value: "1000", pct: 10 },
  ],
  byCurrency: [
    { key: "EUR", value: "7000", pct: 70 },
    { key: "USD", value: "3000", pct: 30 },
  ],
  byRegion: [
    { key: "europe", value: "5000", pct: 50 },
    { key: "north_america", value: "4000", pct: 40 },
    { key: "asia", value: "0", pct: 0 },
  ],
  byCountry: [{ key: "DE", value: "10000", pct: 100 }],
  bySector: [],
  byIndustry: [],
  topHoldings: [],
  concentration: { hhi: 2500, top1Pct: 35.5, top5Pct: 90, label: "moderate" },
};
