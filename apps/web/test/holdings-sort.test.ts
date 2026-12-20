import { describe, it, expect } from "vitest";
import type { InstrumentMeta } from "@portfolio/api-client";
import type { PositionRowData, PositionRowHolding } from "../src/lib/holdings-bento";
import { parseHoldingsSort, sortRows, type HoldingsSort } from "../src/lib/holdings-sort";

const meta = (m: Record<string, unknown>) => m as unknown as InstrumentMeta;

const hold = (
  id: string,
  name: string,
  over: {
    value?: string | null;
    pnl?: string;
    cost?: string;
    share?: number | null;
  } & Partial<PositionRowHolding> = {},
): PositionRowData => {
  const { value = "100", pnl = "10", cost = "100", share = 10, ...rest } = over;
  return {
    kind: "holding",
    key: `d:${id}`,
    share,
    holding: {
      instrumentId: id,
      quantity: "1",
      marketValueDisplay: value,
      costBasisDisplay: cost,
      unrealizedPnLDisplay: pnl,
      valuedAtCost: false,
      fxMissing: false,
      instrument: meta({ symbol: id.toUpperCase(), name, assetClass: "equity" }),
      ...rest,
    } as PositionRowHolding,
  };
};
const cash = (currency: string): PositionRowData => ({
  kind: "cash",
  key: `d:cash:${currency}`,
  currency,
  value: "1000",
  share: 99,
});
const ids = (rows: PositionRowData[]) =>
  rows.map((r) => (r.kind === "cash" ? `cash:${r.currency}` : r.holding.instrumentId));
const run = (rows: PositionRowData[], sort: HoldingsSort) => ids(sortRows(rows, sort, "en"));

describe("parseHoldingsSort", () => {
  it("accepts the known values and falls back to value", () => {
    expect(parseHoldingsSort("gain")).toBe("gain");
    expect(parseHoldingsSort("name")).toBe("name");
    expect(parseHoldingsSort("share")).toBe("share");
    expect(parseHoldingsSort("bogus")).toBe("value");
    expect(parseHoldingsSort("")).toBe("value");
    expect(parseHoldingsSort(null)).toBe("value");
    expect(parseHoldingsSort(undefined)).toBe("value");
  });
});

describe("sortRows", () => {
  const rows = [
    hold("a", "Zeta", { value: "300", pnl: "30", cost: "300", share: 30 }), // +10 %
    hold("b", "alpha", { value: "200", pnl: "-20", cost: "100", share: 20 }), // -20 %
    hold("c", "Beta", { value: "100", pnl: "50", cost: "100", share: 10 }), // +50 %
    cash("EUR"),
    cash("USD"),
  ];

  it("keeps the given (value) order and does not mutate the input", () => {
    const before = ids(rows);
    expect(run(rows, "value")).toEqual(before);
    expect(ids(rows)).toEqual(before);
  });

  it("sorts by gain vs cost, highest first, cash last", () => {
    expect(run(rows, "gain")).toEqual(["c", "a", "b", "cash:EUR", "cash:USD"]);
  });

  it("puts rows with no measured gain after measured ones, never as 0", () => {
    const mixed = [
      hold("atcost", "At cost", { value: "900", valuedAtCost: true }),
      hold("nofx", "No FX", { value: "800", fxMissing: true, marketValueDisplay: null }),
      hold("loss", "Loss", { value: "50", pnl: "-40", cost: "100" }),
      hold("zero", "Zero", { value: "40", pnl: "0", cost: "40" }),
      hold("gain", "Gain", { value: "30", pnl: "3", cost: "30" }),
      hold("partial", "Partial", { value: "700", valuedAtCostPartial: true }),
      cash("EUR"),
    ];
    expect(run(mixed, "gain")).toEqual([
      "gain",
      "zero",
      "loss",
      // unmeasured: by value, rows without one last (ties by key)
      "atcost",
      "partial",
      "nofx",
      "cash:EUR",
    ]);
  });

  it("sorts by name ignoring case, then ticker, then value", () => {
    const named = [
      hold("x1", "Same", { value: "10" }),
      hold("y1", "Tie", {
        value: "10",
        instrument: meta({ symbol: "T", name: "Tie", assetClass: "equity" }),
      }),
      hold("y2", "tie", {
        value: "20",
        instrument: meta({ symbol: "T", name: "tie", assetClass: "equity" }),
      }),
      hold("x2", "same", { value: "20" }),
      hold("z", "Zeta"),
      hold("a", "alpha"),
      hold("n", "alpha", {
        instrument: meta({ symbol: "AAA", name: "alpha", assetClass: "equity" }),
      }),
      cash("EUR"),
    ];
    // Same name: ticker ("A" before "AAA", "X1" before "X2"), then the larger value first.
    expect(run(named, "name")).toEqual(["a", "n", "x1", "x2", "y2", "y1", "z", "cash:EUR"]);
  });

  it("prefers the display name and falls back to the instrument id", () => {
    const rs = [
      hold("p", "Zzz", {
        instrument: meta({ symbol: "P", name: "Zzz", displayName: "Apple", assetClass: "equity" }),
      }),
      hold("q", "Mid"),
      hold("r", "", { instrument: null }),
    ];
    expect(run(rs, "name")).toEqual(["p", "q", "r"]);
  });

  it("sorts by share, largest first, rows without a share last, cash last", () => {
    const rs = [
      hold("a", "A", { share: 5 }),
      hold("b", "B", { share: null }),
      hold("c", "C", { share: 25 }),
      hold("d", "D", { share: 5, value: "999" }),
      cash("EUR"),
    ];
    expect(run(rs, "share")).toEqual(["c", "d", "a", "b", "cash:EUR"]);
  });

  it("is stable whatever the input order", () => {
    const tied = [hold("b", "B"), hold("a", "A"), hold("c", "C")];
    expect(run(tied, "gain")).toEqual(run([...tied].reverse(), "gain"));
    expect(run(tied, "share")).toEqual(["a", "b", "c"]);
  });

  it("returns only cash for a depot of cash", () => {
    expect(run([cash("EUR"), cash("USD")], "gain")).toEqual(["cash:EUR", "cash:USD"]);
  });
});
