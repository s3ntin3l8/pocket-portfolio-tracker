"use client";

import * as React from "react";
import type { AdminJob, AdminJobRunsResponse, ApiClient } from "@portfolio/api-client";
import { useInterval } from "@/lib/use-interval";

/** The slice of the API client the jobs view needs (injectable for tests). */
export type AdminJobsClient = Pick<
  ApiClient,
  "getAdminJobs" | "triggerAdminJob" | "getAdminJobRuns"
>;

export interface PendingRun {
  priorLastRunAt: string | null;
  timedOut?: boolean;
  /** In-flight count on the job's own queue, as of the last poll. */
  inProgress?: number;
  /** Fan-out work (backfill-stale-history → backfill-portfolio, #745), as of the last poll. */
  fanOutRemaining?: number;
}

export const POLL_INTERVAL_MS = 3_000;
/** How often the jobs list reloads while nothing was started from this page. */
export const IDLE_REFRESH_MS = 60_000;
/**
 * Safety net, not the expected completion time: a job that reports in-flight work keeps polling
 * past it; this only trips for a job that reports no progress at all (an older API build, or one
 * genuinely wedged). About two minutes at the 3s interval.
 */
export const MAX_POLLS = 40;

/**
 * The run history (`GET /admin/jobs/runs`, default window) behind each job's disclosure. One
 * response covers every job, so it is shared; it is loaded when a job is first opened (not with
 * the page), and again once a run started from this page finishes (its pending entry goes).
 */
function useJobHistory(client: AdminJobsClient, pending: Record<string, PendingRun>) {
  const [state, setState] = React.useState<{
    data: AdminJobRunsResponse | null;
    error: unknown;
  }>({ data: null, error: null });
  const opened = React.useRef(new Set<string>());
  const latest = React.useRef(0);
  const pendingNames = React.useRef<string[]>([]);

  const reload = React.useCallback(async () => {
    const request = ++latest.current;
    setState((s) => (s.error ? { ...s, error: null } : s));
    try {
      const data = await client.getAdminJobRuns();
      if (request === latest.current) setState({ data, error: null });
    } catch (error) {
      if (request === latest.current) setState((s) => ({ ...s, error }));
    }
  }, [client]);

  const open = React.useCallback(
    (name: string) => {
      if (opened.current.has(name)) return;
      opened.current.add(name);
      void reload();
    },
    [reload],
  );

  React.useEffect(() => {
    const names = Object.keys(pending);
    const finished = pendingNames.current.some((n) => !names.includes(n));
    pendingNames.current = names;
    if (finished && opened.current.size > 0) void reload();
  }, [pending, reload]);

  return { ...state, open, reload };
}

export type JobHistory = ReturnType<typeof useJobHistory>;

/**
 * The jobs list plus "Run now": a trigger marks the job pending and the list polls every 3s
 * (only while the tab is visible, `useInterval`) until the job's in-flight work is gone and its
 * last run has moved. One instance serves the attention strip, the timeline and the table, so a
 * run started in one shows as queued in all of them.
 */
export function useJobRuns(client: AdminJobsClient, initialJobs: AdminJob[], enabled = true) {
  const [jobs, setJobs] = React.useState(initialJobs);
  const [pending, setPending] = React.useState<Record<string, PendingRun>>({});
  const [busy, setBusy] = React.useState<Record<string, "run" | "force">>({});
  const [failed, setFailed] = React.useState<Record<string, boolean>>({});
  const pollCounts = React.useRef<Record<string, number>>({});
  const jobsRef = React.useRef(jobs);
  React.useLayoutEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);

  const hasPending = Object.values(pending).some((e) => !e.timedOut);

  useInterval(
    async () => {
      let fresh: AdminJob[];
      try {
        fresh = (await client.getAdminJobs()).jobs;
      } catch {
        return;
      }
      setPending((prev) => {
        const next = { ...prev };
        for (const [name, entry] of Object.entries(prev)) {
          if (entry.timedOut) continue;
          const job = fresh.find((j) => j.name === name);
          if (!job) {
            delete next[name];
            delete pollCounts.current[name];
            continue;
          }
          const inProgress = job.inProgress ?? 0;
          const fanOutRemaining = job.fanOutRemaining ?? 0;
          const remaining = inProgress + fanOutRemaining;
          if (remaining === 0 && job.lastRunAt !== entry.priorLastRunAt) {
            delete next[name];
            delete pollCounts.current[name];
            continue;
          }
          // Any reported in-flight work resets the counter: a large fan-out can hold a flat
          // count for many polls while it really works.
          pollCounts.current[name] = remaining > 0 ? 0 : (pollCounts.current[name] ?? 0) + 1;
          next[name] =
            pollCounts.current[name] >= MAX_POLLS
              ? { ...entry, timedOut: true }
              : { ...entry, inProgress, fanOutRemaining };
        }
        return next;
      });
      setJobs((prev) => prev.map((job) => fresh.find((f) => f.name === job.name) ?? job));
    },
    // Idle, the list still refreshes once a minute: "late" is judged against a ticking now, so a
    // last run that is never reloaded would turn every frequent job late on a page left open.
    hasPending ? POLL_INTERVAL_MS : enabled ? IDLE_REFRESH_MS : null,
  );

  /** Queue a run; resolves true once the API accepted it. */
  const run = React.useCallback(
    async (name: string, force = false): Promise<boolean> => {
      setFailed((f) => ({ ...f, [name]: false }));
      setBusy((b) => ({ ...b, [name]: force ? "force" : "run" }));
      try {
        await client.triggerAdminJob(name, force ? { force: true } : undefined);
        const prior = jobsRef.current.find((j) => j.name === name)?.lastRunAt ?? null;
        pollCounts.current[name] = 0;
        setPending((p) => ({ ...p, [name]: { priorLastRunAt: prior } }));
        return true;
      } catch {
        setFailed((f) => ({ ...f, [name]: true }));
        return false;
      } finally {
        setBusy((b) => {
          const next = { ...b };
          delete next[name];
          return next;
        });
      }
    },
    [client],
  );

  const history = useJobHistory(client, pending);

  return { jobs, pending, busy, failed, run, history };
}

export type JobRuns = ReturnType<typeof useJobRuns>;
