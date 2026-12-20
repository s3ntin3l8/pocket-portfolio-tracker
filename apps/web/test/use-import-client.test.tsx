import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";

const api = {
  importScreenshot: vi.fn(async () => ({ importId: "i", drafts: [], contracts: [], errors: [] })),
  importCsv: vi.fn(async () => ({ importId: "i", drafts: [], contracts: [], errors: [] })),
  confirmImport: vi.fn(async () => ({ confirmed: 1 })),
  materializeImport: vi.fn(async () => ({ materializedCount: 1 })),
};
vi.mock("@/lib/api", () => ({ useApiClient: () => api }));

import { useImportClient } from "../src/lib/use-import-client";

describe("useImportClient", () => {
  beforeEach(() => {
    api.importScreenshot.mockClear();
    api.importCsv.mockClear();
    api.confirmImport.mockClear();
    api.materializeImport.mockClear();
  });

  it("forwards each call to the session-bound api client", async () => {
    const { result } = renderHook(() => useImportClient());
    const client = result.current;

    const file = new File([new Uint8Array([1])], "x.png", { type: "image/png" });
    await client.importScreenshot(file, true, "batch-1", "p2");
    expect(api.importScreenshot).toHaveBeenCalledWith(file, true, "batch-1", "p2");

    await client.importCsv("a,b", "x.csv", "auto", false, "batch-1", "p2");
    expect(api.importCsv).toHaveBeenCalledWith("a,b", "x.csv", "auto", false, "batch-1", "p2");

    await client.confirmImport("imp", [], [], "p1", true, false);
    expect(api.confirmImport).toHaveBeenCalledWith("imp", [], [], "p1", true, false, undefined);

    await client.materializeImport("imp", "p1", true);
    expect(api.materializeImport).toHaveBeenCalledWith("imp", "p1", true, undefined, undefined);
  });

  // The adapter is the only implementation of the ImportClient interface, and a function
  // with fewer parameters satisfies a wider signature — so TypeScript would not have
  // caught it dropping the resolutions. Exercise the real adapter.
  it("forwards the per-row resolutions to the api client", async () => {
    const { result } = renderHook(() => useImportClient());
    const client = result.current;

    const resolutions = [{ draftIndex: 2, action: "skip" as const }];

    await client.confirmImport("imp", [], [], "p1", true, false, resolutions);
    expect(api.confirmImport).toHaveBeenCalledWith("imp", [], [], "p1", true, false, resolutions);

    await client.materializeImport("imp", "p1", true, false, resolutions);
    expect(api.materializeImport).toHaveBeenCalledWith("imp", "p1", true, false, resolutions);
  });

  it("is memoised while the api client is stable", () => {
    const { result, rerender } = renderHook(() => useImportClient());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});
