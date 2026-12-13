import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Portfolio } from "@portfolio/api-client";
import { useDepotDirectory } from "@/components/assistant/use-depot-directory";

const MAIN: Portfolio = {
  id: "p1",
  userId: "user",
  name: "Main depot",
  baseCurrency: "EUR",
  accountHolderId: null,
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
  country: null,
  cryptoTaxVenue: null,
};
const NEW_DEPOT = { ...MAIN, id: "p2", name: "New depot" };

describe("useDepotDirectory", () => {
  it("resolves the name of an unknown depot named by a draft", async () => {
    const listPortfolios = vi
      .fn<() => Promise<Portfolio[]>>()
      .mockResolvedValueOnce([MAIN])
      .mockResolvedValueOnce([MAIN, NEW_DEPOT]);
    const client = { listPortfolios };
    const { result, rerender } = renderHook(({ ids }) => useDepotDirectory(client, ids), {
      initialProps: { ids: [MAIN.id] },
    });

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
    const { result, rerender } = renderHook(({ ids }) => useDepotDirectory(client, ids), {
      initialProps: { ids: [MAIN.id] },
    });

    await waitFor(() => expect(result.current?.has(MAIN.id)).toBe(true));
    await act(async () => rerender({ ids: [NEW_DEPOT.id] }));
    await act(async () => rerender({ ids: [MAIN.id, NEW_DEPOT.id] }));
    expect(result.current?.has(NEW_DEPOT.id)).toBe(false);
    expect(result.current?.get(MAIN.id)?.name).toBe(MAIN.name);
    expect(listPortfolios).toHaveBeenCalledTimes(2);
  });
});
