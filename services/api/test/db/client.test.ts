import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { migrationsDir } from "@portfolio/db";
import {
  initDb,
  warmPool,
  addsEnumValue,
  closeDb,
  explainPgliteOpenFailure,
  pgliteEngineMajor,
} from "../../src/db/client.js";

describe("initDb / closeDb lifecycle", () => {
  it("closes cleanly after initDb without running any queries", async () => {
    // Regression test for PGlite >=0.5.10 deadlock: initDb without subsequent
    // queries must be fully settled so a subsequent closeDb does not deadlock
    // against PGlite's internal #queryMutex.
    await initDb();
    await expect(closeDb()).resolves.toBeUndefined();
  });
});

describe("a PGlite data directory from another Postgres major", () => {
  const tmp = () => mkdtempSync(path.join(os.tmpdir(), "pglite-major-"));

  it("explains the mismatch, naming both majors and the way out", () => {
    const dir = tmp();
    try {
      writeFileSync(path.join(dir, "PG_VERSION"), "18\n");
      const cause = new Error("PGlite failed to initialize properly");
      const err = explainPgliteOpenFailure(dir, "19", cause);
      expect(err?.message).toMatch(/created by PostgreSQL 18.*runs PostgreSQL 19/);
      expect(err?.message).toMatch(/make dev-reset && make dev-setup/);
      expect(err?.cause).toBe(cause);
      // The absolute path, and PGlite's `file://` form is read from the same directory.
      expect(err?.message).toContain(path.resolve(dir));
      expect(explainPgliteOpenFailure(`file://${dir}`, "19", cause)?.message).toMatch(
        /PostgreSQL 18/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("adds nothing for a matching major, or a directory without PG_VERSION", () => {
    const dir = tmp();
    try {
      expect(explainPgliteOpenFailure(dir, "19", new Error("x"))).toBeNull();
      writeFileSync(path.join(dir, "PG_VERSION"), "19\n");
      expect(explainPgliteOpenFailure(dir, "19", new Error("x"))).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("probes the engine major, and reports none when the probe fails or answers nonsense", async () => {
    const fake = (query: () => Promise<unknown>) => {
      let closed = 0;
      class FakePGlite {
        query = query;
        close = async () => {
          closed++;
        };
      }
      return {
        PGlite: FakePGlite as unknown as Parameters<typeof pgliteEngineMajor>[0],
        closed: () => closed,
      };
    };
    const ok = fake(async () => ({ rows: [{ server_version_num: "190000" }] }));
    expect(await pgliteEngineMajor(ok.PGlite)).toBe("19");
    expect(ok.closed()).toBe(1);

    const rejects = fake(async () => {
      throw new Error("wasm trap");
    });
    expect(await pgliteEngineMajor(rejects.PGlite)).toBeNull();
    expect(rejects.closed()).toBe(1);

    const nonsense = fake(async () => ({ rows: [{ server_version_num: "abc" }] }));
    expect(await pgliteEngineMajor(nonsense.PGlite)).toBeNull();
  });

  it("initDb fails with that explanation instead of PGlite's bare init error", async () => {
    await closeDb();
    const dir = tmp();
    const dataDir = path.join(dir, "db");
    mkdirSync(dataDir);
    writeFileSync(path.join(dataDir, "PG_VERSION"), "18\n");
    try {
      await expect(initDb(`pglite://${dataDir}`)).rejects.toThrow(
        /created by PostgreSQL 18, but this PGlite runs PostgreSQL \d+/,
      );
    } finally {
      await closeDb();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("warmPool", () => {
  it("is a no-op under PGlite (no real pool to warm) and never throws", async () => {
    // Tests always run against embedded PGlite (see usePglite()), so `sql` is never
    // set — warmPool must resolve immediately instead of erroring on a null client.
    await initDb();
    await expect(warmPool()).resolves.toBeUndefined();
    await expect(warmPool(1)).resolves.toBeUndefined();
  });
});

describe("addsEnumValue", () => {
  it("matches ALTER TYPE ... ADD VALUE statements, case-insensitively, across whitespace", () => {
    expect(addsEnumValue(`ALTER TYPE "public"."transaction_source" ADD VALUE 'pdf';`)).toBe(true);
    expect(addsEnumValue(`alter type "x" add\n  value 'y';`)).toBe(true);
  });

  it("does not match ordinary DDL/DML statements", () => {
    expect(addsEnumValue(`CREATE TABLE "loans" ("id" uuid PRIMARY KEY);`)).toBe(false);
    expect(addsEnumValue(`UPDATE "transactions" SET "source" = 'pdf' WHERE true;`)).toBe(false);
  });

  it("ignores mentions inside SQL comments, only matching executable statements", () => {
    // Near-miss regression case: 0030's own header comment mentions "ALTER TYPE" and
    // "newly-added enum value" without containing an actual ALTER TYPE statement.
    const commentOnly = `-- Must be a separate migration from the ALTER TYPE that added
-- 'bonus_cash' because Postgres does not allow using a newly-added enum value.
UPDATE transactions SET type = 'bonus_cash' WHERE type = 'interest';`;
    expect(addsEnumValue(commentOnly)).toBe(false);

    // A real ALTER TYPE statement must still match even with a trailing comment.
    const withComment = `ALTER TYPE "public"."transaction_type" ADD VALUE 'tax'; -- see #123`;
    expect(addsEnumValue(withComment)).toBe(true);
  });

  it("classifies statements in the real migrationsDir consistently with each file's intent", () => {
    const migrations = readMigrationFiles({ migrationsFolder: migrationsDir });
    const filesWithAnyMatch = migrations.filter((m) => m.sql.some(addsEnumValue));

    // Every migration that has ever added an enum value in this repo's history must
    // still be detected — a regression here silently reintroduces 55P04 on fresh
    // Postgres bootstraps.
    expect(filesWithAnyMatch.length).toBeGreaterThanOrEqual(9);

    // 0018 mixes two enum adds with 8 unrelated DDL statements (CREATE TABLE, FKs,
    // indexes) — those 8 must stay classified as non-enum so they keep running inside
    // the per-file transaction instead of losing atomicity like the enum adds do.
    const loans = migrations.find((m) => m.sql.some((s) => s.includes('"loans"')));
    expect(loans).toBeDefined();
    const nonEnumCount = loans!.sql.filter((s) => !addsEnumValue(s)).length;
    expect(nonEnumCount).toBe(8);
  });
});
