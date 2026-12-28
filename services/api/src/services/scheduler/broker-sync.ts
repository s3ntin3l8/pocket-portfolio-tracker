import { and, eq, isNotNull, lt, or } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import { ibkrConnections, trConnections } from "@portfolio/db";
import type { DB } from "../../db/client.js";
import { sanitizeConnectionError } from "../../lib/sanitize-error.js";
import { reapAbandonedPairings } from "./cleanup.js";
import { SYNC_CLAIM_LEASE_MS } from "./config.js";

type TrConnectionRow = typeof trConnections.$inferSelect;
type IbkrConnectionRow = typeof ibkrConnections.$inferSelect;

/**
 * Which connections may be synced, by the sweeps and the manual endpoints alike. `error` means
 * "the last sync failed" and is retried; a successful run sets it back to `connected`. An
 * `expired` one is never retried: only the user can log in again.
 *
 * Trade Republic also needs a stored session in `error` (a first pairing that never worked has
 * none). Each rule is written twice, as a row check and as SQL: change them together.
 */
export function canSyncTr(conn: Pick<TrConnectionRow, "status" | "sessionEnc">): boolean {
  return conn.status === "connected" || (conn.status === "error" && conn.sessionEnc !== null);
}

export function canSyncIbkr(conn: Pick<IbkrConnectionRow, "status">): boolean {
  return conn.status === "connected" || conn.status === "error";
}

const trSyncable = () =>
  or(
    eq(trConnections.status, "connected"),
    and(eq(trConnections.status, "error"), isNotNull(trConnections.sessionEnc)),
  );

const ibkrSyncable = () =>
  or(eq(ibkrConnections.status, "connected"), eq(ibkrConnections.status, "error"));

interface SweepDeps<Row> {
  db: DB;
  log: FastifyBaseLogger;
  /** Sync one connection (`syncTrConnection` / `syncIbkrConnection` with its dependencies bound). */
  sync: (connection: Row) => Promise<{ status: string }>;
}

/**
 * Matches a connection only while the sweep still holds the claim it took at `claimedAt`.
 * Nobody can take a claim over before its lease ends, so until then a set `syncing` is ours
 * (a credential save may have bumped `updatedAt`); afterwards only an untouched row is.
 */
function claimHeld(
  table: typeof trConnections | typeof ibkrConnections,
  id: string,
  claimedAt: Date,
) {
  const leaseRuns = Date.now() - claimedAt.getTime() < SYNC_CLAIM_LEASE_MS;
  return and(
    eq(table.id, id),
    eq(table.syncing, true),
    leaseRuns ? undefined : eq(table.updatedAt, claimedAt),
  );
}

/**
 * One connection's sync, isolated so that nothing it throws stops the sweep. A throw is logged
 * and recorded on the connection (`recordFailure` also clears `syncing`). `releaseUnrecorded`
 * clears `syncing` when that record fails, `releaseSynced` after a sync that returned.
 */
async function syncOne(
  broker: "tr" | "ibkr",
  connectionId: string,
  log: FastifyBaseLogger,
  steps: {
    sync: () => Promise<{ status: string }>;
    recordFailure: (lastError: string) => Promise<unknown>;
    releaseUnrecorded: () => Promise<unknown>;
    releaseSynced: () => Promise<unknown>;
  },
): Promise<void> {
  const release = async (step: () => Promise<unknown>) => {
    try {
      await step();
    } catch (err) {
      log.error({ connectionId, err }, `${broker} sync claim not released`);
    }
  };
  try {
    const result = await steps.sync();
    if (result.status === "connected") {
      log.info({ connectionId, result }, `${broker} sync complete`);
    } else {
      log.warn({ connectionId, result }, `${broker} sync non-connected`);
    }
  } catch (err) {
    log.error({ connectionId, err }, `${broker} sync failed`);
    try {
      await steps.recordFailure(sanitizeConnectionError(err));
    } catch (updateErr) {
      log.error({ connectionId, err: updateErr }, `${broker} sync failure not recorded`);
      await release(steps.releaseUnrecorded);
    }
    return;
  }
  await release(steps.releaseSynced);
}

/**
 * The Trade Republic sync worker. With a `targetId` (the manual-sync job) only that connection
 * is synced; without one (the hourly cron) every syncable connection is.
 */
export async function runTrSyncSweep(
  { db, log, sync }: SweepDeps<TrConnectionRow>,
  targetId?: string,
): Promise<void> {
  try {
    // The hourly sweep also turns an abandoned renew back into `expired` (see the helper).
    if (!targetId) await reapAbandonedPairings(db);
    const conns = await db
      .select()
      .from(trConnections)
      .where(
        targetId
          ? and(eq(trConnections.id, targetId), trSyncable())
          : // No `syncing` filter here: the claim below skips a fresh claim and takes over
            // one older than the lease, which a filtered row would never reach.
            trSyncable(),
      );
    if (targetId && conns.length === 0) {
      // No longer syncable: no run will follow, so drop the route's claim.
      await db
        .update(trConnections)
        .set({ syncing: false, updatedAt: new Date() })
        .where(eq(trConnections.id, targetId));
    }
    for (let conn of conns) {
      // Claim the connection atomically, exactly like the manual route does. The cron
      // sweep used to only *read* `syncing = false`, so two sweeps (or a sweep and a
      // manual sync) could sync the same connection at once — the collector's
      // read-modify-write then raced itself and left an orphan anchor import behind.
      if (!targetId) {
        // Eligibility is re-checked and the row re-read by the claim itself: earlier syncs in
        // this loop take time, and a renew may have replaced the session or status since.
        const [claimed] = await db
          .update(trConnections)
          .set({ syncing: true, updatedAt: new Date() })
          .where(
            and(
              eq(trConnections.id, conn.id),
              trSyncable(),
              or(
                eq(trConnections.syncing, false),
                lt(trConnections.updatedAt, new Date(Date.now() - SYNC_CLAIM_LEASE_MS)),
              ),
            ),
          )
          .returning();
        if (!claimed) continue; // another worker got there first
        conn = claimed;
      }
      // A targeted run clears its connection whatever happens to the claim. The cron writes
      // only while it still holds its own: the lease can expire mid-run and another worker
      // can claim the connection.
      const claimedAt = conn.updatedAt;
      const own = () =>
        targetId ? eq(trConnections.id, conn.id) : claimHeld(trConnections, conn.id, claimedAt);
      const release = () =>
        db.update(trConnections).set({ syncing: false, updatedAt: new Date() }).where(own());
      // After a sync that returned. A targeted run releases only the claim it started with,
      // untouched: a sync that cleared its own flag may already have been followed by a new
      // claim, which `own()` (the id alone) would clear under that run.
      const releaseSynced = targetId
        ? () =>
            db
              .update(trConnections)
              .set({ syncing: false, updatedAt: new Date() })
              .where(and(eq(trConnections.id, conn.id), eq(trConnections.updatedAt, claimedAt)))
        : release;
      await syncOne("tr", conn.id, log, {
        sync: () => sync(conn),
        recordFailure: (lastError) =>
          db
            .update(trConnections)
            .set({ lastError, syncing: false, updatedAt: new Date() })
            .where(own()),
        releaseUnrecorded: release,
        // Release the claim so the frontend poller sees a terminal state.
        releaseSynced,
      });
    }
  } catch (err) {
    // On unexpected failure, clear the syncing flag for the targeted connection so the
    // frontend doesn't spin forever. All-connections errors log but don't flip syncing.
    if (targetId) {
      try {
        await db
          .update(trConnections)
          .set({ syncing: false, updatedAt: new Date() })
          .where(eq(trConnections.id, targetId));
      } catch {
        // best-effort
      }
    }
    log.error({ err }, "tr sync failed");
  }
}

/** The Interactive Brokers sync worker; `targetId` as in {@link runTrSyncSweep}. */
export async function runIbkrSyncSweep(
  { db, log, sync }: SweepDeps<IbkrConnectionRow>,
  targetId?: string,
): Promise<void> {
  try {
    const conns = await db
      .select()
      .from(ibkrConnections)
      .where(targetId ? and(eq(ibkrConnections.id, targetId), ibkrSyncable()) : ibkrSyncable());
    if (targetId && conns.length === 0) {
      // No longer syncable: no run will follow, so drop the route's claim.
      await db
        .update(ibkrConnections)
        .set({ syncing: false, updatedAt: new Date() })
        .where(eq(ibkrConnections.id, targetId));
    }
    for (let conn of conns) {
      // The cron claims each connection like the TR sweep, so it can't run beside a manual
      // sync. A targeted job's claim was already taken by the route.
      if (!targetId) {
        const [claimed] = await db
          .update(ibkrConnections)
          .set({ syncing: true, updatedAt: new Date() })
          .where(
            and(
              eq(ibkrConnections.id, conn.id),
              ibkrSyncable(),
              or(
                eq(ibkrConnections.syncing, false),
                lt(ibkrConnections.updatedAt, new Date(Date.now() - SYNC_CLAIM_LEASE_MS)),
              ),
            ),
          )
          .returning();
        if (!claimed) continue;
        conn = claimed;
      }
      // A targeted run clears its connection whatever happens to the claim. The cron writes
      // only while it still holds its own: the lease can expire mid-run and another worker
      // can claim the connection.
      const claimedAt = conn.updatedAt;
      const own = () =>
        targetId ? eq(ibkrConnections.id, conn.id) : claimHeld(ibkrConnections, conn.id, claimedAt);
      const release = () =>
        db.update(ibkrConnections).set({ syncing: false, updatedAt: new Date() }).where(own());
      // After a sync that returned. A targeted run releases only the claim it started with,
      // untouched: a sync that cleared its own flag may already have been followed by a new
      // claim, which `own()` (the id alone) would clear under that run.
      const releaseSynced = targetId
        ? () =>
            db
              .update(ibkrConnections)
              .set({ syncing: false, updatedAt: new Date() })
              .where(and(eq(ibkrConnections.id, conn.id), eq(ibkrConnections.updatedAt, claimedAt)))
        : release;
      await syncOne("ibkr", conn.id, log, {
        sync: () => sync(conn),
        recordFailure: (lastError) =>
          db
            .update(ibkrConnections)
            .set({ lastError, syncing: false, updatedAt: new Date() })
            .where(own()),
        releaseUnrecorded: release,
        // Release the claim so the frontend poller sees a terminal state.
        releaseSynced,
      });
    }
  } catch (err) {
    if (targetId) {
      try {
        await db
          .update(ibkrConnections)
          .set({ syncing: false, updatedAt: new Date() })
          .where(eq(ibkrConnections.id, targetId));
      } catch {
        // best-effort
      }
    }
    log.error({ err }, "ibkr sync failed");
  }
}
