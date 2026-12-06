# Admin: background jobs

The scheduled jobs (pg-boss; `JOB_DESCRIPTORS` in `services/api/src/services/scheduler/config.ts`)
are on the Admin page. Two read-only, admin-only routes (`requireAdmin`) describe them, and one
triggers a job:

- `GET /admin/jobs`: each job's label, cron, last run (`lastRunAt`, `lastStatus`, from the last
  30 days), in-flight count and `nextRunAt` (the next time of its cron in UTC). Cheap: the page
  polls it.
- `GET /admin/jobs/runs?from=&to=`: the timeline, described below.
- `POST /admin/jobs/:name/trigger`: queue a run now (audited in `admin_audit_log`).

## Job runs (`GET /admin/jobs/runs`)

A window (default the last 48 hours and the next 24; `from`/`to` ISO timestamps, at most 30 days;
400 `invalid_window` / `window_too_long` otherwise). The response echoes the window used and
`now`. It is a sibling route rather than more fields on `/admin/jobs` because a 5-minute job has
about 600 runs in the default window. `services/api/src/services/job-runs.ts` computes it.

Per job:

- `cron` and `timezone`: the schedule pg-boss actually runs (`pgboss.schedule`, which includes
  the `IBKR_SYNC_CRON` override), else the descriptor's cron in UTC (pg-boss's default timezone).
- `nextRunAt` and `upcoming[]` (the scheduled times from now to the window's end, at most 50), from
  `cron-parser`, the parser pg-boss itself uses (pinned at pg-boss's version). A cron that does not
  parse gives `nextRunAt: null`.
- `runs[]`: the job's `pgboss.job` rows created in the window, newest first. Fields:
  - `status`: `queued` (created or retrying, not started), `running`, `completed`, `failed`,
    `cancelled`.
  - `trigger`: `manual` for an Admin trigger: the row carries the singleton key `triggerJob` sets
    (`<name>:<payload JSON>`) **and** an Admin `trigger_job` audit row for the job was written
    within a minute of it (one audit row per run). A user's own backfill (`POST /me/jobs/backfill`)
    uses the same key but writes `user_trigger_backfill`, so it is `other`. `scheduled` for a row
    pg-boss's cron created (it carries no singleton key: the schedules set none) within a
    scheduled slot's tolerance. `other` for anything else (a user's own sync, a self-heal, a
    backfill fan-out).
  - `error`: for a failed run, only the error's `message` (never its stack or the job's data; a
    run that timed out stores it as `{ value: { message } }`, which is read too). It
    is scrubbed before it leaves the API: bearer and `pt_` tokens, credentials in connection
    strings (up to the last `@`), Basic credentials, query-string values in URLs, and values of
    secret-named keys, compound names included (`password`, `access_token`, `client_secret`,
    `sessionToken`, `apiKey`, `pin`, `phone`, …; a quoted value whole) become `[Redacted]`. The logger redacts by field path and cannot
    reach into a string; this is its string-level counterpart. Truncated to 300 characters.
- **The cap:** at most 50 runs are listed, those that did not complete first, then the newest
  completed ones. The rest are counted per UTC hour in `hourly[]` (`{hour, count, failed}`), and
  `runsTruncated` is true.
- `missed[]`: scheduled slots that produced no run. A slot's **tolerance** is the time to the
  job's next slot, capped at 15 minutes. A slot is missed when its tolerance has passed and no run
  was created inside it. Only a cron-created run (no singleton key) can fill a slot, one slot each:
  an Admin trigger or a user's own sync never hides a missed slot.
  Consecutive missed slots are collapsed into `{from, to, count}`. Slots are judged only from
  `missedJudgedFrom` on, the latest of:
  - the window's start;
  - pg-boss's retention: finished jobs are deleted after 7 days (`deleteAfterSeconds`'s
    default), so an older slot has no row either way;
  - the schedule's creation;
  - the latest change of the job's cron. pg-boss's schedule upsert keeps `created_on` when the cron
    changes, so the scheduler (`scheduleTracked`, `services/scheduler/schedule-change.ts`) writes a
    `schedule_changed` audit row (actor `system`) when it schedules a cron that differs from the
    stored one; slots before it are not judged against the new cron.

  Nothing is judged without a scheduler (`schedulerAvailable: false`) or when the job, schedule
  or audit read failed (each floor must be known): `missedJudgedFrom` is then null, never a wall
  of false misses. Nor is a cron so dense that its slots in the window exceed `SLOT_LIMIT`
  (50,000): a truncated slot list would misjudge the newest slots.

- `late` / `lateSince`: the most recent slot whose tolerance has passed has no run; `lateSince` is
  the first slot of that trailing missed range. Only a window that reaches the present can be
  late: a window ending in the past still lists its misses, but `late` is false.

The queues use pg-boss's `standard` policy, so a cron send is not dropped while a previous run is
still going: a slot without a row really produced no job.

Not exposed over MCP (admin-only). Tests: `services/api/test/routes/admin-job-runs.test.ts`
(seeded `pgboss.job` rows: completed, failed, running, a manual trigger, missed slots, the cap,
no scheduler) and `services/api/test/services/job-runs.test.ts`.
