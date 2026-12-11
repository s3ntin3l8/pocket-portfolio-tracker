import { describe, expect, it } from "vitest";
import type { AdminJob } from "@portfolio/api-client";
import { describeCron, nextOccurrence, occurrences, parseCron, shortestInterval } from "@/lib/cron";
import {
  buildTimeline,
  jobHealth,
  jobsAlert,
  LATE_GRACE_MS,
  sortJobs,
  summarizeJobs,
} from "@/lib/admin-jobs-health";

const at = (iso: string) => new Date(iso);
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

function job(over: Partial<AdminJob>): AdminJob {
  return {
    name: "x",
    label: "X",
    description: "",
    cron: "0 3 * * *",
    lastRunAt: null,
    lastStatus: null,
    inProgress: 0,
    ...over,
  };
}

describe("parseCron", () => {
  it("reads the job schedules the API uses", () => {
    for (const expr of [
      "*/5 * * * *",
      "0 22 * * *",
      "0 */4 * * *",
      "15 0 * * *",
      "0 1,16 * * *",
      "0 6 * * 1",
      "0 4 * * 0",
    ]) {
      expect(parseCron(expr), expr).not.toBeNull();
    }
  });

  it("refuses what it cannot read instead of guessing", () => {
    for (const expr of [null, "", "  ", "61 * * * *", "nonsense"]) {
      expect(parseCron(expr), String(expr)).toBeNull();
    }
  });

  it("reads what pg-boss reads, a six-field schedule (seconds first) included", () => {
    const c = parseCron("0 0 2 * * *")!;
    expect(c).not.toBeNull();
    expect(nextOccurrence(c, at("2026-12-06T10:00:00Z"))?.toISOString()).toBe(
      "2026-12-07T02:00:00.000Z",
    );
  });
});

describe("occurrences", () => {
  it("lists UTC times in a window, inclusive", () => {
    const c = parseCron("0 */4 * * *")!;
    expect(occurrences(c, at("2026-12-06T08:00:00Z"), at("2026-12-06T16:00:00Z")).map(iso)).toEqual(
      ["2026-12-06T08:00:00.000Z", "2026-12-06T12:00:00.000Z", "2026-12-06T16:00:00.000Z"],
    );
    expect(occurrences(c, at("2026-12-06T16:00:00Z"), at("2026-12-06T08:00:00Z"))).toEqual([]);
  });

  it("finds the next run and the shortest interval", () => {
    expect(iso(nextOccurrence(parseCron("0 6 * * 1")!, at("2026-12-06T10:00:00Z")))).toBe(
      "2026-12-07T06:00:00.000Z",
    );
    const c = parseCron("0 1,16 * * *")!;
    expect(shortestInterval(c, at("2026-12-06T00:00:00Z"))).toBe(9 * 3_600_000);
    expect(shortestInterval(parseCron("0 0 1 1 *")!, at("2026-12-06T00:00:00Z"))).toBeNull();
  });
});

describe("describeCron", () => {
  it("names the common shapes and leaves the rest to the cron itself", () => {
    expect(describeCron("*/5 * * * *")).toEqual({ kind: "everyMinutes", n: 5 });
    expect(describeCron("0 * * * *")).toEqual({ kind: "hourly" });
    expect(describeCron("0 */4 * * *")).toEqual({ kind: "everyHours", n: 4 });
    expect(describeCron("0 22 * * *")).toEqual({ kind: "daily" });
    expect(describeCron("0 1,16 * * *")).toEqual({ kind: "twiceDaily" });
    expect(describeCron("0 6 * * 1")).toEqual({ kind: "weekly", weekday: 1 });
    expect(describeCron("0 4 * * 7")).toEqual({ kind: "weekly", weekday: 0 });
    for (const odd of [null, "0 0 1 * *", "* 3 * * *", "0 1-3 * * *", "0 0 * * 1-5", "x"]) {
      expect(describeCron(odd), String(odd)).toBeNull();
    }
  });
});

describe("jobHealth", () => {
  const now = at("2026-12-06T16:02:00Z");

  it("calls a job late only after a scheduled run is past the grace period", () => {
    const h = jobHealth(
      job({ cron: "0 */4 * * *", lastRunAt: "2026-12-06T08:01:00Z", lastStatus: "completed" }),
      now,
    );
    expect(h.state).toBe("late");
    expect(h.missed.map(iso)).toEqual(["2026-12-06T12:00:00.000Z"]);
    expect(iso(h.next)).toBe("2026-12-06T20:00:00.000Z");

    // 16:00 is only 2 minutes ago: within the grace period, not yet missed.
    const fresh = jobHealth(
      job({ cron: "0 */4 * * *", lastRunAt: "2026-12-06T12:01:00Z", lastStatus: "completed" }),
      now,
    );
    expect(fresh.state).toBe("ok");
    expect(LATE_GRACE_MS).toBe(15 * 60_000);
  });

  it("never guesses: no last run, no cron or an unreadable cron are not late", () => {
    expect(jobHealth(job({ lastRunAt: null }), now).state).toBe("never");
    expect(jobHealth(job({ cron: null }), now).state).toBe("unscheduled");
    expect(jobHealth(job({ cron: null, lastRunAt: "2026-01-01T00:00:00Z" }), now).state).toBe("ok");
    expect(jobHealth(job({ cron: "bad", lastRunAt: "2026-01-01T00:00:00Z" }), now).state).toBe(
      "ok",
    );
  });

  it("puts running before failed, and failed before late", () => {
    const failed = job({ lastStatus: "failed", lastRunAt: "2026-11-01T03:00:00Z" });
    expect(jobHealth(failed, now).state).toBe("failed");
    expect(jobHealth({ ...failed, inProgress: 1 }, now).state).toBe("running");
    const fan = jobHealth({ ...failed, inProgress: 0, fanOutRemaining: 3 }, now);
    expect(fan.state).toBe("running");
    expect(fan.remaining).toBe(3);
  });

  it("sorts and summarizes", () => {
    const list = [
      job({
        name: "ok",
        cron: "0 22 * * *",
        lastRunAt: "2026-12-05T22:00:30Z",
        lastStatus: "completed",
      }),
      job({
        name: "soon",
        cron: "*/5 * * * *",
        lastRunAt: "2026-12-06T16:00:10Z",
        lastStatus: "completed",
      }),
      job({ name: "fail", lastStatus: "failed", lastRunAt: "2026-12-06T03:00:00Z" }),
      job({ name: "run", inProgress: 1 }),
      job({
        name: "late",
        cron: "0 */4 * * *",
        lastRunAt: "2026-12-06T08:01:00Z",
        lastStatus: "completed",
      }),
    ].map((j) => jobHealth(j, now));
    expect(sortJobs(list).map((h) => h.job.name)).toEqual(["fail", "late", "run", "soon", "ok"]);
    const s = summarizeJobs(list);
    expect(s).toMatchObject({ total: 5, failed: 1, late: 1, running: 1, scheduled: 2 });
    expect(s.nextUp?.job.name).toBe("soon");
    expect(summarizeJobs([]).nextUp).toBeNull();
  });
});

describe("buildTimeline", () => {
  const now = at("2026-12-06T16:00:00Z");

  it("spans a day back and half a day ahead, with 4-hour marks and day starts", () => {
    const tl = buildTimeline([], now);
    expect(iso(tl.start)).toBe("2026-12-05T16:00:00.000Z");
    expect(iso(tl.end)).toBe("2026-12-07T04:00:00.000Z");
    expect(tl.now).toBeCloseTo(24 / 36);
    expect(tl.marks.filter((m) => m.day).map((m) => iso(m.time))).toEqual([
      "2026-12-06T00:00:00.000Z",
      "2026-12-07T00:00:00.000Z",
    ]);
  });

  it("places runs, a dense band for frequent jobs, an old last run and the missed span", () => {
    const health = [
      job({
        name: "dense",
        cron: "*/5 * * * *",
        lastRunAt: "2026-12-06T15:55:00Z",
        lastStatus: "completed",
      }),
      job({
        name: "weekly",
        cron: "0 6 * * 1",
        lastRunAt: "2026-11-30T06:01:00Z",
        lastStatus: "completed",
      }),
      job({
        name: "late",
        cron: "0 */4 * * *",
        lastRunAt: "2026-12-06T08:01:00Z",
        lastStatus: "completed",
      }),
    ].map((j) => jobHealth(j, now));
    const [dense, weekly, late] = buildTimeline(health, now).lanes;
    expect(dense!.dense).toBe(true);
    expect(dense!.ticks).toEqual([]);
    expect(weekly!.lastBefore).toBe(true);
    expect(weekly!.last).toBeNull();
    expect(weekly!.next).toBeNull(); // Monday 06:00 is after the window
    expect(late!.ticks.length).toBe(10); // 16:00 … 04:00, both ends included
    expect(late!.missedFrom).toBeCloseTo(20 / 36);
    expect(late!.last).toBeCloseTo((16 + 1 / 60) / 36);
  });
});

describe("jobsAlert", () => {
  const h = (state: "failed" | "late" | "ok") => ({ state }) as never;

  it("flags failed jobs first, then late ones, then a stopped scheduler", () => {
    expect(jobsAlert([h("failed"), h("late")], true)).toEqual({ kind: "failed", count: 1 });
    expect(jobsAlert([h("late"), h("late")], true)).toEqual({ kind: "late", count: 2 });
    expect(jobsAlert([h("ok")], false)).toEqual({ kind: "schedulerOff" });
  });

  it("is null when nothing is wrong, and when the jobs did not load", () => {
    expect(jobsAlert([h("ok")], true)).toBeNull();
    // A failed load reports the scheduler as unavailable; it must not read as stopped.
    expect(jobsAlert(null, false)).toBeNull();
  });
});
