import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import {
  portfolios,
  screenshotImports,
  transactionSources,
  transactions,
  users,
} from "@portfolio/db";
import type { ParsedTransaction } from "@portfolio/schema";
import { ensureDb, getDb, closeDb } from "../../src/db/client.js";
import { materializeDrafts } from "../../src/services/materialize-drafts/write.js";

const DEPOSIT: ParsedTransaction = {
  action: "deposit",
  quantity: "0",
  price: "100",
  fees: "0",
  currency: "USD",
  executedAt: new Date("2026-03-01T00:00:00.000Z"),
  externalId: "ibkr:dup:deposit",
  confidence: 1,
};

async function seed(tag: string) {
  const db = getDb();
  const [user] = await db
    .insert(users)
    .values({ authSub: `mat-discard-${tag}`, email: `${tag}@mat.test` })
    .returning();
  const [portfolio] = await db
    .insert(portfolios)
    .values({ userId: user.id, name: tag, baseCurrency: "USD", cashCounted: false })
    .returning();
  const [anchor] = await db
    .insert(screenshotImports)
    .values({
      userId: user.id,
      portfolioId: portfolio.id,
      parser: "ibkr",
      status: "draft",
      parsedJson: { drafts: [], errors: [] },
    })
    .returning();
  return { db, portfolio, anchor };
}

const syncMaterialize = (db: ReturnType<typeof getDb>, portfolioId: string, importId: string) =>
  materializeDrafts(
    { db },
    {
      drafts: [DEPOSIT],
      targetPortfolioId: portfolioId,
      source: "ibkr",
      importId,
      status: "draft",
      isEu: true,
      mode: "sync",
      discardImportIfUnused: true,
    },
  );

describe("materializeDrafts — discardImportIfUnused keeps a referenced import", () => {
  beforeAll(async () => {
    await ensureDb();
  });

  afterAll(async () => {
    await closeDb();
  });

  it("keeps the import when a transaction still points at it", async () => {
    const { db, portfolio, anchor } = await seed("tx-ref");
    // Same (portfolioId, source, externalId): the draft's insert conflicts and writes nothing.
    await db.insert(transactions).values({
      portfolioId: portfolio.id,
      type: "deposit",
      quantity: "0",
      price: "100",
      currency: "USD",
      executedAt: new Date("2026-03-01T00:00:00.000Z"),
      source: "ibkr",
      externalId: DEPOSIT.externalId!,
      importId: anchor.id,
      status: "draft",
    });

    const result = await syncMaterialize(db, portfolio.id, anchor.id);
    expect(result).toMatchObject({ kind: "ok", importId: anchor.id, written: [], enriched: 0 });
    expect(
      await db.select().from(screenshotImports).where(eq(screenshotImports.id, anchor.id)),
    ).toHaveLength(1);
  });

  it("keeps the import when a transaction source still points at it", async () => {
    const { db, portfolio, anchor } = await seed("source-ref");
    const [existing] = await db
      .insert(transactions)
      .values({
        portfolioId: portfolio.id,
        type: "deposit",
        quantity: "0",
        price: "100",
        currency: "USD",
        executedAt: new Date("2026-03-01T00:00:00.000Z"),
        source: "ibkr",
        externalId: DEPOSIT.externalId!,
        status: "draft",
      })
      .returning();
    await db.insert(transactionSources).values({
      transactionId: existing.id,
      sourceType: "ibkr",
      importId: anchor.id,
    });

    const result = await syncMaterialize(db, portfolio.id, anchor.id);
    expect(result).toMatchObject({ kind: "ok", importId: anchor.id, written: [], enriched: 0 });
    expect(
      await db.select().from(screenshotImports).where(eq(screenshotImports.id, anchor.id)),
    ).toHaveLength(1);
  });
});
