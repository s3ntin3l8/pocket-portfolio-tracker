import { and, eq, isNotNull, lt, or } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import { ibkrConnections, trConnections } from "@portfolio/db";
import type { DB } from "../../db/client.js";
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
          : // Cron sweep: skip connections with a manual sync already in flight so the
            // hourly job can't race the collector read-modify-write against a user-
            // triggered sync. The targeted (manual) path is exempt — the route already
            // set `syncing` true for the very job we're now running.
            and(trSyncable(), eq(trConnections.syncing, false)),
      );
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
      try {
        const result = await sync(conn);
        if (result.status === "connected") {
          log.info({ connectionId: conn.id, result }, "tr sync complete");
        } else {
          log.warn({ connectionId: conn.id, result }, "tr sync non-connected");
        }
      } finally {
        if (!targetId) {
          // Release the claim so the frontend poller sees a terminal state — but only if
          // we still hold it. The lease can expire mid-run and another worker can claim
          // the connection; clearing `syncing` then would release *their* claim.
          await db
            .update(trConnections)
            .set({ syncing: false, updatedAt: new Date() })
            .where(and(eq(trConnections.id, conn.id), eq(trConnections.syncing, true)));
        }
      }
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
      try {
        const result = await sync(conn);
        if (result.status === "connected") {
          log.info({ connectionId: conn.id, result }, "ibkr sync complete");
        } else {
          log.warn({ connectionId: conn.id, result }, "ibkr sync non-connected");
        }
      } finally {
        if (!targetId) {
          await db
            .update(ibkrConnections)
            .set({ syncing: false, updatedAt: new Date() })
            .where(and(eq(ibkrConnections.id, conn.id), eq(ibkrConnections.syncing, true)));
        }
      }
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
