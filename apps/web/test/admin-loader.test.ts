import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server-api/_shared", () => ({
  getServerApi: vi.fn(async () => null),
}));

import { loadAdminPage } from "@/lib/server-api/admin";

describe("loadAdminPage", () => {
  const originalDemoNow = process.env.DEMO_NOW;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T08:30:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalDemoNow === undefined) {
      delete process.env.DEMO_NOW;
    } else {
      process.env.DEMO_NOW = originalDemoNow;
    }
  });

  it("uses the server clock when DEMO_NOW is unset", async () => {
    delete process.env.DEMO_NOW;
    const data = await loadAdminPage();
    expect(data.now).toBe("2026-12-14T08:30:00.000Z");
    expect(data.nowPinned).toBe(false);
  });

  it("pins now to DEMO_NOW when set to an ISO instant", async () => {
    process.env.DEMO_NOW = "2026-10-15T10:00:00Z";
    const first = await loadAdminPage();
    vi.advanceTimersByTime(120_000);
    const second = await loadAdminPage();
    expect(first.now).toBe("2026-10-15T10:00:00.000Z");
    expect(first.nowPinned).toBe(true);
    expect(second.now).toBe("2026-10-15T10:00:00.000Z");
    expect(second.nowPinned).toBe(true);
  });

  it("normalizes offset ISO instants in DEMO_NOW to UTC", async () => {
    process.env.DEMO_NOW = "2026-10-15T12:00:00+02:00";
    const data = await loadAdminPage();
    expect(data.now).toBe("2026-10-15T10:00:00.000Z");
    expect(data.nowPinned).toBe(true);
  });

  it("falls back to the server clock when DEMO_NOW is empty or invalid", async () => {
    process.env.DEMO_NOW = "";
    expect(await loadAdminPage()).toMatchObject({
      now: "2026-12-14T08:30:00.000Z",
      nowPinned: false,
    });

    process.env.DEMO_NOW = "not-a-date";
    expect(await loadAdminPage()).toMatchObject({
      now: "2026-12-14T08:30:00.000Z",
      nowPinned: false,
    });
  });
});
