import { and, eq, isNotNull, or } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import { ibkrConnections, trConnections } from "@portfolio/db";
import type { DB } from "../../db/client.js";
import { sanitizeConnectionError } from "../../lib/sanitize-error.js";
import { SYNC_CLAIM_LEASE_MS } from "./config.js";

export type TrConnectionRow = typeof trConnections.$inferSelect;
export type IbkrConnectionRow = typeof ibkrConnections.$inferSelect;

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

export const trSyncable = () =>
  or(
    eq(trConnections.status, "connected"),
    and(eq(trConnections.status, "error"), isNotNull(trConnections.sessionEnc)),
  );

export const ibkrSyncable = () =>
  or(eq(ibkrConnections.status, "connected"), eq(ibkrConnections.status, "error"));

export interface SweepDeps<Row> {
  db: DB;
  log: FastifyBaseLogger;
  /** Sync one connection (`syncTrConnection` / `syncIbkrConnection` with its dependencies bound). */
  sync: (connection: Row) => Promise<{ status: string }>;
  /** Clock for the claim lease; defaults to the wall clock. */
  now?: () => Date;
}

/** A job of either sync queue; `connectionId` marks a manual sync of that one connection. */
export interface SyncJob {
  data: unknown;
}

export function targetConnectionId(jobs: SyncJob[]): string | undefined {
  const id = Array.isArray(jobs)
    ? (jobs[0]?.data as Record<string, unknown> | null | undefined)?.connectionId
    : undefined;
  return typeof id === "string" ? id : undefined;
}

/**
 * Matches a connection only while the sweep still holds the claim it took at `claimedAt`.
 * Nobody can take a claim over before its lease ends, so until then a set `syncing` is ours
 * (a credential save may have bumped `updatedAt`); afterwards only an untouched row is.
 */
export function claimHeld(
  table: typeof trConnections | typeof ibkrConnections,
  id: string,
  claimedAt: Date,
  now: Date,
) {
  const leaseRuns = now.getTime() - claimedAt.getTime() < SYNC_CLAIM_LEASE_MS;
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
export async function syncOne(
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
