import { readFileSync } from "node:fs";
import path from "node:path";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { PGlite as PGliteClass } from "@electric-sql/pglite";
import { schema, migrationsDir } from "@portfolio/db";
import { EncryptionService } from "../services/encryption.js";

export type DB = PostgresJsDatabase<typeof schema>;

// Module-level EncryptionService singleton, set by the db plugin at startup.
// `getEncryption()` returns a disabled (passthrough) instance until `setEncryption()`
// is called, so callers in tests / early boot get a safe no-op.
const _disabledEncryption = new EncryptionService({ key: "" });
let encryptionInstance: EncryptionService | null = null;

export function setEncryption(enc: EncryptionService): void {
  encryptionInstance = enc;
}

/** The app-wide encryption service. Returns a disabled passthrough before the db plugin runs. */
export function getEncryption(): EncryptionService {
  return encryptionInstance ?? _disabledEncryption;
}

let dbInstance: DB | null = null;
let sql: ReturnType<typeof postgres> | null = null;
// PGlite (embedded Postgres) instance, used for tests / driverless local runs.
let pglite: { close: () => Promise<void> } | null = null;

const PGLITE_PREFIX = "pglite://";

function pgliteDataDir(url: string | undefined): string | undefined {
  if (url?.startsWith(PGLITE_PREFIX)) {
    const dir = url.slice(PGLITE_PREFIX.length);
    return dir.length > 0 ? dir : undefined;
  }
  return undefined;
}

/**
 * Why an embedded PGlite failed to open `dataDir`, when the directory itself says so. PGlite
 * stores a real Postgres data directory, and Postgres can't open one written by another major
 * (PGlite 0.6 is PostgreSQL 19, 0.5 was 18): PGlite then only reports that it "failed to
 * initialize". Reads the directory's `PG_VERSION` and, when the running engine is a different
 * major, returns an error that names both and the way out. `null` when there is nothing to add.
 */
export function explainPgliteOpenFailure(
  dataDir: string,
  engineMajor: string,
  cause: unknown,
): Error | null {
  // PGlite accepts a `file://` prefix and resolves the rest against the cwd; read the same path.
  const dir = path.resolve(dataDir.replace(/^file:\/\//, ""));
  let dirMajor: string;
  try {
    dirMajor = readFileSync(path.join(dir, "PG_VERSION"), "utf8").trim();
  } catch {
    return null; // A fresh or unreadable directory: the original error says enough.
  }
  if (!dirMajor || dirMajor === engineMajor) return null;
  return new Error(
    `The embedded database at ${dir} was created by PostgreSQL ${dirMajor}, but this PGlite ` +
      `runs PostgreSQL ${engineMajor}, and Postgres can't open a data directory from another ` +
      "major version. For the demo dev database, `make dev-reset && make dev-setup` recreates " +
      "and re-seeds it (it also clears local file storage). To keep its data, dump it with the " +
      "PGlite version that wrote it, delete only this directory, and restore the dump into a " +
      "fresh one (https://pglite.dev/docs/upgrade).",
    { cause },
  );
}

/** The Postgres major the installed PGlite runs, from a throwaway in-memory instance. */
export async function pgliteEngineMajor(PGlite: typeof PGliteClass): Promise<string | null> {
  let probe: PGliteClass | undefined;
  try {
    probe = new PGlite();
    const { rows } = await probe.query<{ server_version_num: string }>("show server_version_num");
    const num = Number(rows[0]?.server_version_num);
    return Number.isFinite(num) && num > 0 ? String(Math.floor(num / 10000)) : null;
  } catch {
    return null;
  } finally {
    await probe?.close().catch(() => {});
  }
}

/**
 * Use embedded PGlite for tests / when the URL opts in (`pglite://<dataDir>` or
 * empty); production uses a real Postgres via postgres-js.
 */
function usePglite(url: string | undefined): boolean {
  return process.env.NODE_ENV === "test" || !url || url.startsWith(PGLITE_PREFIX);
}

export async function initDb(databaseUrl?: string): Promise<DB> {
  if (dbInstance) return dbInstance;
  const url = databaseUrl ?? process.env.DATABASE_URL;

  if (usePglite(url)) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
    const { pg_trgm } = await import("@electric-sql/pglite/contrib/pg_trgm");
    const dataDir = pgliteDataDir(url);
    const client = dataDir
      ? new PGlite(dataDir, { extensions: { pg_trgm } })
      : new PGlite({ extensions: { pg_trgm } });
    try {
      await client.waitReady;
    } catch (err) {
      await client.close().catch(() => {});
      const engine = dataDir ? await pgliteEngineMajor(PGlite) : null;
      throw (dataDir && engine && explainPgliteOpenFailure(dataDir, engine, err)) || err;
    }
    pglite = client;
    dbInstance = drizzlePglite(client, { schema }) as unknown as DB;
  } else {
    // Remote Postgres (e.g. Supabase) requires SSL; local does not.
    const isLocal = /@(localhost|127\.0\.0\.1|0\.0\.0\.0|postgres)[:/]/.test(url!);
    // max:10 here + pg-boss's capped pool (scheduler.ts) must stay well under whatever
    // connection ceiling DATABASE_URL points at. Prefer Supabase's direct connection
    // (db.<ref>.supabase.co, bounded by Postgres max_connections, ~60 on the free tier)
    // over a pooler (Supavisor session-mode pool_size is a much smaller shared budget) —
    // see the EMAXCONNSESSION investigation notes.
    // infer: true keeps postgres.js v3's parameter typing (v4 defaults to letting the server
    // decide, which turns an uncast raw `${boolean}` in an sql`` template into a string).
    sql = postgres(url!, { max: 10, ssl: isLocal ? undefined : "require", infer: true });
    dbInstance = drizzlePostgres(sql, { schema });
  }

  return dbInstance;
}

export function getDb(): DB {
  if (!dbInstance) {
    throw new Error("Database not initialized — call initDb()/ensureDb() first");
  }
  return dbInstance;
}

// How many pool connections to open eagerly at boot (see warmPool below). Matches the
// bounded concurrency used elsewhere for per-portfolio fan-out (mapPool/
// PORTFOLIO_VALUATION_CONCURRENCY in the /networth routes) — covers a typical page's
// concurrent request handlers while leaving headroom under the shared max:10 pool cap
// (plus pg-boss's own max:5) against Postgres/Supavisor's connection ceiling.
export const WARM_POOL_SIZE = 4;

/**
 * Fire `count` trivial concurrent queries so postgres-js opens that many real
 * connections eagerly, before the first user request arrives. postgres-js opens pool
 * connections lazily on first use, so without this, whichever request happens to need
 * the Nth connection pays a fresh TCP+TLS handshake to the remote Postgres inline —
 * live-measured on a self-hosted deployment at ~500-600ms on top of the steady-state
 * per-query network cost. Best-effort via `allSettled`: a failed connection just stays
 * lazy (today's behavior) rather than blocking boot.
 */
export async function warmPool(count = WARM_POOL_SIZE): Promise<void> {
  if (!sql) return; // No-op for PGlite (tests) — nothing to warm.
  const conn = sql;
  await Promise.allSettled(Array.from({ length: count }, () => conn`SELECT 1`));
}

// Drizzle's default migrate() runs all pending migrations in a single transaction.
// That breaks when migration N does `ALTER TYPE ADD VALUE` and migration N+1 uses
// the new value: Postgres requires the ALTER TYPE to be committed first (PG error
// 55P04). Run each file in its own BEGIN/COMMIT so the constraint is satisfied.
//
// The same constraint applies *within* a file (0042 adds 'pdf' to transaction_source
// and then UPDATEs rows to it), so the `ALTER TYPE … ADD VALUE` statements in a file
// run unwrapped, each auto-committing — the only way Postgres lets a later statement
// see the new label. Only those statements lose the transaction; everything else in
// the file (e.g. 0018's CREATE TABLE + FKs alongside its two enum adds) still runs
// atomically, so an unrelated failure there rolls back cleanly instead of leaving
// half-applied DDL that then re-fails the enum add on retry.
//
// Tracks by hash (not timestamp watermark) to survive migration file regeneration
// during development, where the same schema change gets a new folderMillis after a
// `db:generate` re-run.
const ADDS_ENUM_VALUE = /\bALTER\s+TYPE\b[\s\S]*?\bADD\s+VALUE\b/i;

// Drizzle keeps `--` line comments inside the statement text it returns, so testing
// ADDS_ENUM_VALUE against the raw statement would misclassify a statement whose
// comment merely mentions "ALTER TYPE ... ADD VALUE" without executing one.
// Exported for testing against the real migrationsDir contents.
export function addsEnumValue(stmt: string): boolean {
  return ADDS_ENUM_VALUE.test(stmt.replace(/--[^\n]*/g, ""));
}

async function migrateOneByOne(folder: string): Promise<void> {
  const { readMigrationFiles } = await import("drizzle-orm/migrator");
  const migrations = readMigrationFiles({ migrationsFolder: folder });

  const conn = sql!;
  await conn`CREATE SCHEMA IF NOT EXISTS drizzle`;
  await conn`
    CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `;

  const applied = await conn<{ hash: string }[]>`
    SELECT hash FROM drizzle.__drizzle_migrations
  `;
  const appliedHashes = new Set(applied.map((r) => r.hash));

  for (const migration of migrations) {
    if (appliedHashes.has(migration.hash)) continue;

    for (const stmt of migration.sql.filter(addsEnumValue)) {
      await conn.unsafe(stmt);
    }

    await conn.begin(async (tx) => {
      for (const stmt of migration.sql.filter((stmt) => !addsEnumValue(stmt))) {
        await tx.unsafe(stmt);
      }
      await tx`
        INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
        VALUES (${migration.hash}, ${migration.folderMillis})
      `;
    });
  }
}

export async function ensureDb(databaseUrl?: string): Promise<DB> {
  const db = await initDb(databaseUrl);
  if (pglite) {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(db as any, { migrationsFolder: migrationsDir });
  } else {
    await migrateOneByOne(migrationsDir);
  }
  return db;
}

export async function closeDb(): Promise<void> {
  if (sql) await sql.end();
  if (pglite) await pglite.close();
  sql = null;
  pglite = null;
  dbInstance = null;
}
