import { beforeEach, describe, expect, it, vi } from "vitest";

const getNetWorthCached = vi.fn();
vi.mock("@/lib/server-api/_shared", () => ({ getNetWorthCached }));

const { loadHouseholdTotal } = await import("../src/lib/server-api/accounts");

beforeEach(() => {
  getNetWorthCached.mockReset();
});

describe("loadHouseholdTotal", () => {
  it("returns the API's total in the saved cost-basis mode, never a sum of depots", async () => {
    getNetWorthCached.mockResolvedValue({
      netWorth: "100.5",
      displayCurrency: "EUR",
      byPortfolio: [{ portfolioId: "p1", netWorth: "7" }],
    });
    await expect(loadHouseholdTotal({ costBasisMode: "total_paid" } as never)).resolves.toEqual({
      netWorth: "100.5",
      displayCurrency: "EUR",
      fxMissingCurrencies: [],
    });
    expect(getNetWorthCached).toHaveBeenCalledWith("total_paid", undefined, "max");
  });

  it("is null when the valuation fails", async () => {
    getNetWorthCached.mockRejectedValue(new Error("boom"));
    await expect(loadHouseholdTotal(null)).resolves.toBeNull();
    expect(getNetWorthCached).toHaveBeenCalledWith("purchase_price", undefined, "max");
  });
});
