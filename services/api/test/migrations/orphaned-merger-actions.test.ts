import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { migrationsDir } from "@portfolio/db";

const sql = readFileSync(`${migrationsDir}/0115_delete_orphaned_merger_actions.sql`, "utf8");

const P1 = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const P2 = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const OLD = "11111111-1111-1111-1111-111111111111";
const NEW = "22222222-2222-2222-2222-222222222222";

describe("0115 delete orphaned depot-scoped merger actions", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      SET TIME ZONE 'Asia/Jakarta';
      CREATE TABLE corporate_actions (
        label text NOT NULL,
        portfolio_id uuid,
        type text NOT NULL,
        instrument_id uuid NOT NULL,
        target_instrument_id uuid,
        ex_date date NOT NULL
      );
      CREATE TABLE transactions (
        portfolio_id uuid NOT NULL,
        instrument_id uuid,
        kind text,
        executed_at timestamptz NOT NULL
      );
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  it("deletes only rows with no leg left in their depot on the UTC ex-date", async () => {
    const ca = (label: string, pf: string | null, date: string, type = "merger") =>
      db.query("INSERT INTO corporate_actions VALUES ($1, $2, $3, $4, $5, $6)", [
        label,
        pf,
        type,
        OLD,
        NEW,
        date,
      ]);
    const leg = (pf: string, instrument: string, at: string, kind: string | null = "merger") =>
      db.query("INSERT INTO transactions VALUES ($1, $2, $3, $4)", [pf, instrument, kind, at]);

    await ca("global", null, "2024-01-01");
    await ca("other-type", P1, "2024-01-01", "split");
    await ca("orphan", P1, "2024-01-01");
    await ca("out-leg", P1, "2024-02-01");
    // 23:30 UTC is already the next day in the session's time zone.
    await leg(P1, OLD, "2024-02-01T23:30:00Z");
    await ca("in-leg", P1, "2024-03-01");
    await leg(P1, NEW, "2024-03-01T00:00:00Z");
    await ca("other-depot-leg", P1, "2024-04-01");
    await leg(P2, OLD, "2024-04-01T00:00:00Z");
    await ca("re-dated-leg", P1, "2024-05-01");
    await leg(P1, OLD, "2024-05-02T00:00:00Z");
    await ca("not-a-merger-row", P1, "2024-06-01");
    await leg(P1, OLD, "2024-06-01T00:00:00Z", null);

    await db.exec(sql);
    await db.exec(sql);

    const { rows } = await db.query<{ label: string }>(
      "SELECT label FROM corporate_actions ORDER BY label",
    );
    expect(rows.map((r) => r.label)).toEqual(["global", "in-leg", "other-type", "out-leg"]);
  });
});
