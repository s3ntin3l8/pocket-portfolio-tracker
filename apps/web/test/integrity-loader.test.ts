import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ getLastIntegrityReport: vi.fn() }));
vi.mock("@/lib/server-api/_shared", () => ({
  getServerApi: async () => h,
  meCached: async () => null,
}));

import { loadLastIntegrityReport } from "../src/lib/server-api/user";

describe("loadLastIntegrityReport", () => {
  it("returns the stored report, and null when never run or when the load fails", async () => {
    const stored = { checkedAt: "2026-06-30T12:00:00.000Z" };
    h.getLastIntegrityReport.mockResolvedValueOnce(stored);
    expect(await loadLastIntegrityReport()).toBe(stored);
    h.getLastIntegrityReport.mockResolvedValueOnce(null);
    expect(await loadLastIntegrityReport()).toBeNull();
    h.getLastIntegrityReport.mockRejectedValueOnce(new Error("500"));
    expect(await loadLastIntegrityReport()).toBeNull();
  });
});
