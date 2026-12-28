import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { users, portfolios, ibkrConnections } from "@portfolio/db";
import { ensureDb, closeDb } from "../../src/db/client.js";
import { SYNC_CLAIM_LEASE_MS } from "../../src/services/scheduler/config.js";
import { runIbkrSyncJobs } from "../../src/services/scheduler/ibkr-sync.js";

type Row = typeof ibkrConnections.$inferSelect;

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
let seq = 0;

async function seed(over: Partial<typeof ibkrConnections.$inferInsert> = {}): Promise<Row> {
  const db = await ensureDb();
  const name = `ibkr-jobs-${++seq}`;
  const [user] = await db
    .insert(users)
    .values({ authSub: name, email: `${name}@example.com` })
    .returning();
  const [pf] = await db
    .insert(portfolios)
    .values({ userId: user.id, name, baseCurrency: "EUR" })
    .returning();
  const [conn] = await db
    .insert(ibkrConnections)
    .values({
      userId: user.id,
      portfolioId: pf.id,
      tokenEnc: "enc-token",
      queryId: "42",
      status: "connected",
      ...over,
    })
    .returning();
  return conn;
}

const reload = async (id: string) =>
  (await (await ensureDb()).select().from(ibkrConnections).where(eq(ibkrConnections.id, id)))[0]!;

const fakeSync = () => vi.fn(async (_conn: Row) => ({ status: "connected" }));

async function run(
  sync: (conn: Row) => Promise<{ status: string }>,
  data: unknown = null,
  now?: () => Date,
) {
  await runIbkrSyncJobs([{ data }], { db: await ensureDb(), log: log as never, sync, now });
}

const synced = (sync: ReturnType<typeof fakeSync>) => sync.mock.calls.map(([conn]) => conn.id);

beforeEach(async () => {
  await (await ensureDb()).delete(ibkrConnections);
  vi.clearAllMocks();
});

afterAll(async () => {
  await closeDb();
});

describe("runIbkrSyncJobs: the sweep", () => {
  it("syncs a connected, idle connection once and releases the claim", async () => {
    const conn = await seed();
    const sync = fakeSync();
    await run(sync);
    expect(synced(sync)).toEqual([conn.id]);
    expect(sync.mock.calls[0]![0].syncing).toBe(true);
    expect((await reload(conn.id)).syncing).toBe(false);
  });

  it("skips a claim younger than the lease and takes over an older one", async () => {
    const fresh = await seed({ syncing: true, updatedAt: new Date() });
    const stale = await seed({
      syncing: true,
      updatedAt: new Date(Date.now() - SYNC_CLAIM_LEASE_MS - 60_000),
    });
    const sync = fakeSync();
    await run(sync);
    expect(synced(sync)).toEqual([stale.id]);
    expect((await reload(fresh.id)).syncing).toBe(true);
    expect((await reload(stale.id)).syncing).toBe(false);
  });

  it("measures the lease on the injected clock", async () => {
    const conn = await seed({ syncing: true, updatedAt: new Date() });
    const sync = fakeSync();
    await run(sync, null, () => new Date(Date.now() + SYNC_CLAIM_LEASE_MS + 60_000));
    expect(synced(sync)).toEqual([conn.id]);
    expect((await reload(conn.id)).syncing).toBe(false);
  });

  it("syncs a connection once when two sweeps start together", async () => {
    const conn = await seed();
    const sync = vi.fn(async (_conn: Row) => {
      await new Promise((r) => setTimeout(r, 100));
      return { status: "connected" };
    });
    await Promise.all([run(sync), run(sync)]);
    expect(synced(sync)).toEqual([conn.id]);
    expect((await reload(conn.id)).syncing).toBe(false);
  });

  it("skips connections that may not be synced", async () => {
    await seed({ status: "expired" });
    await seed({ status: "disconnected" });
    const sync = fakeSync();
    await run(sync);
    expect(sync).not.toHaveBeenCalled();
  });

  it("releases its claim and records the failure when sync throws", async () => {
    const conn = await seed();
    await expect(
      run(async () => {
        throw new Error("boom");
      }),
    ).resolves.toBeUndefined();
    const after = await reload(conn.id);
    expect(after.syncing).toBe(false);
    expect(after.lastError).toBeTruthy();
    expect(log.error).toHaveBeenCalledWith(
      expect.objectContaining({ connectionId: conn.id }),
      "ibkr sync failed",
    );
  });
});

describe("runIbkrSyncJobs: a targeted job", () => {
  it("syncs only that connection, on the route's claim, without re-claiming it", async () => {
    const claimedAt = new Date(Date.now() - 1000);
    const target = await seed({ syncing: true, updatedAt: claimedAt });
    const other = await seed();
    const sync = fakeSync();
    await run(sync, { connectionId: target.id });
    expect(synced(sync)).toEqual([target.id]);
    expect(sync.mock.calls[0]![0].updatedAt).toEqual(claimedAt);
    expect((await reload(target.id)).syncing).toBe(false);
    expect((await reload(other.id)).updatedAt).toEqual(other.updatedAt);
  });

  it("clears syncing when sync throws", async () => {
    const conn = await seed({ syncing: true });
    await expect(
      run(
        async () => {
          throw new Error("boom");
        },
        { connectionId: conn.id },
      ),
    ).resolves.toBeUndefined();
    expect((await reload(conn.id)).syncing).toBe(false);
  });
});
