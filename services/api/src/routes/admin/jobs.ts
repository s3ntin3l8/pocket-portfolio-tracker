import type { FastifyInstance } from "fastify";
import { and, eq, gte, inArray, lte, max, sql } from "drizzle-orm";
import { adminAuditLog } from "@portfolio/db";
import {
  JOB_RETENTION_MS,
  nextRun,
  summarizeJobRuns,
  type JobRow,
} from "../../services/job-runs.js";
import {
  IBKR_SYNC_QUEUE,
  JOB_DESCRIPTORS,
  BACKFILL_STALE_QUEUE,
  BACKFILL_PORTFOLIO_QUEUE,
  getActiveBoss,
  triggerJob,
} from "../../services/scheduler.js";

/** The cron a job runs on: the IBKR sync's comes from config at startup, the rest are fixed. */
function cronOf(app: FastifyInstance, d: (typeof JOB_DESCRIPTORS)[number]): string {
  return d.name === IBKR_SYNC_QUEUE ? (app.config.IBKR_SYNC_CRON ?? d.cron) : d.cron;
}

const DAY_MS = 24 * 3600_000;
const MAX_WINDOW_MS = 30 * DAY_MS;

function rowsOf<T>(raw: unknown): T[] {
  return Array.isArray(raw) ? (raw as T[]) : ((raw as { rows?: T[] }).rows ?? []);
}

export function registerJobsRoutes(app: FastifyInstance) {
  /**
   * GET /admin/jobs/runs?from=&to=
   * Every scheduled job's runs, missed slots, lateness and next run over a window (default the last
   * 48 h and the next 24 h, at most 30 days), for the Admin timeline (docs/admin-jobs.md).
   * A sibling of `/admin/jobs`, not more fields on it: a 5-minute job has ~600 runs in the default
   * window, and `/admin/jobs` stays the cheap status call the page polls. Admin-only, read-only.
   */
  app.get<{ Querystring: { from?: string; to?: string } }>(
    "/admin/jobs/runs",
    { preHandler: app.requireAdmin },
    async (request, reply) => {
      const now = new Date();
      const from = request.query.from
        ? new Date(request.query.from)
        : new Date(now.getTime() - 2 * DAY_MS);
      const to = request.query.to ? new Date(request.query.to) : new Date(now.getTime() + DAY_MS);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
        return reply.code(400).send({ error: "invalid_window" });
      }
      if (to.getTime() - from.getTime() > MAX_WINDOW_MS) {
        return reply.code(400).send({ error: "window_too_long", maxDays: 30 });
      }
      const schedulerAvailable = getActiveBoss() !== null;
      const names = JOB_DESCRIPTORS.map((d) => d.name);

      // The schedule pg-boss actually runs (cron and timezone, the IBKR override included); a
      // missing table or row falls back to the descriptor's cron in UTC.
      const schedules = new Map<string, { cron: string; tz: string; createdOn: Date | null }>();
      const rowsByName = new Map<string, JobRow[]>();
      // Missed slots are judged only from what was actually read: a failed job query must not
      // turn every slot of every job into a false "missed".
      let jobsLoaded = false;
      let schedulesLoaded = false;
      if (schedulerAvailable) {
        try {
          const raw = await app.db.execute(sql`
            SELECT name, cron, timezone, created_on FROM pgboss.schedule WHERE name IN ${names}
          `);
          for (const r of rowsOf<{
            name: string;
            cron: string;
            timezone: string | null;
            created_on: string | null;
          }>(raw)) {
            schedules.set(r.name, {
              cron: r.cron,
              tz: r.timezone || "UTC",
              createdOn: r.created_on ? new Date(r.created_on) : null,
            });
          }
          schedulesLoaded = true;
        } catch (err) {
          app.log.warn({ err }, "admin job runs: schedule query failed");
        }
        try {
          // Rows created from the window's start to its end plus the longest slot tolerance, so a
          // run started just after a slot near the end is still matched to it. Only the error's
          // message leaves the database, never its stack or the job's data.
          const until = new Date(to.getTime() + 15 * 60_000);
          const raw = await app.db.execute(sql`
            SELECT id, name, state, created_on, started_on, completed_on, singleton_key,
                   COALESCE(output->>'message', output->'value'->>'message') AS error_message
            FROM pgboss.job
            WHERE name IN ${names}
              AND created_on >= ${from.toISOString()} AND created_on <= ${until.toISOString()}
            ORDER BY created_on
          `);
          for (const r of rowsOf<{
            id: string;
            name: string;
            state: string;
            created_on: string;
            started_on: string | null;
            completed_on: string | null;
            singleton_key: string | null;
            error_message: string | null;
          }>(raw)) {
            const list = rowsByName.get(r.name) ?? [];
            list.push({
              id: String(r.id),
              state: r.state,
              createdOn: new Date(r.created_on),
              startedOn: r.started_on ? new Date(r.started_on) : null,
              completedOn: r.completed_on ? new Date(r.completed_on) : null,
              singletonKey: r.singleton_key,
              errorMessage: r.error_message,
            });
            rowsByName.set(r.name, list);
          }
          jobsLoaded = true;
        } catch (err) {
          app.log.warn({ err }, "admin job runs: job query failed");
        }
      }

      // Admin triggers (to tell them from a user's own backfill) and cron changes (judge missed
      // slots only after the latest), from the audit log. Triggers: the window plus a minute
      // each side; cron changes: only the latest per job up to the window's end.
      const adminTriggers = new Map<string, Date[]>();
      const cronChangedAt = new Map<string, Date>();
      let auditsLoaded = false;
      if (schedulerAvailable) {
        try {
          const until = new Date(to.getTime() + 60_000);
          const triggers = await app.db
            .select({ target: adminAuditLog.target, at: adminAuditLog.at })
            .from(adminAuditLog)
            .where(
              and(
                eq(adminAuditLog.action, "trigger_job"),
                inArray(adminAuditLog.target, names),
                gte(adminAuditLog.at, new Date(from.getTime() - 60_000)),
                lte(adminAuditLog.at, until),
              ),
            );
          for (const a of triggers) {
            adminTriggers.set(a.target, [...(adminTriggers.get(a.target) ?? []), a.at]);
          }
          const changes = await app.db
            .select({ target: adminAuditLog.target, at: max(adminAuditLog.at) })
            .from(adminAuditLog)
            .where(
              and(
                eq(adminAuditLog.action, "schedule_changed"),
                inArray(adminAuditLog.target, names),
                lte(adminAuditLog.at, until),
              ),
            )
            .groupBy(adminAuditLog.target);
          for (const c of changes) if (c.at) cronChangedAt.set(c.target, new Date(c.at));
          auditsLoaded = true;
        } catch (err) {
          app.log.warn({ err }, "admin job runs: audit query failed");
        }
      }

      // Slots older than pg-boss's retention have no row either way: never judged missed.
      const retentionFrom = new Date(now.getTime() - JOB_RETENTION_MS);
      const jobs = JOB_DESCRIPTORS.map((d) => {
        const sched = schedules.get(d.name);
        const cron = sched?.cron ?? cronOf(app, d);
        const tz = sched?.tz ?? "UTC";
        const judgeFrom =
          // Judged only when every floor was read: a failed schedule or audit read would drop
          // the creation or cron-change floor and turn new slots into false misses.
          schedulerAvailable && jobsLoaded && schedulesLoaded && auditsLoaded
            ? new Date(
                Math.max(
                  from.getTime(),
                  retentionFrom.getTime(),
                  sched?.createdOn?.getTime() ?? 0,
                  cronChangedAt.get(d.name)?.getTime() ?? 0,
                ),
              )
            : null;
        return {
          name: d.name,
          label: d.label,
          cron,
          timezone: tz,
          nextRunAt: nextRun(cron, tz, now)?.toISOString() ?? null,
          missedJudgedFrom: judgeFrom?.toISOString() ?? null,
          ...summarizeJobRuns({
            name: d.name,
            cron,
            tz,
            rows: rowsByName.get(d.name) ?? [],
            window: { from, to },
            now,
            judgeFrom,
            adminTriggers: adminTriggers.get(d.name),
          }),
        };
      });
      return {
        schedulerAvailable,
        window: { from: from.toISOString(), to: to.toISOString() },
        now: now.toISOString(),
        jobs,
      };
    },
  );

  app.get("/admin/jobs", { preHandler: app.requireAdmin }, async () => {
    const boss = getActiveBoss();
    const schedulerAvailable = boss !== null;

    type JobRow = {
      name: string;
      lastRunAt: string | null;
      lastStatus: "completed" | "failed" | null;
      inProgress: number;
    };

    let liveRows: JobRow[] = [];
    // backfill-stale-history fans out onto backfill-portfolio (see #745); track that
    // queue's in-flight count too even though it's not itself a JOB_DESCRIPTOR (it isn't
    // directly user-triggerable) so the admin UI can show real fan-out progress instead
    // of the trigger silently looking "done" the moment the planner job completes.
    let fanOutRemaining = 0;
    if (schedulerAvailable) {
      try {
        const queueNames: string[] = [
          ...JOB_DESCRIPTORS.map((j) => j.name),
          BACKFILL_PORTFOLIO_QUEUE,
        ];
        // #748: for queues that only run on a cron schedule, exclude `created`-state
        // rows from the in-flight count. A cron queue with a 5-minute cadence almost
        // always has at least one `created` row sitting in the queue waiting for a
        // worker — counting those as "in flight" would misreport queue depth as
        // active work. For user-triggerable queues (`backfill-stale-history`) and
        // fan-out children (`backfill-portfolio`) we keep the full count so a
        // freshly-triggered job that hasn't started yet is still visible.
        // Base on all three states so the no-flags fallback is naturally correct
        // (count everything), then conditionally exclude cron-queue `created` rows.
        const cronOnlyActiveInFlightNames: string[] = JOB_DESCRIPTORS.filter(
          (j) => (j as { cronOnlyActiveInFlight?: boolean }).cronOnlyActiveInFlight === true,
        ).map((j) => j.name);
        // `NOT IN ()` is always true in Postgres, so an empty list correctly
        // results in no exclusion — all three states count for all queues.
        const excludeCreatedForCron =
          cronOnlyActiveInFlightNames.length > 0
            ? sql`AND NOT (state = 'created' AND name IN ${cronOnlyActiveInFlightNames})`
            : sql``;
        type JobStatusRow = {
          name: string;
          last_completed: string | null;
          last_failed: string | null;
          in_progress: number;
        };
        const rawResult = await app.db.execute<JobStatusRow>(sql`
          SELECT
            name,
            MAX(completed_on) FILTER (WHERE state = 'completed') AS last_completed,
            MAX(completed_on) FILTER (WHERE state = 'failed')    AS last_failed,
            COUNT(*) FILTER (
              WHERE state IN ('active', 'retry', 'created')
              ${excludeCreatedForCron}
            ) AS in_progress
          FROM pgboss.job
          WHERE name IN ${queueNames}
            AND (completed_on > NOW() - INTERVAL '30 days' OR completed_on IS NULL)
          GROUP BY name
        `);
        const rows: JobStatusRow[] = Array.isArray(rawResult)
          ? (rawResult as JobStatusRow[])
          : ((rawResult as unknown as { rows: JobStatusRow[] }).rows ?? []);
        liveRows = rows.map((r) => {
          const c = r.last_completed ? new Date(r.last_completed).toISOString() : null;
          const f = r.last_failed ? new Date(r.last_failed).toISOString() : null;
          const inProgress = Number(r.in_progress) || 0;
          if (!c && !f) return { name: r.name, lastRunAt: null, lastStatus: null, inProgress };
          const lastRunAt = c && f ? (c > f ? c : f) : (c ?? f);
          const lastStatus: "completed" | "failed" = c && (!f || c >= f) ? "completed" : "failed";
          return { name: r.name, lastRunAt, lastStatus, inProgress };
        });
        fanOutRemaining =
          liveRows.find((r) => r.name === BACKFILL_PORTFOLIO_QUEUE)?.inProgress ?? 0;
      } catch (err) {
        app.log.warn({ err }, "admin jobs status query failed");
      }
    }

    const liveMap = new Map(liveRows.map((r) => [r.name, r]));

    // The schedule's own timezone, as `/admin/jobs/runs` reads it (pg-boss defaults to UTC).
    const scheduleTz = new Map<string, string>();
    if (schedulerAvailable) {
      try {
        const raw = await app.db.execute(sql`SELECT name, timezone FROM pgboss.schedule`);
        for (const r of rowsOf<{ name: string; timezone: string | null }>(raw)) {
          if (r.timezone) scheduleTz.set(r.name, r.timezone);
        }
      } catch (err) {
        app.log.warn({ err }, "admin jobs schedule query failed");
      }
    }

    const now = new Date();
    const jobs = JOB_DESCRIPTORS.map((d) => ({
      name: d.name,
      label: d.label,
      description: d.description,
      cron: cronOf(app, d),
      // From the cron in the schedule's timezone (UTC by default); null when it does not parse.
      nextRunAt:
        nextRun(cronOf(app, d), scheduleTz.get(d.name) ?? "UTC", now)?.toISOString() ?? null,
      supportsForce: (d as { supportsForce?: boolean }).supportsForce ?? false,
      lastRunAt: liveMap.get(d.name)?.lastRunAt ?? null,
      lastStatus: liveMap.get(d.name)?.lastStatus ?? null,
      inProgress: liveMap.get(d.name)?.inProgress ?? 0,
      ...(d.name === BACKFILL_STALE_QUEUE ? { fanOutRemaining } : {}),
    }));

    return { schedulerAvailable, jobs };
  });

  app.post(
    "/admin/jobs/:name/trigger",
    { preHandler: app.requireAdmin },
    async (request, reply) => {
      const { name } = request.params as { name: string };
      const knownNames = new Set<string>(JOB_DESCRIPTORS.map((j) => j.name));
      if (!knownNames.has(name)) {
        return reply.code(404).send({ error: "unknown_job" });
      }

      const query = request.query as Record<string, string> | null;
      const body = request.body as Record<string, unknown> | null;
      const force = Boolean(query?.force === "1" || query?.force === "true" || body?.force);
      // Optional scope for force mode (currently only meaningful to backfill-stale-history,
      // see #745) — a full re-backfill of every user's every portfolio is what exceeded
      // pg-boss's handler timeout at platform scale; scoping to one user is the cheap
      // escape hatch for "I just need to re-check my own data" without touching everyone.
      const userId =
        typeof query?.userId === "string"
          ? query.userId
          : typeof body?.userId === "string"
            ? body.userId
            : undefined;
      // Separate from `force` on purpose: a forced backfill does not re-ask a feed that is
      // cooling down as dead (delisted/bankrupt symbols); this opts back in.
      const retryDeadFeeds = Boolean(
        query?.retryDeadFeeds === "1" || query?.retryDeadFeeds === "true" || body?.retryDeadFeeds,
      );
      const payload: Record<string, unknown> = {
        ...(force ? { force: true } : {}),
        ...(retryDeadFeeds ? { retryDeadFeeds: true } : {}),
        ...(userId ? { userId } : {}),
      };

      const result = await triggerJob(name, payload);
      if (!result.queued) {
        if (result.alreadyInFlight) {
          return reply.code(409).send({ error: "already_in_flight" });
        }
        return reply.code(503).send({ error: "scheduler_unavailable" });
      }

      await app.db.insert(adminAuditLog).values({
        actorSub: request.user!.authSub,
        action: "trigger_job",
        target: name,
        meta: Object.keys(payload).length > 0 ? payload : null,
      });

      return { queued: true, name, ...payload };
    },
  );
}
