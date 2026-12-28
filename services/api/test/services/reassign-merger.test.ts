import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { instruments, portfolios, screenshotImports, transactions, users } from "@portfolio/db";
import { buildApp } from "../../src/app.js";
import { closeDb } from "../../src/db/client.js";
import { reassignTransactions } from "../../src/services/reassign.js";

type App = Awaited<ReturnType<typeof buildApp>>;

describe("reassignTransactions with a merger leg", () => {
  let app: App;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
  });

  async function setup(label: string) {
    const [user] = await app.db
      .insert(users)
      .values({ authSub: label, email: `${label}@example.com` })
      .returning();
    const [from, to] = await app.db
      .insert(portfolios)
      .values(["from", "to"].map((name) => ({ userId: user!.id, name, baseCurrency: "EUR" })))
      .returning();
    const [inst] = await app.db
      .insert(instruments)
      .values({ symbol: label, market: "XETRA", assetClass: "etf", currency: "EUR", name: label })
      .returning();
    const [imp] = await app.db
      .insert(screenshotImports)
      .values({ userId: user!.id, portfolioId: from!.id, status: "confirmed", parser: "csv" })
      .returning();
    const base = {
      portfolioId: from!.id,
      instrumentId: inst!.id,
      importId: imp!.id,
      type: "buy" as const,
      quantity: "1",
      price: "10",
      currency: "EUR",
      executedAt: new Date("2024-02-01T00:00:00.000Z"),
    };
    const [plain, leg] = await app.db
      .insert(transactions)
      .values([base, { ...base, kind: "merger", externalId: `merger:in:${inst!.id}:2024-02-01` }])
      .returning();
    return { from: from!.id, to: to!.id, importId: imp!.id, plain: plain!.id, leg: leg!.id };
  }

  const depotOf = async (id: string) =>
    (await app.db.select().from(transactions).where(eq(transactions.id, id)))[0]!.portfolioId;

  it("moves the other rows, leaves the leg and reports it", async () => {
    const s = await setup("reassign-merger-rows");
    const res = await reassignTransactions(app.db, {
      rowIds: [s.plain, s.leg],
      fromPortfolioId: s.from,
      toPortfolioId: s.to,
    });
    expect(res).toMatchObject({ moved: 1, skippedMergers: 1, skippedLoans: 0 });
    expect(await depotOf(s.plain)).toBe(s.to);
    expect(await depotOf(s.leg)).toBe(s.from);
  });

  it("keeps the import record in the source depot when a leg stays behind", async () => {
    const s = await setup("reassign-merger-import");
    const res = await reassignTransactions(app.db, {
      importId: s.importId,
      toPortfolioId: s.to,
    });
    expect(res).toMatchObject({ moved: 1, skippedMergers: 1 });
    const [imp] = await app.db
      .select()
      .from(screenshotImports)
      .where(eq(screenshotImports.id, s.importId));
    expect(imp!.portfolioId).toBe(s.from);
  });
});
