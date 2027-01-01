import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { portfolios, portfolioSnapshots, transactions, users } from "@portfolio/db";
import { MarketDataService } from "@portfolio/market-data";
import { ensureDb, getDb, closeDb } from "../../src/db/client.js";
import { backfillPortfolioHistory } from "../../src/services/backfill.js";

describe("backfillPortfolioHistory after a cash-boundary flip", () => {
  const FIRST_DAY = "2026-02-02";
  let portfolioId: string;

  beforeAll(async () => {
    const db = await ensureDb();
    const [u] = await db
      .insert(users)
      .values({ authSub: "cash-boundary-backfill-user", email: "cash-boundary@example.com" })
      .returning();
    const [pf] = await db
      .insert(portfolios)
      .values({
        userId: u.id,
        name: "Cash boundary test",
        baseCurrency: "IDR",
        cashCounted: true,
      })
      .returning();
    portfolioId = pf.id;
    await db.insert(transactions).values({
      portfolioId,
      type: "deposit",
      quantity: "0",
      price: "1000",
      fees: "0",
      currency: "IDR",
      executedAt: new Date(`${FIRST_DAY}T10:00:00.000Z`),
    });
  });

  afterAll(async () => {
    await closeDb();
  });

  it("rewrites the first snapshot without cash after the flag flips to outside", async () => {
    const db = getDb();
    const svc = new MarketDataService([]);

    // Stored snapshots were written with cash inside the boundary.
    await backfillPortfolioHistory(db, svc, 10_000, portfolioId, { fromDate: FIRST_DAY });
    const before = await db
      .select()
      .from(portfolioSnapshots)
      .where(eq(portfolioSnapshots.portfolioId, portfolioId));
    const firstBefore = before.find((s) => s.date === FIRST_DAY);
    expect(firstBefore, "first-day snapshot must exist").toBeDefined();
    expect(Number(firstBefore!.netWorth)).toBe(1000);

    await db.update(portfolios).set({ cashCounted: false }).where(eq(portfolios.id, portfolioId));
    await backfillPortfolioHistory(db, svc, 10_000, portfolioId, { fromDate: FIRST_DAY });
    const after = await db
      .select()
      .from(portfolioSnapshots)
      .where(eq(portfolioSnapshots.portfolioId, portfolioId));
    const firstAfter = after.find((s) => s.date === FIRST_DAY);
    expect(firstAfter, "first-day snapshot must still exist").toBeDefined();
    expect(Number(firstAfter!.netWorth)).toBe(0);
  });
});
