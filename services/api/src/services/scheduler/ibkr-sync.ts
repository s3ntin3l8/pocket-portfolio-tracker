import { and, eq, lt, or } from "drizzle-orm";
import { ibkrConnections } from "@portfolio/db";
import {
  claimHeld,
  ibkrSyncable,
  syncOne,
  targetConnectionId,
  type IbkrConnectionRow,
  type SweepDeps,
  type SyncJob,
} from "./broker-sync.js";
import { SYNC_CLAIM_LEASE_MS } from "./config.js";

/** Body of the Interactive Brokers sync queue worker. */
export async function runIbkrSyncJobs(
  jobs: SyncJob[],
  deps: SweepDeps<IbkrConnectionRow>,
): Promise<void> {
  await runIbkrSyncSweep(deps, targetConnectionId(jobs));
}

/** The Interactive Brokers sync worker; `targetId` as in the TR sweep (`tr-sync.ts`). */
export async function runIbkrSyncSweep(
  { db, log, sync, now = () => new Date() }: SweepDeps<IbkrConnectionRow>,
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
          .set({ syncing: true, updatedAt: now() })
          .where(
            and(
              eq(ibkrConnections.id, conn.id),
              ibkrSyncable(),
              or(
                eq(ibkrConnections.syncing, false),
                lt(ibkrConnections.updatedAt, new Date(now().getTime() - SYNC_CLAIM_LEASE_MS)),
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
        targetId
          ? eq(ibkrConnections.id, conn.id)
          : claimHeld(ibkrConnections, conn.id, claimedAt, now());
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
      } catch (cleanupErr) {
        log.error({ err: cleanupErr, connectionId: targetId }, "ibkr sync cleanup failed");
      }
    }
    log.error({ err }, "ibkr sync failed");
  }
}
