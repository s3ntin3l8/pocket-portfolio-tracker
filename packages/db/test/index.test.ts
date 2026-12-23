import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { schema, users, portfolios, instruments, transactions, documents } from "../src/index.js";

const migrationsFolder = path.resolve(import.meta.dirname, "../drizzle");

let client: PGlite;
let db: ReturnType<typeof drizzle<typeof schema>>;
// Set once the migrate has settled (finished or threw). If beforeAll timed out, the
// migrate is still running: closing the client under it left the worker spinning in
// PGlite's WASM for good, so the close is skipped only in that case.
let settled = false;

describe("@portfolio/db schema", () => {
  beforeAll(async () => {
    client = new PGlite({ extensions: { pg_trgm } });
    db = drizzle(client, { schema });
    try {
      await migrate(db, { migrationsFolder });
    } finally {
      settled = true;
    }
  });

  afterAll(async () => {
    if (settled) await client.close();
  });

  it("applies the migration and round-trips an equity transaction", async () => {
    const [user] = await db
      .insert(users)
      .values({ authSub: "authentik|abc", email: "her@example.com" })
      .returning();
    expect(user.displayCurrency).toBe("IDR"); // default applied

    const [portfolio] = await db
      .insert(portfolios)
      .values({ userId: user.id, name: "Stockbit" })
      .returning();

    const [bbca] = await db
      .insert(instruments)
      .values({
        symbol: "BBCA",
        market: "IDX",
        assetClass: "equity",
        currency: "IDR",
        name: "Bank Central Asia",
      })
      .returning();
    expect(bbca.unit).toBe("shares"); // default applied

    await db.insert(transactions).values({
      portfolioId: portfolio.id,
      instrumentId: bbca.id,
      type: "buy",
      quantity: "100",
      price: "9500",
      currency: "IDR",
      executedAt: new Date(),
      source: "manual",
    });

    const rows = await db
      .select()
      .from(transactions)
      .where(eq(transactions.portfolioId, portfolio.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBe("100");
    expect(rows[0].type).toBe("buy");
  });

  it("supports instrument-less cash movements", async () => {
    const [user] = await db
      .insert(users)
      .values({ authSub: "authentik|cash", email: "cash@example.com" })
      .returning();
    const [portfolio] = await db
      .insert(portfolios)
      .values({ userId: user.id, name: "BCA" })
      .returning();

    const [deposit] = await db
      .insert(transactions)
      .values({
        portfolioId: portfolio.id,
        type: "deposit",
        price: "5000000",
        currency: "IDR",
        executedAt: new Date(),
      })
      .returning();
    expect(deposit.instrumentId).toBeNull();
    expect(deposit.type).toBe("deposit");
  });

  it("rejects duplicate imports via the dedup unique index", async () => {
    const [user] = await db
      .insert(users)
      .values({ authSub: "authentik|dedup", email: "dedup@example.com" })
      .returning();
    const [portfolio] = await db
      .insert(portfolios)
      .values({ userId: user.id, name: "Bibit" })
      .returning();

    const row = {
      portfolioId: portfolio.id,
      type: "buy" as const,
      quantity: "1",
      price: "1000",
      currency: "IDR",
      executedAt: new Date(),
      source: "csv" as const,
      externalId: "row-42",
    };

    await db.insert(transactions).values(row);
    await expect(db.insert(transactions).values(row)).rejects.toThrow();
  });

  it("0112 backfills existing tax reports to annual_tax_report, not receipts", async () => {
    const [user] = await db
      .insert(users)
      .values({ authSub: "authentik|kind", email: "kind@example.com" })
      .returning();
    const rows = await db
      .insert(documents)
      .values(
        ["tax_report", "receipt"].map((category) => ({
          userId: user.id,
          storageKey: `k/${category}`,
          mimeType: "application/pdf",
          category,
        })),
      )
      .returning();
    const file = readdirSync(migrationsFolder).find((f) => f.startsWith("0112_"))!;
    const statements = readFileSync(path.join(migrationsFolder, file), "utf8").split(
      "--> statement-breakpoint",
    );
    await client.query(statements[1]);

    const after = await db.select().from(documents).where(eq(documents.userId, user.id));
    expect(Object.fromEntries(after.map((d) => [d.category, d.kind]))).toEqual({
      tax_report: "annual_tax_report",
      receipt: null,
    });
    expect(rows.map((d) => d.kind)).toEqual([null, null]);
  });

  // Supabase's Data API exposes any public table without RLS to the anon role; see
  // drizzle/0001_enable_rls.sql for why every table enables RLS with no policies.
  it("enables row level security on every public table", async () => {
    const res = await client.query<{ relname: string }>(
      `select c.relname from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
        order by c.relname`,
    );
    expect(res.rows.map((r) => r.relname)).toEqual([]);
  });
});
