import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  ibkrConnections,
  instruments,
  portfolios,
  portfolioSnapshots,
  transactions,
  trConnections,
  users,
} from "@portfolio/db";
import { MarketDataService, FixtureProvider } from "@portfolio/market-data";
import type { PgBoss } from "pg-boss";
import { ensureDb, getDb, closeDb } from "../../src/db/client.js";
import { createStore, withDerivationCache } from "../../src/lib/derivation-cache.js";
import { recordDailySnapshots } from "../../src/services/snapshots.js";
import { runRecomputeJobs } from "../../src/services/scheduler/recompute.js";
import { runSnapshotJob } from "../../src/services/scheduler/snapshot-job.js";
import { runBackfillPortfolioJobs } from "../../src/services/scheduler/backfill-portfolio.js";
import { runIbkrSyncSweep } from "../../src/services/scheduler/ibkr-sync.js";
import { runTrSyncSweep } from "../../src/services/scheduler/tr-sync.js";
import { SYNC_CLAIM_LEASE_MS } from "../../src/services/scheduler/config.js";
import { withPortfolioLock } from "../../src/services/scheduler/portfolio-lock.js";
import { enqueueRecompute, setActiveBoss } from "../../src/services/scheduler/enqueue.js";

describe("recordDailySnapshots per-portfolio isolation (audit D8)", () => {
  let badId: string;
  let goodId: string;

  beforeAll(async () => {
    const db = await ensureDb();
    const [u] = await db
      .insert(users)
      .values({ authSub: "jr-user", email: "jr@example.com" })
      .returning();
    // Created first so it is iterated first: its failure must not skip the good one.
    const [bad] = await db
      .insert(portfolios)
      .values({ userId: u.id, name: "Bad", baseCurrency: "IDR", cashCounted: true })
      .returning();
    const [good] = await db
      .insert(portfolios)
      .values({ userId: u.id, name: "Good", baseCurrency: "IDR", cashCounted: true })
      .returning();
    badId = bad.id;
    goodId = good.id;
    const [inst] = await db
      .insert(instruments)
      .values({ symbol: "JR1", market: "IDX", assetClass: "equity", currency: "IDR", name: "JR" })
      .returning();
    const buy = (portfolioId: string, currency: string, day: number) => ({
      portfolioId,
      instrumentId: inst.id,
      type: "buy" as const,
      quantity: "1",
      price: "100",
      currency,
      executedAt: new Date(Date.UTC(2026, 0, day)),
    });
    // Mixed-currency cost basis makes computeHoldings throw for the bad portfolio only.
    await db
      .insert(transactions)
      .values([buy(bad.id, "IDR", 1), buy(bad.id, "USD", 2), buy(good.id, "IDR", 1)]);
  });

  afterAll(async () => {
    await closeDb();
  });

  it("one portfolio throwing does not skip the rest", async () => {
    const db = getDb();
    const error = vi.fn();
    const log = { error, warn: vi.fn(), info: vi.fn() } as never;
    const svc = new MarketDataService([new FixtureProvider({ JR1: "100" })]);
    const count = await recordDailySnapshots(
      db,
      svc,
      10_000,
      new Date("2026-02-08T16:00:00.000Z"),
      log,
    );
    expect(count).toBe(1);
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ portfolioId: badId }),
      expect.stringContaining("failed"),
    );
    const rows = await db
      .select()
      .from(portfolioSnapshots)
      .where(eq(portfolioSnapshots.portfolioId, goodId));
    expect(rows).toHaveLength(1);
  });
});

describe("runRecomputeJobs (audit D8)", () => {
  it("attempts every job, then rethrows so pg-boss retries", async () => {
    const calls: string[] = [];
    const onError = vi.fn();
    await expect(
      runRecomputeJobs(
        [
          { data: { portfolioId: "a", fromDate: "2026-01-01" } },
          { data: { portfolioId: "b", fromDate: "2026-01-02" } },
        ],
        {
          recompute: async (id) => {
            calls.push(id);
            if (id === "a") throw new Error("transient");
          },
          onError,
        },
      ),
    ).rejects.toThrow("transient");
    expect(calls).toEqual(["a", "b"]);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("clears the derivation cache for a completed portfolio, not for a failed one", async () => {
    const store = createStore<number>();
    let computed = 0;
    const read = () => withDerivationCache(store, "k", async () => ++computed);
    const run = (recompute: () => Promise<unknown>) =>
      runRecomputeJobs([{ data: { portfolioId: "a", fromDate: "2026-01-01" } }], { recompute });

    expect(await read()).toBe(1);
    await expect(run(async () => Promise.reject(new Error("transient")))).rejects.toThrow();
    expect(await read()).toBe(1);
    await run(async () => "ok");
    expect(await read()).toBe(2);
  });

  it("resolves when all jobs succeed", async () => {
    await expect(
      runRecomputeJobs([{ data: { portfolioId: "a", fromDate: "2026-01-01" } }], {
        recompute: async () => "ok",
      }),
    ).resolves.toBeUndefined();
  });
});

describe("runSnapshotJob", () => {
  const log = () => ({ info: vi.fn(), error: vi.fn() });

  it("clears the derivation cache after a successful snapshot run", async () => {
    const store = createStore<number>();
    let computed = 0;
    const read = () => withDerivationCache(store, "k", async () => ++computed);
    const l = log();

    expect(await read()).toBe(1);
    await runSnapshotJob("daily snapshot", async () => 3, l as never);
    expect(await read()).toBe(2);
    expect(l.info).toHaveBeenCalledWith({ count: 3 }, "daily snapshot complete");
  });

  it("clears the derivation cache after a failed snapshot run", async () => {
    const store = createStore<number>();
    let computed = 0;
    const read = () => withDerivationCache(store, "k", async () => ++computed);
    const l = log();

    expect(await read()).toBe(1);
    await runSnapshotJob(
      "intraday snapshot",
      async () => {
        throw new Error("db down");
      },
      l as never,
    );
    expect(await read()).toBe(2);
    expect(l.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "intraday snapshot failed",
    );
  });
});

describe("runBackfillPortfolioJobs", () => {
  const log = () => ({ error: vi.fn() });

  it("clears the derivation cache after computing snapshots", async () => {
    const store = createStore<number>();
    let computed = 0;
    const read = () => withDerivationCache(store, "k", async () => ++computed);
    const onDone = vi.fn();

    expect(await read()).toBe(1);
    await runBackfillPortfolioJobs([{ data: { portfolioId: "p1", fromDate: "2026-01-01" } }], {
      backfill: async () => ({ days: 5 }),
      onDone,
      log: log() as never,
    });
    expect(await read()).toBe(2);
    expect(onDone).toHaveBeenCalledWith({ portfolioId: "p1", fromDate: "2026-01-01" }, { days: 5 });
  });

  it("logs and rethrows a failed backfill without clearing the cache", async () => {
    const store = createStore<number>();
    let computed = 0;
    const read = () => withDerivationCache(store, "k", async () => ++computed);
    const l = log();

    expect(await read()).toBe(1);
    await expect(
      runBackfillPortfolioJobs([{ data: { portfolioId: "p1" } }], {
        backfill: async () => {
          throw new Error("boom");
        },
        log: l as never,
      }),
    ).rejects.toThrow("boom");
    expect(await read()).toBe(1);
    expect(l.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error), portfolioId: "p1" }),
      "backfill-portfolio failed",
    );
  });
});

describe("withPortfolioLock (audit D8)", () => {
  it("serializes work for one portfolio, runs different portfolios concurrently", async () => {
    const order: string[] = [];
    const task = (label: string) => async () => {
      order.push(`${label}:start`);
      await new Promise((r) => setTimeout(r, 10));
      order.push(`${label}:end`);
    };
    await Promise.all([
      withPortfolioLock("p1", task("recompute")),
      withPortfolioLock("p1", task("backfill")),
      withPortfolioLock("p2", task("other")),
    ]);
    expect(order.indexOf("recompute:end")).toBeLessThan(order.indexOf("backfill:start"));
    expect(order.indexOf("other:start")).toBeLessThan(order.indexOf("recompute:end"));
  });

  it("a failing task does not wedge the queue", async () => {
    await expect(
      withPortfolioLock("p3", async () => {
        throw new Error("x");
      }),
    ).rejects.toThrow("x");
    await expect(withPortfolioLock("p3", async () => 7)).resolves.toBe(7);
  });
});

describe("enqueueRecompute singleton drop (audit D8)", () => {
  afterEach(() => setActiveBoss(null));

  it("enqueues a delayed follow-up carrying its own fromDate when the throttle drops the send", async () => {
    const calls: { data: unknown; opts: Record<string, unknown> }[] = [];
    let first = true;
    setActiveBoss({
      send: async (_n: string, data: unknown, opts: Record<string, unknown>) => {
        calls.push({ data, opts });
        if (first) {
          first = false;
          return null; // pg-boss: same singleton slot -> ON CONFLICT DO NOTHING
        }
        return "id";
      },
    } as unknown as PgBoss);
    await enqueueRecompute("pf", "2026-01-01");
    expect(calls).toHaveLength(2);
    expect(calls[1]!.data).toEqual({ portfolioId: "pf", fromDate: "2026-01-01" });
    expect(calls[1]!.opts.startAfter).toBeGreaterThan(0);
  });

  it("sends once when the first send is accepted", async () => {
    const send = vi.fn(async () => "id");
    setActiveBoss({ send } as unknown as PgBoss);
    await enqueueRecompute("pf", "2026-01-01");
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("broker sync sweeps (connection selection)", () => {
  const ids = { tr: new Map<string, string>(), ibkr: new Map<string, string>() };
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never;
  const trCases = [
    ["connected", "connected", "jar"],
    ["errorWithSession", "error", "jar"],
    ["errorNoSession", "error", null],
    ["expired", "expired", "jar"],
    ["awaiting", "awaiting_2fa", "jar"],
    ["disconnected", "disconnected", "jar"],
  ] as const;
  const ibkrCases = ["connected", "error", "expired", "disconnected"] as const;

  beforeAll(async () => {
    const db = await ensureDb();
    const user = async (name: string) =>
      (
        await db
          .insert(users)
          .values({ authSub: `sweep-${name}`, email: `${name}@sweep.test` })
          .returning()
      )[0]!.id;
    for (const [name, status, sessionEnc] of trCases) {
      const [c] = await db
        .insert(trConnections)
        .values({
          userId: await user(`tr-${name}`),
          phoneEnc: "p",
          pinEnc: "p",
          sessionEnc,
          status,
        })
        .returning();
      ids.tr.set(c!.id, name);
    }
    for (const status of ibkrCases) {
      const [c] = await db
        .insert(ibkrConnections)
        .values({ userId: await user(`ibkr-${status}`), tokenEnc: "t", queryId: "1", status })
        .returning();
      ids.ibkr.set(c!.id, status);
    }
  });

  afterAll(async () => {
    await closeDb();
  });

  const run = async (broker: "tr" | "ibkr", targetName?: string) => {
    const synced: string[] = [];
    const sync = async (c: { id: string }) => {
      synced.push(ids[broker].get(c.id)!);
      return { status: "connected" };
    };
    const targetId = targetName
      ? [...ids[broker]].find(([, name]) => name === targetName)![0]
      : undefined;
    const sweep = broker === "tr" ? runTrSyncSweep : runIbkrSyncSweep;
    await sweep({ db: getDb(), log, sync }, targetId);
    return synced.sort();
  };

  it("sweeps connected and retryable error rows only", async () => {
    expect(await run("tr")).toEqual(["connected", "errorWithSession"]);
    expect(await run("ibkr")).toEqual(["connected", "error"]);
  });

  it("applies the same selection to a targeted (manual) job", async () => {
    expect(await run("tr", "errorWithSession")).toEqual(["errorWithSession"]);
    expect(await run("tr", "errorNoSession")).toEqual([]);
    expect(await run("tr", "expired")).toEqual([]);
    expect(await run("ibkr", "error")).toEqual(["error"]);
    expect(await run("ibkr", "expired")).toEqual([]);
  });

  it("releases the claim when a sync throws", async () => {
    await runTrSyncSweep({
      db: getDb(),
      log,
      sync: async () => {
        throw new Error("boom");
      },
    });
    const rows = await getDb().select().from(trConnections);
    expect(rows.filter((r) => r.syncing)).toEqual([]);
  });

  it("skips a connection whose manual sync holds the IBKR claim", async () => {
    const id = [...ids.ibkr].find(([, name]) => name === "error")![0];
    const claim = (syncing: boolean) =>
      getDb()
        .update(ibkrConnections)
        .set({ syncing, updatedAt: new Date() })
        .where(eq(ibkrConnections.id, id));
    await claim(true);
    expect(await run("ibkr")).toEqual(["connected"]);
    await claim(false);
  });

  it("releases the IBKR claim when a sync throws", async () => {
    await runIbkrSyncSweep({
      db: getDb(),
      log,
      sync: async () => {
        throw new Error("boom");
      },
    });
    const rows = await getDb().select().from(ibkrConnections);
    expect(rows.filter((r) => r.syncing)).toEqual([]);
  });
});

describe("broker sync sweeps (per-connection isolation)", () => {
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const ids = { tr: [] as string[], ibkr: [] as string[] };

  beforeAll(async () => {
    const db = await ensureDb();
    await db.delete(trConnections);
    await db.delete(ibkrConnections);
    for (const n of [1, 2]) {
      const [u] = await db
        .insert(users)
        .values({ authSub: `isolation-${n}`, email: `${n}@isolation.test` })
        .returning();
      const [tr] = await db
        .insert(trConnections)
        .values({ userId: u!.id, phoneEnc: "p", pinEnc: "p", status: "connected" })
        .returning();
      const [ibkr] = await db
        .insert(ibkrConnections)
        .values({ userId: u!.id, tokenEnc: "t", queryId: "1", status: "connected" })
        .returning();
      ids.tr.push(tr!.id);
      ids.ibkr.push(ibkr!.id);
    }
  });

  beforeEach(async () => {
    const reset = { lastError: null, syncing: false };
    await getDb().update(trConnections).set(reset);
    await getDb().update(ibkrConnections).set(reset);
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await closeDb();
  });

  const brokers = [
    { broker: "tr" as const, sweep: runTrSyncSweep, table: trConnections },
    { broker: "ibkr" as const, sweep: runIbkrSyncSweep, table: ibkrConnections },
  ];

  describe.each(brokers)("$broker", ({ broker, sweep, table }) => {
    const row = async (id: string) =>
      (await getDb().select().from(table).where(eq(table.id, id)))[0]!;
    /** Runs the sweep with a sync that throws for `failId`; returns the ids it was called with. */
    const run = async (failId?: string, targetId?: string, db = getDb()) => {
      const synced: string[] = [];
      const sync = async (c: { id: string }) => {
        synced.push(c.id);
        if (c.id === failId) throw new Error("mapper failed at /srv/app/secret/file.ts");
        return { status: "connected" };
      };
      await sweep({ db, log: log as never, sync }, targetId);
      return synced;
    };
    /** The first connection the unfiltered sweep reaches, and the one after it. */
    const order = async () => {
      const [first, second] = await run();
      return { first: first!, second: second! };
    };

    it("syncs each connection exactly once and records no error on success", async () => {
      const synced = await run();
      expect([...synced].sort()).toEqual([...ids[broker]].sort());
      for (const id of synced) expect((await row(id)).lastError).toBeNull();
    });

    it("goes on to the next connection when one throws, and records the error", async () => {
      const { first, second } = await order();
      expect(await run(first)).toEqual([first, second]);
      expect(await row(first)).toMatchObject({
        lastError: "mapper failed at [path]",
        syncing: false,
        status: "connected",
      });
      expect(await row(second)).toMatchObject({ lastError: null, syncing: false });
      expect(log.error).toHaveBeenCalledWith(
        expect.objectContaining({ connectionId: first }),
        `${broker} sync failed`,
      );
    });

    /** A db on which only the failure record (the one write of `lastError`) throws. */
    const failingRecord = () =>
      new Proxy(getDb(), {
        get: (target, prop) => {
          if (prop !== "update") return Reflect.get(target, prop);
          return (t: typeof table) => ({
            set: (values: Record<string, unknown>) => {
              if ("lastError" in values) throw new Error("db down");
              return target.update(t).set(values);
            },
          });
        },
      });

    it("goes on, and releases the claim, when recording the failure fails too", async () => {
      const { first, second } = await order();
      expect(await run(first, undefined, failingRecord())).toEqual([first, second]);
      expect(await row(first)).toMatchObject({ lastError: null, syncing: false });
      expect(log.error).toHaveBeenCalledWith(
        expect.objectContaining({ connectionId: first }),
        `${broker} sync failure not recorded`,
      );
    });

    it("sweeps a claim older than the lease, and skips a fresh one", async () => {
      const [stale, fresh] = ids[broker] as [string, string];
      const claim = (id: string, updatedAt: Date) =>
        getDb().update(table).set({ syncing: true, updatedAt }).where(eq(table.id, id));
      await claim(stale, new Date(Date.now() - SYNC_CLAIM_LEASE_MS - 60_000));
      await claim(fresh, new Date());
      expect(await run()).toEqual([stale]);
      expect((await row(stale)).syncing).toBe(false);
      expect((await row(fresh)).syncing).toBe(true);
    });

    it("clears syncing on a targeted run of a connection no longer syncable", async () => {
      const id = ids[broker][0]!;
      const set = (status: "expired" | "connected", syncing: boolean) =>
        getDb().update(table).set({ status, syncing }).where(eq(table.id, id));
      await set("expired", true);
      expect(await run(undefined, id)).toEqual([]);
      expect((await row(id)).syncing).toBe(false);
      await set("connected", false);
    });

    it("clears syncing on a targeted run whose sync returns early", async () => {
      const id = ids[broker][0]!;
      await getDb().update(table).set({ syncing: true }).where(eq(table.id, id));
      await sweep({ db: getDb(), log: log as never, sync: async () => ({ status: "error" }) }, id);
      expect((await row(id)).syncing).toBe(false);
    });

    it("leaves a claim taken after a targeted sync released its own", async () => {
      const id = ids[broker][0]!;
      await getDb().update(table).set({ syncing: true }).where(eq(table.id, id));
      const sync = async () => {
        // The sync finished, and a new manual sync claimed before the worker released.
        await getDb()
          .update(table)
          .set({ syncing: true, updatedAt: new Date(Date.now() + 1000) })
          .where(eq(table.id, id));
        return { status: "connected" };
      };
      await sweep({ db: getDb(), log: log as never, sync }, id);
      expect((await row(id)).syncing).toBe(true);
    });

    it("clears syncing on a targeted run that throws", async () => {
      const id = ids[broker][0]!;
      await getDb().update(table).set({ syncing: true }).where(eq(table.id, id));
      expect(await run(id, id)).toEqual([id]);
      expect(await row(id)).toMatchObject({
        lastError: "mapper failed at [path]",
        syncing: false,
      });
    });

    it("clears syncing on a targeted run when recording the failure fails", async () => {
      const id = ids[broker][0]!;
      await getDb().update(table).set({ syncing: true }).where(eq(table.id, id));
      expect(await run(id, id, failingRecord())).toEqual([id]);
      expect(await row(id)).toMatchObject({ lastError: null, syncing: false });
    });

    describe("a claim that changed during the sync that then throws", () => {
      afterEach(() => vi.useRealTimers());

      const afterLease = () =>
        vi.setSystemTime(new Date(Date.now() + SYNC_CLAIM_LEASE_MS + 60_000));
      /** Sweeps with `during` run inside the first connection's sync; returns that row. */
      const sweepWith = async (during: (id: string) => Promise<unknown>) => {
        vi.useFakeTimers({ toFake: ["Date"] });
        let failed: string | undefined;
        await sweep({
          db: getDb(),
          log: log as never,
          sync: async (c: { id: string }) => {
            if (failed) return { status: "connected" };
            failed = c.id;
            await during(c.id);
            throw new Error("boom");
          },
        });
        return row(failed!);
      };
      const write = (id: string, values: { syncing?: boolean; lastError?: string }) =>
        getDb()
          .update(table)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(table.id, id));

      it("leaves a connection another worker re-claimed alone", async () => {
        const after = await sweepWith(async (id) => {
          afterLease();
          await write(id, { syncing: true, lastError: "newer" });
        });
        expect(after).toMatchObject({ lastError: "newer", syncing: true });
      });

      it("leaves an already released connection alone", async () => {
        const after = await sweepWith((id) => write(id, { syncing: false, lastError: "newer" }));
        expect(after).toMatchObject({ lastError: "newer", syncing: false });
      });

      it("still releases a claim bumped within its lease", async () => {
        const after = await sweepWith(async (id) => {
          vi.setSystemTime(new Date(Date.now() + 1000));
          await write(id, {});
        });
        expect(after).toMatchObject({ lastError: "boom", syncing: false });
      });

      it("still releases an untouched claim after its lease", async () => {
        const after = await sweepWith(async () => afterLease());
        expect(after).toMatchObject({ lastError: "boom", syncing: false });
      });
    });
  });
});
