import { describe, expect, it } from "vitest";
import type { AccountHolder, AdminJob, Portfolio } from "@portfolio/api-client";
import {
  accountsSummary,
  serverNeedsAttention,
  serverStatus,
} from "../src/components/settings-page/status";
import { jobHealth, summarizeJobs } from "../src/lib/admin-jobs-health";

const holder = (id: string, cap: string | null = null): AccountHolder => ({
  id,
  userId: "u",
  name: `Holder ${id}`,
  type: "self",
  birthYear: null,
  taxAllowanceAnnual: cap,
  capitalGainsTaxRate: null,
  churchTax: null,
  taxResidence: null,
  sortOrder: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
});

const depot = (id: string, holderId: string | null, fsa: string | null = null): Portfolio =>
  ({
    id,
    name: `Depot ${id}`,
    accountHolderId: holderId,
    accountHolder: null,
    taxAllowanceAnnual: fsa,
    country: "DE",
    brokerage: null,
    portfolioType: "standard",
  }) as unknown as Portfolio;

const job = (lastStatus: AdminJob["lastStatus"]): AdminJob => ({
  name: "j",
  label: "J",
  description: "",
  cron: null,
  lastRunAt: null,
  lastStatus,
});

describe("accountsSummary", () => {
  const base = { tr: null, ibkr: null, taxRegime: "DE" as const };

  it("counts people and depots, nothing needing attention", () => {
    expect(
      accountsSummary({
        ...base,
        portfolios: [depot("a", "h1", "500"), depot("b", "h1", "500")],
        holders: [holder("h1")],
      }),
    ).toEqual({ people: 1, depots: 2, attention: 0 });
  });

  it("counts what Accounts lists: no owner, an expired login, an over-allocated person", () => {
    const summary = accountsSummary({
      ...base,
      portfolios: [depot("a", null), depot("b", "h1", "800"), depot("c", "h1", "300")],
      holders: [holder("h1")],
      tr: { status: "expired", portfolioId: "b", lastSyncAt: null } as never,
    });
    // One unassigned depot + the expired login on depot b + h1 over the default 1,000 cap.
    expect(summary.attention).toBe(3);
  });

  it("does not flag a connected broker or an allocation within the cap", () => {
    const summary = accountsSummary({
      ...base,
      portfolios: [depot("a", "h1", "0.1"), depot("b", "h1", "0.2")],
      holders: [holder("h1", "0.3")],
      tr: { status: "connected", portfolioId: "a", lastSyncAt: null } as never,
    });
    expect(summary.attention).toBe(0);
  });

  it("ignores the allowance under the Indonesian regime", () => {
    expect(
      accountsSummary({
        ...base,
        taxRegime: "ID",
        portfolios: [depot("a", "h1", "5000")],
        holders: [holder("h1")],
      }).attention,
    ).toBe(0);
  });
});

const NOW = new Date("2026-06-30T12:00:00.000Z");

/** A job on a daily 06:00 UTC schedule that last ran at `lastRunAt`. */
const daily = (lastRunAt: string, extra: Partial<AdminJob> = {}): AdminJob => ({
  ...job("completed"),
  cron: "0 6 * * *",
  lastRunAt,
  ...extra,
});

describe("serverStatus", () => {
  const status = (jobs: AdminJob[], now = NOW) =>
    serverStatus({ schedulerAvailable: true, jobs }, 0, now);

  it("is null when the jobs could not be loaded", () => {
    expect(serverStatus(null, 2, NOW)).toBeNull();
    expect(serverNeedsAttention(null)).toBe(false);
  });

  it("counts failed jobs, unmapped broker types and a stopped scheduler", () => {
    const result = serverStatus(
      { schedulerAvailable: false, jobs: [job("failed"), job("completed"), job(null)] },
      2,
      NOW,
    );
    expect(result).toEqual({ failed: 1, late: 0, attention: 2, schedulerOff: true });
    expect(serverNeedsAttention(result)).toBe(true);
  });

  it("needs no attention when every job ran and the scheduler runs", () => {
    const result = status([job("completed"), daily("2026-06-30T06:00:30.000Z")]);
    expect(result).toEqual({ failed: 0, late: 0, attention: 0, schedulerOff: false });
    expect(serverNeedsAttention(result)).toBe(false);
  });

  it("counts a missed run as late, which alone needs attention", () => {
    const result = status([daily("2026-06-29T06:00:30.000Z")]);
    expect(result).toMatchObject({ failed: 0, late: 1 });
    expect(serverNeedsAttention(result)).toBe(true);
  });

  it("does not count a run inside the grace window or still in flight as late", () => {
    const lastRun = "2026-06-29T06:00:30.000Z";
    expect(status([daily(lastRun)], new Date("2026-06-30T06:10:00.000Z"))?.late).toBe(0);
    expect(status([daily(lastRun, { inProgress: 1 })])?.late).toBe(0);
  });

  it("counts a failed job as failed only, not also late", () => {
    const result = status([daily("2026-06-28T06:00:30.000Z", { lastStatus: "failed" })]);
    expect(result).toMatchObject({ failed: 1, late: 0 });
  });

  it("counts failed and late jobs as the Admin page does", () => {
    const jobs = [
      daily("2026-06-30T06:00:30.000Z"),
      daily("2026-06-29T06:00:30.000Z"),
      daily("2026-06-27T06:00:30.000Z"),
      daily("2026-06-28T06:00:30.000Z", { lastStatus: "failed" }),
      daily("2026-06-28T06:00:30.000Z", { inProgress: 1 }),
    ];
    const admin = summarizeJobs(jobs.map((j) => jobHealth(j, NOW)));
    expect(status(jobs)).toMatchObject({ failed: admin.failed, late: admin.late });
    expect(admin).toMatchObject({ failed: 1, late: 2 });
  });
});

describe("isSettingsSection", () => {
  it("accepts the four sections only", async () => {
    const { isSettingsSection, SETTINGS_SECTIONS } =
      await import("../src/components/settings-page/sections");
    for (const id of SETTINGS_SECTIONS) expect(isSettingsSection(id)).toBe(true);
    expect(isSettingsSection("portfolios")).toBe(false);
    expect(isSettingsSection("")).toBe(false);
  });
});
