import { describe, expect, it } from "vitest";
import type { NetWorth, Portfolio } from "@portfolio/api-client";
import { savingsCashOf } from "@/lib/savings-cash";

const depot = (over: Partial<Portfolio> = {}) =>
  ({ id: "d1", name: "Tagesgeld", cashCounted: true, ...over }) as Portfolio;

const base = {
  displayCurrency: "EUR",
  cash: { EUR: "1200.00" },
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
      { depotId: "a", name: "A", currency: "EUR", amount: "10", cashCounted: true, ratePct: null },
      { depotId: "a", name: "A", currency: "USD", amount: "5", cashCounted: true, ratePct: null },
    ]);
  });

  it("keeps a single row for a one-depot scope (summary without byPortfolio)", () => {
    const out = savingsCashOf(base as unknown as NetWorth, [depot()]);
    expect(out).toEqual({
      displayCurrency: "EUR",
      fxMissingCurrencies: [],
      rows: [
        {
          depotId: "d1",
          name: "Tagesgeld",
          currency: "EUR",
          amount: "1200.00",
          cashCounted: true,
          ratePct: null,
        },
      ],
    });
  });

  it("gives every row of a depot that depot's stored rate, and null without one", () => {
    const netWorth = {
      ...base,
      byPortfolio: [
        { portfolioId: "a", name: "A", cashCounted: true, cashDisplay: { EUR: "10", USD: "5" } },
        { portfolioId: "b", name: "B", cashCounted: true, cashDisplay: { EUR: "3" } },
      ],
    } as unknown as NetWorth;
    const depots = [depot({ id: "a", cashInterestRatePct: "2.5" }), depot({ id: "b" })];
    const out = savingsCashOf(netWorth, depots, depots);
    expect(out?.rows.map((r) => r.ratePct)).toEqual(["2.5", "2.5", null]);
  });

  it("takes the selected depot's rate for a one-depot scope", () => {
    const out = savingsCashOf(base as unknown as NetWorth, [depot({ cashInterestRatePct: "2.5" })]);
    expect(out?.rows[0]?.ratePct).toBe("2.5");
  });

  it("has no rows for a one-depot scope whose cash is not tracked", () => {
    const out = savingsCashOf({ ...base, cashTracked: false } as unknown as NetWorth, [depot()]);
    expect(out?.rows).toEqual([]);
  });

  it("is null without a split or a single depot to attach the cash to", () => {
    expect(savingsCashOf(base as unknown as NetWorth, [depot(), depot({ id: "x" })])).toBeNull();
    expect(savingsCashOf(base as unknown as NetWorth, undefined)).toBeNull();
  });

  it("names only cash currencies left out for a missing rate", () => {
    const out = savingsCashOf(
      {
        ...base,
        cash: { EUR: "1200.00", USD: "5.00", JPY: "0" },
        fxMissingCurrencies: ["USD", "JPY", "CHF"],
      } as unknown as NetWorth,
      [depot()],
    );
    expect(out?.fxMissingCurrencies).toEqual(["USD"]);
  });

  it("does not surface a missing holding currency as missing cash", () => {
    const out = savingsCashOf({ ...base, fxMissingCurrencies: ["USD"] } as unknown as NetWorth, [
      depot(),
    ]);
    expect(out?.fxMissingCurrencies).toEqual([]);
  });
});
