import type { AdminJob } from "@portfolio/api-client";
import { nextOccurrence, occurrences, parseCron, shortestInterval } from "@/lib/cron";

/**
 * What the Admin overview says about each background job, derived from what `GET /admin/jobs`
 * returns today: the cron, the last run (completed or failed), and the in-flight counts. That
 * response has no run history (`GET /admin/jobs/runs` does, for the opened panel only), so "late"
 * and "missed" are derived from the cron and the last run, and a job is
 * only called late when that derivation is sound:
 *
 * - the cron parses (`lib/cron.ts`, UTC like pg-boss),
 * - the job has a last run (the API looks back 30 days; `null` is "never ran", not "late"),
 * - nothing for it is in flight,
 * - and a scheduled time after the last run is more than `LATE_GRACE_MS` in the past.
 *
 * Shared by the Admin page (attention strip, timeline, jobs table, phone tile) and the Settings
 * page's Admin status, so both count the same jobs as failed and late.
 */

/** A run that started on time can take a while to finish (the last run is its completion). */
export const LATE_GRACE_MS = 15 * 60_000;

export type JobState = "running" | "failed" | "late" | "ok" | "never" | "unscheduled";

export interface JobHealth {
  job: AdminJob;
  state: JobState;
  /** Scheduled times since the last run that have no run (only when `late`). */
  missed: Date[];
  /** The next scheduled time after `now`, or null without a readable cron. */
  next: Date | null;
  lastRun: Date | null;
  /** Fan-out work still queued (backfill), else the job's own in-flight count. */
  remaining: number;
}

export function jobHealth(job: AdminJob, now: Date): JobHealth {
  const cron = parseCron(job.cron);
  const lastRun = job.lastRunAt ? new Date(job.lastRunAt) : null;
  const next = cron ? nextOccurrence(cron, now) : null;
  const inFlight = (job.inProgress ?? 0) + (job.fanOutRemaining ?? 0);
  const remaining = job.fanOutRemaining ?? job.inProgress ?? 0;
  const base = { job, next, lastRun, remaining, missed: [] as Date[] };

  if (inFlight > 0) return { ...base, state: "running" };
  if (job.lastStatus === "failed") return { ...base, state: "failed" };
  if (!cron) return { ...base, state: lastRun ? "ok" : "unscheduled" };
  if (!lastRun) return { ...base, state: "never" };

  const missed = occurrences(
    cron,
    // Strictly after the last run: the run that finished then covers its own scheduled time.
    new Date(lastRun.getTime() + 1),
    new Date(now.getTime() - LATE_GRACE_MS),
  );
  return missed.length > 0 ? { ...base, state: "late", missed } : { ...base, state: "ok" };
}

/** Attention first (failed, late), then running, then the rest by next run. */
export function sortJobs(health: JobHealth[]): JobHealth[] {
  const rank: Record<JobState, number> = {
    failed: 0,
    late: 1,
    running: 2,
    ok: 3,
    never: 3,
    unscheduled: 3,
  };
  return [...health].sort(
    (a, b) =>
      rank[a.state] - rank[b.state] ||
      (a.next?.getTime() ?? Infinity) - (b.next?.getTime() ?? Infinity),
  );
}

export interface JobsSummary {
  total: number;
  failed: number;
  late: number;
  running: number;
  /** Everything else: on time, never ran, or without a schedule. */
  scheduled: number;
  /** The scheduled job that runs next. */
  nextUp: JobHealth | null;
}

export function summarizeJobs(health: JobHealth[]): JobsSummary {
  const count = (s: JobState) => health.filter((h) => h.state === s).length;
  const rest = health.filter((h) => !["failed", "late", "running"].includes(h.state));
  const nextUp =
    rest.filter((h) => h.next).sort((a, b) => a.next!.getTime() - b.next!.getTime())[0] ?? null;
  return {
    total: health.length,
    failed: count("failed"),
    late: count("late"),
    running: count("running"),
    scheduled: rest.length,
    nextUp,
  };
}

/** What the Admin Jobs pill flags (#1416), worst first, or null when nothing is wrong. */
export type JobsAlert =
  { kind: "failed"; count: number } | { kind: "late"; count: number } | { kind: "schedulerOff" };

/**
 * Failed jobs first, then late ones, then a stopped scheduler. Null when nothing is wrong, and
 * when the jobs did not load (`health` null): a failed load must not read as a stopped scheduler.
 */
export function jobsAlert(
  health: JobHealth[] | null,
  schedulerAvailable: boolean,
): JobsAlert | null {
  if (!health) return null;
  const summary = summarizeJobs(health);
  if (summary.failed > 0) return { kind: "failed", count: summary.failed };
  if (summary.late > 0) return { kind: "late", count: summary.late };
  if (!schedulerAvailable) return { kind: "schedulerOff" };
  return null;
}

// ---------------------------------------------------------------------------------------------
// Timeline geometry (desktop lanes): one day back, half a day ahead.

export const TIMELINE_BACK_MS = 24 * 3_600_000;
export const TIMELINE_AHEAD_MS = 12 * 3_600_000;
/** Above this many runs in the window a lane is drawn as a dense band, not single ticks. */
const DENSE_TICKS = 48;

export interface TimelineLane {
  health: JobHealth;
  /** Scheduled times in the window, as fractions 0..1 of its width. */
  ticks: number[];
  /** The schedule is so frequent that the ticks merge into a band. */
  dense: boolean;
  /** The last run's position, or null when it is before the window (`lastBefore`). */
  last: number | null;
  /** The last run happened before the window opened. */
  lastBefore: boolean;
  /** The next run's position, or null when it is after the window. */
  next: number | null;
  /** The missed span, from the first missed run to now. */
  missedFrom: number | null;
}

export interface Timeline {
  start: Date;
  end: Date;
  /** Where "now" sits, 0..1. */
  now: number;
  /** Hour marks every 4 hours (UTC), with the day's start marked as a day label. */
  marks: { at: number; time: Date; day: boolean }[];
  lanes: TimelineLane[];
}

export function buildTimeline(health: JobHealth[], now: Date): Timeline {
  const start = new Date(now.getTime() - TIMELINE_BACK_MS);
  const end = new Date(now.getTime() + TIMELINE_AHEAD_MS);
  const span = end.getTime() - start.getTime();
  const pos = (d: Date) => (d.getTime() - start.getTime()) / span;
  const inside = (d: Date | null) => d !== null && d >= start && d <= end;

  const marks: Timeline["marks"] = [];
  const step = 4 * 3_600_000;
  for (let t = Math.ceil(start.getTime() / step) * step; t <= end.getTime(); t += step) {
    const time = new Date(t);
    marks.push({ at: pos(time), time, day: time.getUTCHours() === 0 });
  }

  const lanes = health.map((h): TimelineLane => {
    const cron = parseCron(h.job.cron);
    const runs = cron ? occurrences(cron, start, end, 2000) : [];
    const interval = cron ? shortestInterval(cron, start) : null;
    const dense = runs.length > DENSE_TICKS || (interval !== null && interval * DENSE_TICKS < span);
    return {
      health: h,
      ticks: dense ? [] : runs.map(pos),
      dense,
      last: inside(h.lastRun) ? pos(h.lastRun!) : null,
      lastBefore: h.lastRun !== null && h.lastRun < start,
      next: inside(h.next) ? pos(h.next!) : null,
      missedFrom: h.missed.length ? pos(h.missed[0]! < start ? start : h.missed[0]!) : null,
    };
  });

  return { start, end, now: pos(now), marks, lanes };
}
