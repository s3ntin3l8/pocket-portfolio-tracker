import { describe, it, expect } from "vitest";
import { ensureIncomeThisYear } from "../../src/db/seed-demo/current-year-income.js";
import { createDateHelpers } from "../../src/db/seed-demo/helpers.js";
import type { SeedContext } from "../../src/db/seed-demo/context.js";

function run(now: string, incomeDaysAgo: number) {
  const { daysAgo } = createDateHelpers(new Date(now));
  const txRows: SeedContext["txRows"] = [
    {
      portfolioId: "cash",
      type: "coupon",
      quantity: "0",
      price: "1",
      currency: "EUR",
      executedAt: daysAgo(incomeDaysAgo),
    },
  ];
  ensureIncomeThisYear({
    now: new Date(now),
    daysAgo,
    portfolios: { cashPortfolio: { id: "cash" } } as SeedContext["portfolios"],
    txRows,
  });
  return txRows.slice(1);
}

describe("ensureIncomeThisYear", () => {
  it("adds a received payment, not in the future, when the year has none yet", () => {
    const added = run("2027-01-01T00:30:00Z", 30);
    expect(added).toHaveLength(1);
    expect(added[0]!.type).toBe("interest");
    expect(added[0]!.executedAt!.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("leaves the dataset alone when the year already has one", () => {
    expect(run("2026-10-15T10:00:00Z", 30)).toHaveLength(0);
  });
});
