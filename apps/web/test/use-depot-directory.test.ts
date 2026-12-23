import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AccountHolder, Portfolio } from "@portfolio/api-client";
import {
  formatDepotLabel,
  useDepotDirectoryData,
} from "@/components/assistant/use-depot-directory";

const MAIN: Portfolio = {
  id: "p1",
  userId: "user",
  name: "Main depot",
  baseCurrency: "EUR",
  accountHolderId: null,
  sortOrder: 0,
  portfolioType: "standard",
  birthYear: null,
  brokerage: null,
  accountHolder: null,
  accountNumber: null,
  iban: null,
  cashCounted: false,
  allowNegativeCash: false,
  documentRetention: false,
  taxAllowanceAnnual: null,
  cashInterestRatePct: null,
  country: null,
  cryptoTaxVenue: null,
};
const NEW_DEPOT = { ...MAIN, id: "p2", name: "New depot" };

function holder(id: string, name: string): AccountHolder {
  return {
    id,
    userId: "user",
    name,
    type: "other",
    birthYear: null,
    taxAllowanceAnnual: null,
    capitalGainsTaxRate: null,
    churchTax: null,
    taxResidence: null,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00Z",
  };
}

describe("useDepotDirectoryData", () => {
  it("resolves the name of an unknown depot named by a draft", async () => {
    const listPortfolios = vi
      .fn<() => Promise<Portfolio[]>>()
      .mockResolvedValueOnce([MAIN])
      .mockResolvedValueOnce([MAIN, NEW_DEPOT]);
    const client = { listPortfolios };
    const { result, rerender } = renderHook(
      ({ ids }) => useDepotDirectoryData(client, ids).depots,
      {
        initialProps: { ids: [MAIN.id] },
      },
    );

    await waitFor(() => expect(result.current?.get(MAIN.id)?.name).toBe(MAIN.name));
    rerender({ ids: [MAIN.id, NEW_DEPOT.id] });
    await waitFor(() => expect(result.current?.get(NEW_DEPOT.id)?.name).toBe(NEW_DEPOT.name));
    expect(listPortfolios).toHaveBeenCalledTimes(2);
  });

  it("tries an unresolved id only once and keeps known labels on failure", async () => {
    const listPortfolios = vi
      .fn<() => Promise<Portfolio[]>>()
      .mockResolvedValueOnce([MAIN])
      .mockRejectedValueOnce(new Error("offline"));
    const client = { listPortfolios };
    const { result, rerender } = renderHook(
      ({ ids }) => useDepotDirectoryData(client, ids).depots,
      {
        initialProps: { ids: [MAIN.id] },
      },
    );

    await waitFor(() => expect(result.current?.has(MAIN.id)).toBe(true));
    await act(async () => rerender({ ids: [NEW_DEPOT.id] }));
    await act(async () => rerender({ ids: [MAIN.id, NEW_DEPOT.id] }));
    expect(result.current?.has(NEW_DEPOT.id)).toBe(false);
    expect(result.current?.get(MAIN.id)?.name).toBe(MAIN.name);
    expect(listPortfolios).toHaveBeenCalledTimes(2);
  });

  it("includes owner names when there are multiple account holders and omits them for one holder", async () => {
    const h1 = holder("h1", "Alice");
    const h2 = holder("h2", "Bob");
    const p1: Portfolio = { ...MAIN, id: "p1", accountHolderId: h1.id, accountHolder: h1.name };
    const p2: Portfolio = { ...MAIN, id: "p2", accountHolderId: h2.id, accountHolder: h2.name };

    const multi = {
      listPortfolios: vi.fn(async () => [p1, p2]),
      listAccountHolders: vi.fn(async () => [h1, h2]),
    };
    const { result: multiResult } = renderHook(
      () => useDepotDirectoryData(multi, [p1.id, p2.id]).depots,
    );
    await waitFor(() => expect(multiResult.current?.get(p1.id)?.owner).toBe("Alice"));
    expect(formatDepotLabel(multiResult.current!.get(p1.id)!)).toBe("Main depot · Alice");
    expect(formatDepotLabel(multiResult.current!.get(p2.id)!)).toBe("Main depot · Bob");

    const single = {
      listPortfolios: vi.fn(async () => [p1]),
      listAccountHolders: vi.fn(async () => [h1]),
    };
    const { result: singleResult } = renderHook(
      () => useDepotDirectoryData(single, [p1.id]).depots,
    );
    await waitFor(() => expect(singleResult.current?.get(p1.id)?.name).toBe("Main depot"));
    expect(singleResult.current?.get(p1.id)?.owner).toBeUndefined();
    expect(formatDepotLabel(singleResult.current!.get(p1.id)!)).toBe("Main depot");
  });

  it("falls back to distinct portfolio holders when listAccountHolders fails", async () => {
    const p1: Portfolio = { ...MAIN, id: "p1", accountHolderId: "h1", accountHolder: "Alice" };
    const p2: Portfolio = { ...MAIN, id: "p2", accountHolderId: "h2", accountHolder: "Bob" };
    const client = {
      listPortfolios: vi.fn(async () => [p1, p2]),
      listAccountHolders: vi.fn(async () => {
        throw new Error("unavailable");
      }),
    };
    const { result } = renderHook(() => useDepotDirectoryData(client, [p1.id, p2.id]).depots);
    await waitFor(() => expect(result.current?.get(p1.id)?.owner).toBe("Alice"));
    expect(result.current?.get(p2.id)?.owner).toBe("Bob");
  });

  it("publishes depot names before a slow listAccountHolders resolves", async () => {
    const h1 = holder("h1", "Alice");
    const h2 = holder("h2", "Bob");
    const p1: Portfolio = { ...MAIN, id: "p1", accountHolderId: h1.id, accountHolder: h1.name };
    const p2: Portfolio = { ...MAIN, id: "p2", accountHolderId: h2.id, accountHolder: h2.name };
    let resolveHolders!: (value: AccountHolder[]) => void;
    const holdersPromise = new Promise<AccountHolder[]>((resolve) => {
      resolveHolders = resolve;
    });
    const client = {
      listPortfolios: vi.fn(async () => [p1, p2]),
      listAccountHolders: vi.fn(() => holdersPromise),
    };
    const { result } = renderHook(() => useDepotDirectoryData(client, [p1.id, p2.id]).depots);

    await waitFor(() => expect(result.current?.get(p1.id)?.name).toBe("Main depot"));
    expect(result.current?.get(p1.id)?.owner).toBeUndefined();

    await act(async () => resolveHolders([h1, h2]));
    await waitFor(() => expect(result.current?.get(p1.id)?.owner).toBe("Alice"));
    expect(result.current?.get(p2.id)?.owner).toBe("Bob");
  });

  it("retries a failed eager read when eager is toggled off and back on", async () => {
    const listPortfolios = vi
      .fn<() => Promise<Portfolio[]>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([MAIN]);
    const client = { listPortfolios };
    const { result, rerender } = renderHook(
      ({ eager }) => useDepotDirectoryData(client, [], eager),
      { initialProps: { eager: true } },
    );

    await waitFor(() => expect(listPortfolios).toHaveBeenCalledTimes(1));
    expect(result.current.portfolios).toEqual([]);

    // Staying eager does not retry in a loop.
    await act(async () => rerender({ eager: true }));
    expect(listPortfolios).toHaveBeenCalledTimes(1);

    // Closing and reopening retries and caches the loaded directory.
    await act(async () => rerender({ eager: false }));
    await act(async () => rerender({ eager: true }));
    await waitFor(() => expect(result.current.portfolios).toHaveLength(1));
    expect(result.current.portfolios[0]?.name).toBe(MAIN.name);
    expect(listPortfolios).toHaveBeenCalledTimes(2);
  });

  it("retries a failed non-eager read when retry() is called", async () => {
    const listPortfolios = vi
      .fn<() => Promise<Portfolio[]>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([MAIN]);
    const client = { listPortfolios };
    const { result } = renderHook(() => useDepotDirectoryData(client, [MAIN.id]));

    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.depots).toBeNull();

    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.depots?.get(MAIN.id)?.name).toBe(MAIN.name));
    expect(result.current.failed).toBe(false);
    expect(listPortfolios).toHaveBeenCalledTimes(2);
  });
});
