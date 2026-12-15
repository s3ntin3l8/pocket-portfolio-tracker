import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { migrationsDir } from "@portfolio/db";

// Runs migration 0108 itself (ADD COLUMN + backfill) over rows created in a known order, so the
// test cannot drift from what ships: holders are numbered per user, depots per holder (the ones
// without a holder together), each by created_at then id.
describe("0108 sort_order backfill", () => {
  it("numbers rows by creation order per user / per holder", async () => {
    const file = migrationSql();
    const db = new PGlite();
    await db.exec(`
      CREATE TABLE account_holders (
        id uuid PRIMARY KEY, user_id uuid NOT NULL, name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE portfolios (
        id uuid PRIMARY KEY, user_id uuid NOT NULL, name text NOT NULL,
        account_holder_id uuid, created_at timestamptz NOT NULL DEFAULT now());
    `);
    const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
    const u1 = id(901);
    const u2 = id(902);
    // u1's holders: created order is H3 (oldest), H1, H2 although their ids sort H1 < H2 < H3.
    await db.exec(`
      INSERT INTO account_holders (id, user_id, name, created_at) VALUES
        ('${id(3)}', '${u1}', 'H3', '2026-01-01'),
        ('${id(1)}', '${u1}', 'H1', '2026-01-02'),
        ('${id(2)}', '${u1}', 'H2', '2026-01-02'),
        ('${id(4)}', '${u2}', 'G1', '2026-03-01');
      INSERT INTO portfolios (id, user_id, name, account_holder_id, created_at) VALUES
        ('${id(11)}', '${u1}', 'p-late', '${id(3)}', '2026-02-02'),
        ('${id(12)}', '${u1}', 'p-early', '${id(3)}', '2026-02-01'),
        ('${id(13)}', '${u1}', 'p-other-holder', '${id(1)}', '2026-02-05'),
        ('${id(14)}', '${u1}', 'loose-b', NULL, '2026-02-04'),
        ('${id(15)}', '${u1}', 'loose-a', NULL, '2026-02-03');
    `);
    for (const stmt of file.split("--> statement-breakpoint").map((s) => s.trim())) {
      if (stmt) await db.exec(stmt);
    }
    const order = async (table: string, ids: number[]) =>
      (
        await db.query<{ id: string; sort_order: number }>(
          `SELECT id, sort_order FROM ${table} ORDER BY id`,
        )
      ).rows
        .filter((r) => ids.map(id).includes(r.id))
        .map((r) => [r.id, r.sort_order]);
    expect(await order("account_holders", [1, 2, 3, 4])).toEqual([
      [id(1), 1],
      [id(2), 2],
      [id(3), 0],
      [id(4), 0],
    ]);
    expect(await order("portfolios", [11, 12, 13, 14, 15])).toEqual([
      [id(11), 1],
      [id(12), 0],
      [id(13), 0],
      [id(14), 1],
      [id(15), 0],
    ]);
    await db.close();
  });
});

function migrationSql(): string {
  return readFileSync(`${migrationsDir}/0108_lowly_nightcrawler.sql`, "utf8");
}
