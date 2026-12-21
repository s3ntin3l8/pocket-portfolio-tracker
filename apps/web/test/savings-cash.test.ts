import { describe, expect, it } from "vitest";
import type { NetWorth, Portfolio } from "@portfolio/api-client";
import { savingsCashOf } from "@/lib/savings-cash";

const depot = (over: Partial<Portfolio> = {}) =>
  ({ id: "d1", name: "Tagesgeld", cashCounted: true, ...over }) as Portfolio;

const base = {
  displayCurrency: "EUR",
  cashDisplay: { EUR: "1200.00" },
  cashTracked: true,
  fxMissingCurrencies: [] as string[],
} satisfies Partial<NetWorth>;

describe("savingsCashOf", () => {
  it("reads one row per depot and currency from byPortfolio", () => {
    const out = savingsCashOf(
      {
        ...base,
        byPortfolio: [
          { portfolioId: "a", name: "A", cashCounted: true, cashDisplay: { EUR: "10", USD: "5" } },
          { portfolioId: "b", name: "B", cashCounted: false, cashDisplay: {} },
        ],
      } as unknown as NetWorth,
      [depot(), depot({ id: "b" })],
    );
    expect(out?.rows).toEqual([
      { depotId: "a", name: "A", currency: "EUR", amount: "10", cashCounted: true },
      { depotId: "a", name: "A", currency: "USD", amount: "5", cashCounted: true },
    ]);
  });

  it("keeps a single row for a one-depot scope (summary without byPortfolio)", () => {
    const out = savingsCashOf(base as unknown as NetWorth, [depot()]);
    expect(out).toEqual({
      displayCurrency: "EUR",
      fxMissingCurrencies: [],
      rows: [
        { depotId: "d1", name: "Tagesgeld", currency: "EUR", amount: "1200.00", cashCounted: true },
      ],
    });
  });

  it("has no rows for a one-depot scope whose cash is not tracked", () => {
    const out = savingsCashOf({ ...base, cashTracked: false } as unknown as NetWorth, [depot()]);
    expect(out?.rows).toEqual([]);
  });

  it("is null without a split or a single depot to attach the cash to", () => {
    expect(savingsCashOf(base as unknown as NetWorth, [depot(), depot({ id: "x" })])).toBeNull();
    expect(savingsCashOf(base as unknown as NetWorth, undefined)).toBeNull();
  });

  it("carries the currencies left out for a missing rate", () => {
    const out = savingsCashOf({ ...base, fxMissingCurrencies: ["USD"] } as unknown as NetWorth, [
      depot(),
    ]);
    expect(out?.fxMissingCurrencies).toEqual(["USD"]);
  });
});
