import { and, eq, lt, or } from "drizzle-orm";
import { trConnections } from "@portfolio/db";
import type { DB } from "../../db/client.js";
import {
  claimHeld,
  syncOne,
  targetConnectionId,
  trSyncable,
  type SweepDeps,
  type SyncJob,
  type TrConnectionRow,
} from "./broker-sync.js";
import { reapAbandonedPairings } from "./cleanup.js";
import { SYNC_CLAIM_LEASE_MS } from "./config.js";

export interface TrSyncDeps extends SweepDeps<TrConnectionRow> {
  /** Defaults to {@link reapAbandonedPairings}. */
  reap?: (db: DB) => Promise<unknown>;
}

/** Body of the Trade Republic sync queue worker. */
export async function runTrSyncJobs(jobs: SyncJob[], deps: TrSyncDeps): Promise<void> {
  await runTrSyncSweep(deps, targetConnectionId(jobs));
}

/**
 * The Trade Republic sync worker. With a `targetId` (the manual-sync job) only that connection
 * is synced; without one (the hourly cron) every syncable connection is.
 */
export async function runTrSyncSweep(
  { db, log, sync, now = () => new Date(), reap = reapAbandonedPairings }: TrSyncDeps,
  targetId?: string,
): Promise<void> {
  try {
    // The hourly sweep also turns an abandoned renew back into `expired` (see the helper).
    if (!targetId) await reap(db);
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
          .set({ syncing: true, updatedAt: now() })
          .where(
            and(
              eq(trConnections.id, conn.id),
              trSyncable(),
              or(
                eq(trConnections.syncing, false),
                lt(trConnections.updatedAt, new Date(now().getTime() - SYNC_CLAIM_LEASE_MS)),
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
        targetId
          ? eq(trConnections.id, conn.id)
          : claimHeld(trConnections, conn.id, claimedAt, now());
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
      } catch (cleanupErr) {
        log.error({ err: cleanupErr, connectionId: targetId }, "tr sync cleanup failed");
      }
    }
    log.error({ err }, "tr sync failed");
  }
}
