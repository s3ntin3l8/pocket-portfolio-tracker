import { describe, it, expect, vi } from "vitest";
import { transactions } from "@portfolio/db";
import { ensureDb, getDb, closeDb } from "../../src/db/client.js";
import { seedDemo } from "../../src/db/seed-demo.js";
import { ensureIncomeThisYear } from "../../src/db/seed-demo/current-year-income.js";
import { createDateHelpers } from "../../src/db/seed-demo/helpers.js";
import type { SeedContext } from "../../src/db/seed-demo/context.js";

function run(now: string, type: "coupon" | "interest", incomeDaysAgo: number) {
  const { daysAgo } = createDateHelpers(new Date(now));
  const txRows: SeedContext["txRows"] = [
    {
      portfolioId: "id",
      type,
      quantity: "0",
      price: "1",
      currency: "EUR",
      executedAt: daysAgo(incomeDaysAgo),
    },
  ];
  ensureIncomeThisYear({
    now: new Date(now),
    daysAgo,
    portfolios: { idPortfolio: { id: "id" } } as SeedContext["portfolios"],
    instruments: { sbr015t2: { id: "bond" } } as SeedContext["instruments"],
    txRows,
  });
  return txRows.slice(1);
}

describe("ensureIncomeThisYear", () => {
  it("adds a coupon, not in the future, when the year has none yet", () => {
    const added = run("2027-01-01T00:30:00Z", "coupon", 30);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ type: "coupon", instrumentId: "bond" });
    expect(added[0]!.executedAt!.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("does not count interest, which the Income timeline never lists", () => {
    expect(run("2027-01-20T10:00:00Z", "interest", 5)).toHaveLength(1);
  });

  it("leaves the dataset alone when the year already has one", () => {
    expect(run("2026-10-15T10:00:00Z", "coupon", 30)).toHaveLength(0);
  });
});

describe("seedDemo in January", () => {
  it("has a received payment the Income timeline lists in the current year", async () => {
    const now = new Date("2027-01-05T10:00:00Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(now);
      await ensureDb();
      await seedDemo(undefined, now);
      const rows = await getDb().select().from(transactions);
      const listed = rows.filter(
        (r) =>
          (r.type === "dividend" || r.type === "coupon") &&
          r.executedAt! >= new Date("2027-01-01T00:00:00Z") &&
          r.executedAt! <= now,
      );
      expect(listed.length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
      await closeDb();
    }
  }, 60_000);
});
