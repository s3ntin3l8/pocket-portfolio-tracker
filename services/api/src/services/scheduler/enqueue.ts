import type { PgBoss } from "pg-boss";
import type { FanOutSubJob } from "../backfill/fan-out.js";
import {
  BACKFILL_INSTRUMENT_QUEUE,
  BACKFILL_PORTFOLIO_QUEUE,
  BACKFILL_PORTFOLIO_SINGLETON_SECONDS,
  IBKR_SYNC_QUEUE,
  INSTRUMENT_META_QUEUE,
  INSTRUMENT_META_SINGLETON_SECONDS,
  RECOMPUTE_QUEUE,
  RECOMPUTE_SINGLETON_SECONDS,
  TR_SYNC_QUEUE,
} from "./config.js";

/** How long a trigger-job dedup key stands: long enough to absorb a double-click or an
 * admin trigger landing on top of the same job's own cron firing, short enough that a
 * genuinely repeated manual trigger a minute later isn't silently swallowed. */
const TRIGGER_SINGLETON_SECONDS = 30;

let activeBoss: PgBoss | null = null;

export function setActiveBoss(boss: PgBoss | null): void {
  activeBoss = boss;
}

export { activeBoss };

/** Return the active pg-boss instance, or null when the scheduler is not running. */
export function getActiveBoss(): PgBoss | null {
  return activeBoss;
}

function usesPglite(url: string): boolean {
  return !url || url.startsWith("pglite://");
}

export { usesPglite };

/**
 * Enqueue a manual run of a named job queue.
 * Returns `{ queued: true }` on success, `{ queued: false }` when pg-boss is unavailable
 * OR when this exact trigger already has one in flight (`alreadyInFlight: true` — see
 * below). An optional `payload` object is forwarded as the job data (e.g. `{ force: true }`).
 */
export async function triggerJob(
  name: string,
  payload: Record<string, unknown> = {},
): Promise<{ queued: boolean; alreadyInFlight?: boolean }> {
  if (!activeBoss) return { queued: false };
  const jobId = await activeBoss.send(name, payload, {
    // The dedup key includes the payload, not just `name` — a "force" trigger must not
    // silently collide with (and no-op behind) a plain trigger of the same job fired
    // moments earlier, or vice versa. Only a genuinely identical repeat within the
    // window collapses.
    singletonKey: `${name}:${JSON.stringify(payload)}`,
    singletonSeconds: TRIGGER_SINGLETON_SECONDS,
  });
  // pg-boss's send() returns null on a singleton-key collision — no job was actually
  // created. Reporting `queued: true` here would let the caller write a misleading
  // "triggered" audit log entry for a request that silently did nothing.
  if (jobId === null) return { queued: false, alreadyInFlight: true };
  return { queued: true };
}

/**
 * `alreadyQueued`: pg-boss dropped the send (same key, same time slot), so no job was created
 * for this call. The slot can be held by a finished job or by one that still has to finish;
 * `jobPending` is true for the latter, which then still relies on `syncing` and releases it.
 * It is also true when the job lookup fails: a pending job cannot be ruled out then.
 */
type EnqueueSyncResult = { queued: boolean; alreadyQueued?: boolean; jobPending?: boolean };

/** pg-boss job states in which the handler has still to run or to finish. */
const LIVE_JOB_STATES = new Set(["created", "retry", "active"]);

async function enqueueSync(queue: string, connectionId: string): Promise<EnqueueSyncResult> {
  if (!activeBoss) return { queued: false };
  const singletonKey = `${queue}:${connectionId}`;
  const jobId = await activeBoss.send(
    queue,
    { connectionId },
    { singletonKey, singletonSeconds: 30 },
  );
  if (jobId !== null) return { queued: true };
  let jobPending = true;
  try {
    const jobs = await activeBoss.findJobs(queue, { key: singletonKey });
    jobPending = jobs.some((job) => LIVE_JOB_STATES.has(job.state));
  } catch (err) {
    // Must not reject: the routes release the claim on a throw, and a queued or active job
    // may rely on it. A claim held for nothing expires with the sync lease.
    console.error(`[sync] job lookup failed for ${singletonKey}:`, err);
  }
  return { queued: false, alreadyQueued: true, jobPending };
}

/**
 * Enqueue a per-connection IBKR sync, deduplicated. Returns as {@link enqueueTrSync} does.
 */
export async function enqueueIbkrSync(connectionId: string): Promise<EnqueueSyncResult> {
  return enqueueSync(IBKR_SYNC_QUEUE, connectionId);
}

/**
 * Enqueue a per-connection TR sync, deduplicated so double-clicking doesn't queue two
 * concurrent syncs for the same connection. Returns `{ queued: true }` when the job was
 * enqueued, `{ queued: false }` when pg-boss is unavailable (caller falls back to inline),
 * and `{ queued: false, alreadyQueued: true, jobPending }` when pg-boss dropped the send
 * (the caller must not sync inline).
 */
export async function enqueueTrSync(connectionId: string): Promise<EnqueueSyncResult> {
  return enqueueSync(TR_SYNC_QUEUE, connectionId);
}

/**
 * Per-portfolio singleton key shared by the recompute and backfill-portfolio enqueues
 * (audit D8). pg-boss scopes uniqueness per queue, so this does not by itself serialize
 * the two queues — `withPortfolioLock` (portfolio-lock.ts) does that in the workers — but
 * one key namespace keeps `pgboss.job` rows greppable per portfolio.
 */
export const portfolioSingletonKey = (portfolioId: string): string => `portfolio:${portfolioId}`;

/**
 * Enqueue a history recompute for a portfolio.
 *
 * pg-boss `singletonSeconds` is a time-slot THROTTLE, not a debounce: the job is inserted
 * with `singleton_on = floor(now / window)` and any further send with the same key in the
 * same slot hits `ON CONFLICT DO NOTHING` and returns `null` — the dropped send's payload
 * is NOT merged into the queued job. So a later `fromDate` earlier than the queued one
 * would be lost (days never recomputed). When a send is dropped we therefore enqueue a
 * follow-up job, delayed past the slot, carrying this call's own `fromDate`. Follow-ups
 * for the same date dedupe among themselves.
 */
export async function enqueueRecompute(portfolioId: string, fromDate: string): Promise<void> {
  if (!activeBoss) return;
  try {
    const key = portfolioSingletonKey(portfolioId);
    const id = await activeBoss.send(
      RECOMPUTE_QUEUE,
      { portfolioId, fromDate },
      { singletonKey: key, singletonSeconds: RECOMPUTE_SINGLETON_SECONDS },
    );
    if (id === null) {
      await activeBoss.send(
        RECOMPUTE_QUEUE,
        { portfolioId, fromDate },
        {
          singletonKey: `${key}:follow:${fromDate}`,
          singletonSeconds: RECOMPUTE_SINGLETON_SECONDS,
          startAfter: RECOMPUTE_SINGLETON_SECONDS,
        },
      );
    }
  } catch (err) {
    // Non-fatal, but the snapshots stay stale until the nightly job.
    // Constant format string and no line breaks: both values come from request data.
    console.error(
      "[recompute] enqueue failed for portfolio %s from %s:",
      portfolioId.replace(/[\r\n]/g, ""),
      fromDate.replace(/[\r\n]/g, ""),
      err,
    );
  }
}

/**
 * Enqueue a per-portfolio backfill onto BACKFILL_PORTFOLIO_QUEUE, deduplicated per
 * portfolio so a force sweep landing on top of an already-queued/running heal for the
 * same portfolio collapses instead of duplicating. `fromDate`/`tailOnly` mirror
 * `BackfillOptions` (undefined `fromDate` means "from inception"; `tailOnly` suppresses
 * the max-range provider fallback for a heal that's only chasing the trailing edge).
 *
 * Returns whether the send actually succeeded. Unlike `enqueueRecompute`/
 * `enqueueInstrumentMetadata` (a debounce over an otherwise-idempotent nightly job, where
 * a send failure is only logged), this is the SOLE delivery mechanism for the
 * whole backfill fan-out — the caller (`backfillStalePortfolios`) counts this return value
 * into `SweepResult.queued`/`enqueueFailed` so a DB hiccup mid-loop shows up as a real
 * count instead of a "queued: N" log that overclaims how many portfolios were actually
 * enqueued.
 */
export async function enqueueBackfillPortfolio(
  portfolioId: string,
  fromDate?: string,
  tailOnly?: boolean,
  retryDeadFeeds?: boolean,
): Promise<boolean> {
  if (!activeBoss) return false;
  try {
    await activeBoss.send(
      BACKFILL_PORTFOLIO_QUEUE,
      { portfolioId, fromDate, tailOnly, ...(retryDeadFeeds ? { retryDeadFeeds } : {}) },
      {
        singletonKey: portfolioSingletonKey(portfolioId),
        singletonSeconds: BACKFILL_PORTFOLIO_SINGLETON_SECONDS,
      },
    );
    return true;
  } catch (err) {
    // The count alone (SweepResult.enqueueFailed) doesn't say WHY a send failed — no
    // fastify logger is threaded through this module, so this is the only place the
    // actual error is ever seen. console.error, not console.warn: a real backfill
    // silently never got enqueued for this portfolio.
    console.error(`[backfill] enqueue failed for portfolio ${portfolioId}:`, err);
    return false;
  }
}

/**
 * Enqueue one per-instrument fan-out sub-job onto BACKFILL_INSTRUMENT_QUEUE (#761/#773).
 * `singletonKey` is the coordination row's own id — not a throttle key, since
 * `planFanOut`'s idempotent upsert (see fan-out.ts) can legitimately REUSE the same
 * `backfillJobId` across a pg-boss retry of the portfolio job. Deliberately no
 * `singletonSeconds`: under pg-boss's default `standard` queue policy `singletonKey`
 * alone doesn't dedup (that needs a `short`/`singleton`/`stately`/`exclusive` policy) —
 * `singletonSeconds` is a time *throttle*, and pairing it with a reused key would make a
 * legitimate retry's re-send return `null` (job id) and silently never enqueue, turning
 * a recoverable retry into a guaranteed poll timeout. The key is still passed so
 * `pgboss.job` rows stay greppable by coordination row during an incident.
 *
 * Returns whether the send succeeded, mirroring `enqueueBackfillPortfolio` — this is
 * the sole delivery mechanism for the sub-job, so `runFanOut` (fan-out.ts) treats a
 * `false` as fatal rather than silently losing the sub-job.
 */
export async function enqueueBackfillInstrument(
  sub: FanOutSubJob & { portfolioId: string },
): Promise<boolean> {
  if (!activeBoss) return false;
  try {
    const jobId = await activeBoss.send(
      BACKFILL_INSTRUMENT_QUEUE,
      {
        backfillJobId: sub.backfillJobId,
        portfolioId: sub.portfolioId,
        instrumentId: sub.instrumentId,
        chunkStart: sub.chunkStart,
        chunkEnd: sub.chunkEnd,
        tailOnly: sub.tailOnly,
        ...(sub.retryDeadFeeds ? { retryDeadFeeds: true } : {}),
      },
      { singletonKey: sub.backfillJobId },
    );
    // pg-boss's send() returns null on a singleton-key collision — see the doc comment
    // above for why that shouldn't happen here under the standard policy, but treat it
    // as a failure rather than silently reporting success for a sub-job that was never
    // actually (re-)enqueued.
    return jobId !== null;
  } catch (err) {
    console.error(
      `[backfill] enqueue failed for instrument sub-job ${sub.backfillJobId} (instrument ${sub.instrumentId}):`,
      err,
    );
    return false;
  }
}

/**
 * Enqueue a sector-enrichment sweep, debounced so repeated dashboard requests
 * within a 6-hour window collapse to a single job execution. Fire-and-forget —
 * call with `void enqueueInstrumentMetadata()`.
 *
 * No-op when pg-boss is unavailable (PGlite / tests).
 */
export async function enqueueInstrumentMetadata(): Promise<void> {
  if (!activeBoss) return;
  try {
    await activeBoss.send(
      INSTRUMENT_META_QUEUE,
      {},
      { singletonKey: "sector-self-heal", singletonSeconds: INSTRUMENT_META_SINGLETON_SECONDS },
    );
  } catch (err) {
    console.error("[instrument-meta] enqueue failed:", err);
  }
}
