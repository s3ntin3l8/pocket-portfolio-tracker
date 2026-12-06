import { describe, expect, it } from "vitest";
import type { AccountHolder, AdminJob, Portfolio } from "@portfolio/api-client";
import {
  accountsSummary,
  serverNeedsAttention,
  serverStatus,
} from "../src/components/settings-page/status";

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
  createdAt: "2026-01-01T00:00:00.000Z",
});

const depot = (id: string, holderId: string | null, fsa: string | null = null): Portfolio =>
  ({ id, accountHolderId: holderId, taxAllowanceAnnual: fsa }) as Portfolio;

const job = (lastStatus: AdminJob["lastStatus"]): AdminJob => ({
  name: "j",
  label: "J",
  description: "",
  cron: null,
  lastRunAt: null,
  lastStatus,
});

describe("accountsSummary", () => {
  it("counts people and depots, nothing needing attention", () => {
    expect(
      accountsSummary({
        portfolios: [depot("a", "h1", "500"), depot("b", "h1", "500")],
        holders: [holder("h1")],
        tr: null,
        ibkr: null,
      }),
    ).toEqual({ people: 1, depots: 2, attention: 0 });
  });

  it("flags a depot with no owner and an expired or failed broker login", () => {
    const summary = accountsSummary({
      portfolios: [depot("a", null)],
      holders: [],
      tr: { status: "expired" } as never,
      ibkr: { status: "error" } as never,
    });
    expect(summary.attention).toBe(3);
  });

  it("does not flag a connected or disconnected broker", () => {
    const summary = accountsSummary({
      portfolios: [],
      holders: [],
      tr: { status: "connected" } as never,
      ibkr: { status: "disconnected" } as never,
    });
    expect(summary.attention).toBe(0);
  });

  it("flags a person whose depots' allowances exceed their cap, summed as decimals", () => {
    // 0.1 + 0.2 > 0.3 as floats; as decimals they are equal, so this is not over the cap.
    expect(
      accountsSummary({
        portfolios: [depot("a", "h1", "0.1"), depot("b", "h1", "0.2")],
        holders: [holder("h1", "0.3")],
        tr: null,
        ibkr: null,
      }).attention,
    ).toBe(0);
    // No cap set: the legal default (1,000) applies.
    expect(
      accountsSummary({
        portfolios: [depot("a", "h1", "800"), depot("b", "h1", "300")],
        holders: [holder("h1")],
        tr: null,
        ibkr: null,
      }).attention,
    ).toBe(1);
  });

  it("ignores a person with no allocation", () => {
    expect(
      accountsSummary({
        portfolios: [depot("a", "h1")],
        holders: [holder("h1", "0")],
        tr: null,
        ibkr: null,
      }).attention,
    ).toBe(0);
  });
});

describe("serverStatus", () => {
  it("is null when the jobs could not be loaded", () => {
    expect(serverStatus(null, 2)).toBeNull();
    expect(serverNeedsAttention(null)).toBe(false);
  });

  it("counts failed jobs, unmapped broker types and a stopped scheduler", () => {
    const status = serverStatus(
      { schedulerAvailable: false, jobs: [job("failed"), job("completed"), job(null)] },
      2,
    );
    expect(status).toEqual({ failed: 1, attention: 2, schedulerOff: true });
    expect(serverNeedsAttention(status)).toBe(true);
  });

  it("needs no attention when every job ran and the scheduler runs", () => {
    const status = serverStatus({ schedulerAvailable: true, jobs: [job("completed")] }, 0);
    expect(serverNeedsAttention(status)).toBe(false);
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
