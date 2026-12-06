import { CronExpressionParser } from "cron-parser";

/** How long a scheduled slot may take to produce a run before it counts as missed. */
export const MISSED_TOLERANCE_MAX_MS = 15 * 60_000;
/** Runs listed one by one per job; the rest are summarised per hour. */
export const RUNS_CAP = 50;
/** pg-boss deletes a finished job after its queue's `deleteAfterSeconds` (default 7 days): a slot
 *  older than that has no row either way, so it can't be judged missed. */
export const JOB_RETENTION_MS = 7 * 24 * 3600_000;

export type RunStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type RunTrigger = "scheduled" | "manual" | "other";

export interface JobRow {
  id: string;
  state: string;
  createdOn: Date;
  startedOn: Date | null;
  completedOn: Date | null;
  singletonKey: string | null;
  errorMessage: string | null;
}

export interface Run {
  id: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  status: RunStatus;
  trigger: RunTrigger;
  /** Failed runs only: the error's message, secrets scrubbed, at most 300 characters. */
  error: string | null;
}

export interface HourBucket {
  /** Start of the hour (UTC, ISO). */
  hour: string;
  count: number;
  failed: number;
}

export interface MissedRange {
  /** First and last missed scheduled time of a run of consecutive missed slots. */
  from: string;
  to: string;
  count: number;
}

const STATUS: Record<string, RunStatus> = {
  created: "queued",
  retry: "queued",
  active: "running",
  completed: "completed",
  failed: "failed",
  cancelled: "cancelled",
};

/** Most slots one job's timeline walks (a minute cron over 30 days is 43,200). */
export const SLOT_LIMIT = 50_000;

/** Scheduled times of `cron` in `[from, to]` (inclusive), in `tz`; null when the expression or
 *  timezone does not parse. Bounded by `limit` (`SLOT_LIMIT` by default). */
export function cronSlots(
  cron: string,
  tz: string,
  from: Date,
  to: Date,
  limit = SLOT_LIMIT,
): Date[] | null {
  try {
    const it = CronExpressionParser.parse(cron, {
      currentDate: new Date(from.getTime() - 1),
      endDate: to,
      tz,
      strict: false,
    });
    const out: Date[] = [];
    while (it.hasNext() && out.length < limit) out.push(it.next().toDate());
    return out;
  } catch {
    return null;
  }
}

/** The next scheduled time after `now`, or null when the cron does not parse. */
export function nextRun(cron: string, tz: string, now: Date): Date | null {
  try {
    return CronExpressionParser.parse(cron, { currentDate: now, tz, strict: false })
      .next()
      .toDate();
  } catch {
    return null;
  }
}

/** A slot's tolerance: the time to the following slot, capped at 15 minutes. */
export function toleranceAfter(cron: string, tz: string, slot: Date): number {
  const next = nextRun(cron, tz, slot);
  const interval = next ? next.getTime() - slot.getTime() : MISSED_TOLERANCE_MAX_MS;
  return Math.min(interval, MISSED_TOLERANCE_MAX_MS);
}

/**
 * Scrub an error message before it leaves the API: bearer tokens, personal access tokens
 * (`pt_…`), credentials in a connection string, query-string values in URLs (a provider error can
 * carry its API key there), and `key=value` / `key: value` pairs whose key names a secret. The
 * logger redacts by field path and cannot reach inside a string, so this is its string-level
 * counterpart. Truncated to 300 characters.
 */
export function scrubErrorMessage(message: string): string {
  const scrubbed = message
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [Redacted]")
    .replace(/\bpt_[A-Za-z0-9_-]+/g, "pt_[Redacted]")
    // userinfo up to the LAST `@` before the host, so a password containing `@` or `/` goes
    // whole (a username holds neither; the password may hold both).
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s@/]*:[^\s]*@(?=[^\s@/]+(?:[:/]|\s|$))/gi, "$1[Redacted]@")
    .replace(/([?&][^=\s&#]+=)[^&\s#]+/g, "$1[Redacted]")
    // A quoted value goes whole; a bare one up to a delimiter. Key names may be compounds
    // (`access_token`, `client_secret`, `sessionToken`).
    .replace(
      /((?:[\w-]*(?:api[_-]?key|token|secret|password|passwd|authorization|cookie|access[_-]?key)[\w-]*|\bpin|\bphone)["']?\s*[:=]\s*)(?!\[Redacted\]|(?:Bearer|Basic)\s)("[^"]*"|'[^']*'|[^\s"',;&})\]]+)/gi,
      (_m, key: string, value: string) =>
        value.startsWith('"')
          ? `${key}"[Redacted]"`
          : value.startsWith("'")
            ? `${key}'[Redacted]'`
            : `${key}[Redacted]`,
    );
  return scrubbed.length > 300 ? `${scrubbed.slice(0, 297)}...` : scrubbed;
}

/**
 * A job's runs and its schedule over a window (docs/admin-jobs.md).
 *
 * - Each run's `trigger`: `manual` when it is an Admin trigger (`triggerJob`'s key, matched to an
 *   Admin `trigger_job` audit row); `scheduled` when pg-boss's cron created it (no singleton key)
 *   within a scheduled slot's tolerance; `other` otherwise (a user's own backfill or sync, a
 *   self-heal).
 * - `missed`: scheduled slots from `judgeFrom` on whose tolerance has passed with no run created
 *   inside it (one run per slot), collapsed into ranges of consecutive slots.
 * - `late`: the most recent slot whose tolerance has passed has no run; `lateSince` is the first
 *   slot of that trailing missed range.
 */
export function summarizeJobRuns(input: {
  name: string;
  cron: string | null;
  tz: string;
  rows: JobRow[];
  window: { from: Date; to: Date };
  now: Date;
  /** Missed slots are judged from here on (null: not judged, scheduler unavailable). */
  judgeFrom: Date | null;
  /** When an Admin triggered this job (`admin_audit_log` `trigger_job` rows). */
  adminTriggers?: Date[];
}) {
  const { name, cron, tz, now, window } = input;
  const rows = [...input.rows].sort((a, b) => a.createdOn.getTime() - b.createdOn.getTime());
  // `triggerJob` keys its jobs `<name>:<payload JSON>`. An Admin trigger and a user's own
  // backfill (`POST /me/jobs/backfill`) both use it; the audit log tells them apart: such a run is
  // `manual` when an Admin `trigger_job` row for this job was written within a minute of it (the
  // row is written right after the job is queued; one row per run).
  const triggered = (r: JobRow) => r.singletonKey?.startsWith(`${name}:{`) ?? false;
  const audits = [...(input.adminTriggers ?? [])].sort((a, b) => a.getTime() - b.getTime());
  const usedAudit = new Set<number>();
  const manual = new Set<string>();
  for (const r of rows) {
    if (!triggered(r)) continue;
    const t = r.createdOn.getTime();
    const i = audits.findIndex(
      (a, k) => !usedAudit.has(k) && a.getTime() >= t - 5_000 && a.getTime() <= t + 60_000,
    );
    if (i >= 0) {
      usedAudit.add(i);
      manual.add(r.id);
    }
  }

  // Slots from a tolerance before the window, so a run at the window's start still finds its
  // slot (those earlier slots are never judged missed: `judgeFrom` ≥ the window start).
  const slots = cron
    ? (cronSlots(
        cron,
        tz,
        new Date(window.from.getTime() - MISSED_TOLERANCE_MAX_MS),
        new Date(Math.min(now.getTime(), window.to.getTime())),
        SLOT_LIMIT,
      ) ?? [])
    : [];
  // A cron too dense for the window would lose its newest slots to the bound: then nothing is
  // judged (no missed, no late) rather than judging a truncated list.
  const judgeFrom = slots.length >= SLOT_LIMIT ? null : input.judgeFrom;
  // Match each slot to the first unmatched, non-manual run created within its tolerance: both
  // lists are in time order, so one pass with a pointer (a 5-minute job over 30 days is ~8,600
  // slots and as many runs).
  // Only a row pg-boss's cron created can fill a slot: those carry no singleton key (the
  // schedules set none), while every other enqueue path (Admin triggers, a user's sync or
  // backfill, a self-heal) sets one.
  const candidates = rows.filter((r) => r.singletonKey === null);
  const matched = new Set<string>();
  const missed: MissedRange[] = [];
  let lastMissedIndex = -2;
  let lastDueSlotMissed = false;
  let p = 0;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!;
    const end = slot.getTime() + toleranceAfter(cron!, tz, slot);
    while (p < candidates.length && candidates[p]!.createdOn.getTime() < slot.getTime()) p++;
    if (p < candidates.length && candidates[p]!.createdOn.getTime() < end) {
      matched.add(candidates[p]!.id);
      p++;
      lastDueSlotMissed = false;
      continue;
    }
    if (end > now.getTime()) continue; // still inside its tolerance
    if (judgeFrom === null || slot < judgeFrom) continue;
    const iso = slot.toISOString();
    if (lastMissedIndex === i - 1 && missed.length > 0) {
      const last = missed.at(-1)!;
      last.to = iso;
      last.count++;
    } else {
      missed.push({ from: iso, to: iso, count: 1 });
    }
    lastMissedIndex = i;
    lastDueSlotMissed = true;
  }
  // Late describes now: only a window that reaches the present can say so (a past window's
  // last slot says nothing about today).
  const late = judgeFrom !== null && window.to.getTime() >= now.getTime() && lastDueSlotMissed;

  const runs: Run[] = rows
    .filter((r) => r.createdOn >= window.from && r.createdOn <= window.to)
    .map((r): Run => {
      const status = STATUS[r.state] ?? "queued";
      return {
        id: r.id,
        createdAt: r.createdOn.toISOString(),
        startedAt: r.startedOn?.toISOString() ?? null,
        finishedAt:
          status === "completed" || status === "failed" || status === "cancelled"
            ? (r.completedOn?.toISOString() ?? null)
            : null,
        status,
        trigger: manual.has(r.id) ? "manual" : matched.has(r.id) ? "scheduled" : "other",
        error: status === "failed" && r.errorMessage ? scrubErrorMessage(r.errorMessage) : null,
      };
    })
    .reverse(); // newest first

  // Itemise the newest runs, those that did not complete first; the rest go into hour buckets.
  const priority = (r: Run) => (r.status === "completed" ? 1 : 0);
  const listed = [...runs]
    .sort((a, b) => priority(a) - priority(b) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, RUNS_CAP);
  const listedIds = new Set(listed.map((r) => r.id));
  const buckets = new Map<string, HourBucket>();
  for (const r of runs) {
    if (listedIds.has(r.id)) continue;
    const hour = `${r.createdAt.slice(0, 13)}:00:00.000Z`;
    const b = buckets.get(hour) ?? { hour, count: 0, failed: 0 };
    b.count++;
    if (r.status === "failed") b.failed++;
    buckets.set(hour, b);
  }

  return {
    runs: listed.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    runsTruncated: buckets.size > 0,
    hourly: [...buckets.values()].sort((a, b) => a.hour.localeCompare(b.hour)),
    missed,
    late,
    lateSince: late ? (missed.at(-1)?.from ?? null) : null,
    upcoming: cron
      ? (cronSlots(cron, tz, new Date(now.getTime() + 1), window.to, RUNS_CAP) ?? []).map((d) =>
          d.toISOString(),
        )
      : [],
  };
}
