/**
 * GET /admin/jobs/runs: runs, missed slots, lateness and the per-job cap over a window, against
 * seeded pg-boss rows. The scheduler is mocked as available (pg-boss never starts under PGlite);
 * the clock is frozen so every slot is absolute. PGlite runs in-process and reads the same faked
 * clock for `NOW()`, so `/admin/jobs`' own 30-day filter sees the June rows as recent.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { sql } from "drizzle-orm";
import { adminJobRunsResponseSchema } from "@portfolio/schema";
import type * as Scheduler from "../../src/services/scheduler.js";

const bossState = { available: true };
vi.mock("../../src/services/scheduler.js", async () => {
  const actual = await vi.importActual<typeof Scheduler>("../../src/services/scheduler.js");
  return { ...actual, getActiveBoss: vi.fn(() => (bossState.available ? {} : null)) };
});

const { buildApp } = await import("../../src/app.js");
const { closeDb } = await import("../../src/db/client.js");

const ISSUER = "https://auth.test/application/o/portfolio-job-runs/";
const AUDIENCE = "portfolio-tracker";
const ADMIN_GROUP = "portfolio-admins";
const NOW = "2026-06-10T12:00:00.000Z";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
let privateKey: CryptoKey;

const token = (sub: string, groups?: string[]) =>
  new SignJWT({ email: `${sub}@example.com`, ...(groups ? { groups } : {}) })
    .setProtectedHeader({ alg: "ES256" })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);

async function runs(url = "/admin/jobs/runs") {
  const res = await app.inject({
    method: "GET",
    url,
    headers: { authorization: `Bearer ${await token("job-runs-admin", [ADMIN_GROUP])}` },
  });
  return res;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const job = (body: any, name: string) => body.jobs.find((j: { name: string }) => j.name === name);

describe("GET /admin/jobs/runs", () => {
  beforeAll(async () => {
    const kp = await generateKeyPair("ES256");
    privateKey = kp.privateKey;
    process.env.AUTHENTIK_ISSUER = ISSUER;
    process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
    process.env.AUTHENTIK_ADMIN_GROUP = ADMIN_GROUP;
    process.env.RATE_LIMIT_MAX = "10000";
    app = await buildApp({ authKey: kp.publicKey });
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });

    await app.db.execute(sql`CREATE SCHEMA IF NOT EXISTS pgboss`);
    await app.db.execute(sql`
      CREATE TABLE pgboss.job (
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        name text NOT NULL,
        state text NOT NULL,
        created_on timestamptz NOT NULL,
        started_on timestamptz,
        completed_on timestamptz,
        singleton_key text,
        output jsonb
      )`);
    await app.db.execute(sql`
      CREATE TABLE pgboss.schedule (
        name text NOT NULL, cron text NOT NULL, timezone text, created_on timestamptz
      )`);
    // refresh-prices (*/5) was scheduled at 10:58, so only its slots from then on are judged.
    await app.db.execute(sql`
      INSERT INTO pgboss.schedule (name, cron, timezone, created_on) VALUES
        ('refresh-prices', '*/5 * * * *', 'UTC', '2026-06-10T10:58:00Z')`);
    await app.db.execute(sql`
      INSERT INTO pgboss.job (name, state, created_on, started_on, completed_on, singleton_key, output) VALUES
        ('daily-snapshot', 'completed', '2026-06-08T22:00:05Z', '2026-06-08T22:00:06Z', '2026-06-08T22:01:00Z', NULL, NULL),
        ('refresh-prices', 'failed', '2026-06-10T11:00:01Z', '2026-06-10T11:00:02Z', '2026-06-10T11:00:09Z', NULL,
          '{"message": "fetch failed https://api.example.test/q?api_token=SECRET123 Bearer abc.def", "stack": "at x"}'),
        ('refresh-prices', 'active', '2026-06-10T11:55:02Z', '2026-06-10T11:55:03Z', NULL, NULL, NULL),
        ('refresh-prices', 'completed', '2026-06-10T11:57:00Z', '2026-06-10T11:57:01Z', '2026-06-10T11:57:30Z',
          'refresh-prices:{"force":true}', NULL)`);
    // The Admin trigger behind the 11:57 refresh-prices run (written right after it was queued).
    await app.db.execute(sql`
      INSERT INTO admin_audit_log (actor_sub, action, target, at) VALUES
        ('admin', 'trigger_job', 'refresh-prices', '2026-06-10T11:57:01Z')`);
    // tr-sync (hourly): the 10:00 slot produced no cron row; a user's own sync (keyed
    // tr-sync:<connection>) at 10:05 must not fill it. 11:00 ran on schedule.
    // backfill-stale-history: a user's own backfill (triggerJob's key, no Admin audit row) and
    // a run that timed out (pg-boss stores that failure as { value: { message } }).
    await app.db.execute(sql`
      INSERT INTO pgboss.job (name, state, created_on, started_on, completed_on, singleton_key, output) VALUES
        ('tr-sync', 'completed', '2026-06-10T10:05:00Z', '2026-06-10T10:05:01Z', '2026-06-10T10:05:10Z',
          'tr-sync:6f1c', NULL),
        ('tr-sync', 'completed', '2026-06-10T11:00:03Z', '2026-06-10T11:00:04Z', '2026-06-10T11:00:20Z', NULL, NULL),
        ('backfill-stale-history', 'completed', '2026-06-10T09:00:00Z', '2026-06-10T09:00:01Z', '2026-06-10T09:01:00Z',
          'backfill-stale-history:{"force":true,"userId":"u1"}', NULL),
        ('backfill-stale-history', 'failed', '2026-06-10T05:00:02Z', '2026-06-10T05:00:03Z', '2026-06-10T05:05:03Z',
          NULL, '{"value": {"message": "job timed out"}}')`);
    // scrape-antam (every 4 h) had its cron changed at 06-10 09:30: nothing before is judged.
    await app.db.execute(sql`
      INSERT INTO admin_audit_log (actor_sub, action, target, at) VALUES
        ('system', 'schedule_changed', 'scrape-antam', '2026-06-10T09:30:00Z')`);
    // intraday-snapshot (*/15): 60 runs from 2026-06-09 21:00, every 15 minutes, to 11:45 today.
    await app.db.execute(sql`
      INSERT INTO pgboss.job (name, state, created_on, started_on, completed_on)
      SELECT 'intraday-snapshot', 'completed',
             '2026-06-09T21:00:00Z'::timestamptz + make_interval(mins => 15 * k),
             '2026-06-09T21:00:01Z'::timestamptz + make_interval(mins => 15 * k),
             '2026-06-09T21:00:20Z'::timestamptz + make_interval(mins => 15 * k)
      FROM generate_series(0, 59) AS k`);
  });

  afterAll(async () => {
    vi.useRealTimers();
    await app.close();
    await closeDb();
    delete process.env.AUTHENTIK_ISSUER;
    delete process.env.AUTHENTIK_AUDIENCE;
    delete process.env.AUTHENTIK_ADMIN_GROUP;
    delete process.env.RATE_LIMIT_MAX;
  });

  it("is admin-only", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/admin/jobs/runs",
      headers: { authorization: `Bearer ${await token("job-runs-user")}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it("defaults to the last 48 h and the next 24 h, and bounds the window", async () => {
    const body = adminJobRunsResponseSchema.parse((await runs()).json());
    expect(body.window).toEqual({
      from: "2026-06-08T12:00:00.000Z",
      to: "2026-06-11T12:00:00.000Z",
    });
    expect((await runs("/admin/jobs/runs?from=nope")).statusCode).toBe(400);
    expect(
      (await runs("/admin/jobs/runs?from=2026-06-10T00:00:00Z&to=2026-06-09T00:00:00Z")).statusCode,
    ).toBe(400);
    const tooLong = await runs(
      "/admin/jobs/runs?from=2026-04-01T00:00:00Z&to=2026-06-10T00:00:00Z",
    );
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.json()).toEqual({ error: "window_too_long", maxDays: 30 });
  });

  it("flags a missed daily slot and the job as late since it; gives the next run", async () => {
    const snap = job((await runs()).json(), "daily-snapshot");
    // Slots 06-08 22:00 (run at 22:00:05) and 06-09 22:00 (no run, tolerance 15 min passed).
    expect(snap.runs).toHaveLength(1);
    expect(snap.runs[0]).toMatchObject({ status: "completed", trigger: "scheduled", error: null });
    expect(snap.missed).toEqual([
      { from: "2026-06-09T22:00:00.000Z", to: "2026-06-09T22:00:00.000Z", count: 1 },
    ]);
    expect(snap.late).toBe(true);
    expect(snap.lateSince).toBe("2026-06-09T22:00:00.000Z");
    expect(snap.nextRunAt).toBe("2026-06-10T22:00:00.000Z");
    expect(snap.upcoming).toEqual(["2026-06-10T22:00:00.000Z"]);
  });

  it("lists failed (scrubbed), running and manual runs; misses only judged since the schedule", async () => {
    const prices = job((await runs()).json(), "refresh-prices");
    expect(prices.timezone).toBe("UTC");
    expect(prices.missedJudgedFrom).toBe("2026-06-10T10:58:00.000Z");
    expect(
      prices.runs.map((r: { status: string; trigger: string }) => [r.status, r.trigger]),
    ).toEqual([
      ["completed", "manual"],
      ["running", "scheduled"],
      ["failed", "scheduled"],
    ]);
    const failed = prices.runs[2];
    expect(failed.error).toBe(
      "fetch failed https://api.example.test/q?api_token=[Redacted] Bearer [Redacted]",
    );
    expect(failed.finishedAt).toBe("2026-06-10T11:00:09.000Z");
    expect(prices.runs[1].finishedAt).toBeNull();
    // 11:05 … 11:50 had no run (10 slots); 11:55 ran; 12:00 is still inside its tolerance.
    expect(prices.missed).toEqual([
      { from: "2026-06-10T11:05:00.000Z", to: "2026-06-10T11:50:00.000Z", count: 10 },
    ]);
    expect(prices.late).toBe(false);
  });

  it("a user's own sync fills no slot; a user's backfill is not an Admin trigger", async () => {
    const body = (await runs()).json();
    const tr = job(body, "tr-sync");
    expect(
      tr.runs.map((r: { createdAt: string; trigger: string }) => [r.createdAt, r.trigger]),
    ).toEqual([
      ["2026-06-10T11:00:03.000Z", "scheduled"],
      ["2026-06-10T10:05:00.000Z", "other"],
    ]);
    // No schedule row: judged from the window start. Hourly slots 06-08 12:00 … 06-10 10:00
    // (46 h + 1 = 47) had no cron run; the range ends at 10:00 because the user's 10:05 sync
    // did not fill that slot. 11:00 ran on schedule.
    expect(tr.missed).toEqual([
      { from: "2026-06-08T12:00:00.000Z", to: "2026-06-10T10:00:00.000Z", count: 47 },
    ]);
    const backfill = job(body, "backfill-stale-history");
    const own = backfill.runs.find(
      (r: { createdAt: string }) => r.createdAt === "2026-06-10T09:00:00.000Z",
    );
    expect(own.trigger).toBe("other");
    const timedOut = backfill.runs.find((r: { status: string }) => r.status === "failed");
    expect(timedOut.error).toBe("job timed out");
    // Its 05:00 slot ran (the timed-out run): not missed, not late.
    expect(backfill.late).toBe(false);
  });

  it("judges missed slots only after the latest cron change", async () => {
    const antam = job((await runs()).json(), "scrape-antam");
    expect(antam.missedJudgedFrom).toBe("2026-06-10T09:30:00.000Z");
    // Every 4 h: the only judged slot since 09:30 is 12:00, still within its tolerance.
    expect(antam.missed).toEqual([]);
    expect(antam.late).toBe(false);
  });

  it("a failed job query judges nothing missed", async () => {
    await app.db.execute(sql`ALTER TABLE pgboss.job RENAME TO job_moved`);
    try {
      const snap = job((await runs()).json(), "daily-snapshot");
      expect(snap.runs).toEqual([]);
      expect(snap.missed).toEqual([]);
      expect(snap.late).toBe(false);
      expect(snap.missedJudgedFrom).toBeNull();
    } finally {
      await app.db.execute(sql`ALTER TABLE pgboss.job_moved RENAME TO job`);
    }
  });

  it("a failed schedule or audit read judges nothing missed", async () => {
    for (const table of ["pgboss.schedule", "admin_audit_log"]) {
      const [schema, name] = table.includes(".") ? table.split(".") : ["public", table];
      await app.db.execute(sql.raw(`ALTER TABLE ${schema}.${name} RENAME TO ${name}_moved`));
      try {
        const res = await runs();
        expect(res.statusCode).toBe(200);
        const snap = job(res.json(), "daily-snapshot");
        expect(snap.missed).toEqual([]);
        expect(snap.late).toBe(false);
        expect(snap.missedJudgedFrom).toBeNull();
      } finally {
        await app.db.execute(sql.raw(`ALTER TABLE ${schema}.${name}_moved RENAME TO ${name}`));
      }
    }
  });

  it("caps the runs listed per job and summarises the rest per hour", async () => {
    const intraday = job((await runs()).json(), "intraday-snapshot");
    expect(intraday.runs).toHaveLength(50);
    expect(intraday.runsTruncated).toBe(true);
    // The 10 oldest of 60: 21:00 … 23:15 on 06-09 → 4 + 4 + 2.
    expect(intraday.hourly).toEqual([
      { hour: "2026-06-09T21:00:00.000Z", count: 4, failed: 0 },
      { hour: "2026-06-09T22:00:00.000Z", count: 4, failed: 0 },
      { hour: "2026-06-09T23:00:00.000Z", count: 2, failed: 0 },
    ]);
    // No schedule row: judged from the window start. 06-08 12:00 … 06-09 20:45 = 132 slots.
    expect(intraday.missed).toEqual([
      { from: "2026-06-08T12:00:00.000Z", to: "2026-06-09T20:45:00.000Z", count: 132 },
    ]);
    expect(intraday.late).toBe(false);
  });

  it("agrees with /admin/jobs on the last run, which also gives the next run", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/admin/jobs",
      headers: { authorization: `Bearer ${await token("job-runs-admin", [ADMIN_GROUP])}` },
    });
    const snap = job(res.json(), "daily-snapshot");
    expect(snap.lastRunAt).toBe("2026-06-08T22:01:00.000Z");
    expect(snap.nextRunAt).toBe("2026-06-10T22:00:00.000Z");
  });

  it("without a scheduler: no runs and nothing judged missed", async () => {
    bossState.available = false;
    try {
      const body = (await runs()).json();
      expect(body.schedulerAvailable).toBe(false);
      const snap = job(body, "daily-snapshot");
      expect(snap.runs).toEqual([]);
      expect(snap.missed).toEqual([]);
      expect(snap.late).toBe(false);
      expect(snap.missedJudgedFrom).toBeNull();
      expect(snap.nextRunAt).toBe("2026-06-10T22:00:00.000Z");
    } finally {
      bossState.available = true;
    }
  });
});
