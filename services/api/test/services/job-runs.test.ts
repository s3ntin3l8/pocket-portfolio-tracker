import { describe, it, expect } from "vitest";
import {
  cronSlots,
  nextRun,
  scrubErrorMessage,
  summarizeJobRuns,
  toleranceAfter,
} from "../../src/services/job-runs.js";

describe("scrubErrorMessage", () => {
  it("scrubs tokens, credentials in URLs and secret-named values, and truncates", () => {
    expect(scrubErrorMessage("auth failed: Bearer eyJ.abc.def")).toBe(
      "auth failed: Bearer [Redacted]",
    );
    expect(scrubErrorMessage("token pt_abcDEF123 rejected")).toBe("token pt_[Redacted] rejected");
    // pragma: allowlist nextline secret
    expect(scrubErrorMessage("connect postgres://app:s3cret@db:5432/x failed")).toBe(
      "connect postgres://[Redacted]@db:5432/x failed",
    );
    expect(scrubErrorMessage("GET https://x.test/a?symbol=A&apikey=K1 → 429")).toBe(
      "GET https://x.test/a?symbol=[Redacted]&apikey=[Redacted] → 429",
    );
    // pragma: allowlist nextline secret
    expect(scrubErrorMessage('bad config {"password": "hunter2", pin=1234}')).toBe(
      'bad config {"password": "[Redacted]", pin=[Redacted]}',
    );
    expect(scrubErrorMessage("x".repeat(400))).toHaveLength(300);
    // A password containing "/" (and "@") still goes whole.
    // pragma: allowlist nextline secret
    expect(scrubErrorMessage("connect postgres://app:pw/with@slash@db:5432/x failed")).toBe(
      "connect postgres://[Redacted]@db:5432/x failed",
    );
    // Compound names, Basic auth, a password containing "@", and a quoted value with spaces.
    expect(scrubErrorMessage("invalid api_token: SECRET123")).toBe("invalid api_token: [Redacted]");
    expect(scrubErrorMessage('{"access_token":"S1","refresh_token":"R3"}')).toBe(
      '{"access_token":"[Redacted]","refresh_token":"[Redacted]"}',
    );
    // pragma: allowlist nextline secret
    expect(scrubErrorMessage('{"client_secret":"S1"} sessionToken=S2')).toBe(
      '{"client_secret":"[Redacted]"} sessionToken=[Redacted]',
    );
    expect(scrubErrorMessage("Authorization: Basic dXNlcjpwYXNz")).toBe(
      "Authorization: Basic [Redacted]",
    );
    // pragma: allowlist nextline secret
    expect(scrubErrorMessage("connect postgres://user:p@ss@db:5432 down")).toBe(
      "connect postgres://[Redacted]@db:5432 down",
    );
    // pragma: allowlist nextline secret
    expect(scrubErrorMessage('password="my secret pass" rejected')).toBe(
      'password="[Redacted]" rejected',
    );
  });
});

describe("cron helpers", () => {
  it("lists slots, the next run and a slot's tolerance; an unparseable cron gives null", () => {
    const from = new Date("2026-06-10T10:00:00Z");
    const to = new Date("2026-06-10T10:20:00Z");
    expect(cronSlots("*/10 * * * *", "UTC", from, to)?.map((d) => d.toISOString())).toEqual([
      "2026-06-10T10:00:00.000Z",
      "2026-06-10T10:10:00.000Z",
      "2026-06-10T10:20:00.000Z",
    ]);
    expect(cronSlots("not a cron", "UTC", from, to)).toBeNull();
    expect(nextRun("not a cron", "UTC", from)).toBeNull();
    // Every 5 minutes: 5 minutes; daily: capped at 15 minutes.
    expect(toleranceAfter("*/5 * * * *", "UTC", from)).toBe(5 * 60_000);
    expect(toleranceAfter("0 22 * * *", "UTC", from)).toBe(15 * 60_000);
    // A timezone moves the slot: 22:00 in Jakarta is 15:00 UTC.
    expect(nextRun("0 22 * * *", "Asia/Jakarta", from)?.toISOString()).toBe(
      "2026-06-10T15:00:00.000Z",
    );
  });

  it("a window ending in the past lists its misses but is never late", () => {
    const base = {
      name: "x",
      cron: "0 * * * *",
      tz: "UTC",
      rows: [],
      now: new Date("2026-06-10T12:00:00Z"),
    };
    const past = summarizeJobRuns({
      ...base,
      window: { from: new Date("2026-06-06T00:00:00Z"), to: new Date("2026-06-08T00:00:00Z") },
      judgeFrom: new Date("2026-06-06T00:00:00Z"),
    });
    expect(past.missed).toEqual([
      { from: "2026-06-06T00:00:00.000Z", to: "2026-06-08T00:00:00.000Z", count: 49 },
    ]);
    expect(past).toMatchObject({ late: false, lateSince: null });
    const current = summarizeJobRuns({
      ...base,
      window: { from: new Date("2026-06-10T00:00:00Z"), to: new Date("2026-06-11T00:00:00Z") },
      judgeFrom: new Date("2026-06-10T00:00:00Z"),
    });
    expect(current.late).toBe(true);
  });

  it("a cron too dense for the bound is not judged", () => {
    const out = summarizeJobRuns({
      name: "x",
      cron: "* * * * * *",
      tz: "UTC",
      rows: [],
      window: { from: new Date("2026-06-10T00:00:00Z"), to: new Date("2026-06-11T00:00:00Z") },
      now: new Date("2026-06-10T23:00:00Z"),
      judgeFrom: new Date("2026-06-10T00:00:00Z"),
    });
    expect(out).toMatchObject({ missed: [], late: false });
  });

  it("a job without a cron has no slots, misses or upcoming runs", () => {
    const out = summarizeJobRuns({
      name: "x",
      cron: null,
      tz: "UTC",
      rows: [],
      window: { from: new Date("2026-06-10T00:00:00Z"), to: new Date("2026-06-11T00:00:00Z") },
      now: new Date("2026-06-10T12:00:00Z"),
      judgeFrom: new Date("2026-06-10T00:00:00Z"),
    });
    expect(out).toMatchObject({ runs: [], missed: [], late: false, upcoming: [] });
  });
});
