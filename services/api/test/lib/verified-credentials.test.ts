import { describe, it, expect, afterEach, vi } from "vitest";
import { credentialHash, VerifiedCredentials } from "../../src/lib/verified-credentials.js";

describe("VerifiedCredentials", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const has = (set: VerifiedCredentials, header: string) => set.has(credentialHash(header));

  it("holds only what was added", () => {
    const set = new VerifiedCredentials();
    set.add("Bearer a");

    expect(has(set, "Bearer a")).toBe(true);
    expect(has(set, "Bearer b")).toBe(false);
    // Looked up by hash: the raw header is not a key.
    expect(set.has("Bearer a")).toBe(false);
  });

  it("expires an entry after the TTL, which a new add restarts", () => {
    vi.useFakeTimers();
    const set = new VerifiedCredentials(1000);
    set.add("Bearer a");

    vi.advanceTimersByTime(900);
    set.add("Bearer a");
    vi.advanceTimersByTime(900);
    expect(has(set, "Bearer a")).toBe(true);

    vi.advanceTimersByTime(100);
    expect(has(set, "Bearer a")).toBe(false);
  });

  it("evicts the least recently added entry beyond the size cap", () => {
    const set = new VerifiedCredentials(1000, 2);
    set.add("Bearer a");
    set.add("Bearer b");
    set.add("Bearer a");
    set.add("Bearer c");

    expect(has(set, "Bearer a")).toBe(true);
    expect(has(set, "Bearer b")).toBe(false);
    expect(has(set, "Bearer c")).toBe(true);
  });
});
