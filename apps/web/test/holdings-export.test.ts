import { describe, expect, it } from "vitest";
import type { HoldingValuation } from "@portfolio/api-client";
import {
  HOLDINGS_EXPORT_HEADERS,
  cashExportRow,
  holdingExportRow,
  positionsExportRows,
} from "../src/lib/holdings-export";
import type { DepotGroup, PositionRowData } from "../src/lib/holdings-bento";

const holding = {
  quantity: "13.6",
  avgCost: "146.73",
  costCurrency: "EUR",
  price: "152.93",
  currency: "USD",
  marketValueDisplay: "1895.44",
  unrealizedPnLDisplay: "-104.56",
  instrument: { symbol: "NVDA", name: "NVIDIA", assetClass: "equity", unit: "shares" },
} as unknown as HoldingValuation;

describe("holdings export", () => {
  it("every row is as wide as the header", () => {
    expect(holdingExportRow(holding, "EUR")).toHaveLength(HOLDINGS_EXPORT_HEADERS.length);
    expect(cashExportRow("Cash", "EUR", "10", "10", "EUR")).toHaveLength(
      HOLDINGS_EXPORT_HEADERS.length,
    );
  });

  it("labels avg cost with the cost currency and the price with the quote currency", () => {
    const row = holdingExportRow(holding, "EUR");
    const col = (name: (typeof HOLDINGS_EXPORT_HEADERS)[number]) =>
      row[HOLDINGS_EXPORT_HEADERS.indexOf(name)];
    expect(col("AvgCostCurrency")).toBe("EUR");
    expect(col("PriceCurrency")).toBe("USD");
  });

  it("leaves avg cost and its currency empty when depots mix cost currencies (#1302)", () => {
    const row = holdingExportRow(
      { ...holding, costCurrency: null, costCurrencyMixed: true } as HoldingValuation,
      "EUR",
    );
    expect(row[HOLDINGS_EXPORT_HEADERS.indexOf("AvgCost")]).toBe("");
    expect(row[HOLDINGS_EXPORT_HEADERS.indexOf("AvgCostCurrency")]).toBe("");
  });

  it("puts the cash currency under PriceCurrency", () => {
    const row = cashExportRow("Cash", "USD", "10", undefined, "EUR");
    expect(row[HOLDINGS_EXPORT_HEADERS.indexOf("PriceCurrency")]).toBe("USD");
    expect(row[HOLDINGS_EXPORT_HEADERS.indexOf("MarketValue")]).toBe("");
  });
});

describe("positions export", () => {
  const group = (name: string, rows: PositionRowData[]) =>
    ({ portfolioId: name, name, rows }) as unknown as DepotGroup;
  const held = (depot: string): PositionRowData => ({
    kind: "holding",
    key: `${depot}:nvda`,
    share: 1,
    holding: holding as unknown as Extract<PositionRowData, { kind: "holding" }>["holding"],
  });
  const cashRow = (depot: string, currency: string, value: string): PositionRowData => ({
    kind: "cash",
    key: `${depot}:cash:${currency}`,
    currency,
    value,
    share: 1,
  });
  const col = (row: (string | number)[], name: (typeof HOLDINGS_EXPORT_HEADERS)[number]) =>
    row[HOLDINGS_EXPORT_HEADERS.indexOf(name)];

  it("exports the rows the list shows: one per position per depot, named by depot", () => {
    const rows = positionsExportRows({
      depots: [group("TR", [held("TR"), cashRow("TR", "EUR", "50")]), group("IB", [held("IB")])],
      cash: { EUR: "50" },
      cashDisplay: { EUR: "50" },
      currency: "EUR",
      cashLabel: "Cash",
    });
    expect(rows.map((r) => [col(r, "Depot"), col(r, "Symbol")])).toEqual([
      ["TR", "NVDA"],
      ["TR", "Cash"],
      ["IB", "NVDA"],
    ]);
    for (const r of rows) expect(r).toHaveLength(HOLDINGS_EXPORT_HEADERS.length);
    expect(col(rows[1]!, "Quantity")).toBe("50");
  });

  it("prints a native cash balance only when it is unambiguous, and adds cash without a rate", () => {
    const rows = positionsExportRows({
      depots: [
        group("A", [cashRow("A", "USD", "90")]),
        group("B", [cashRow("B", "IDR", "10"), cashRow("B", "SGD", "5")]),
        group("C", [cashRow("C", "IDR", "20")]),
      ],
      cash: { USD: "100", IDR: "500000", SGD: "7", CAD: "3" },
      cashDisplay: { USD: "90", IDR: "30", SGD: "5" },
      currency: "EUR",
      cashLabel: "Cash",
    });
    const byKey = Object.fromEntries(
      rows.map((r) => [`${col(r, "Depot")}:${col(r, "PriceCurrency")}`, r]),
    );
    // One depot holds USD: the scope's native USD is that depot's.
    expect(col(byKey["A:USD"]!, "Quantity")).toBe("100");
    // Two depots hold IDR: the split of the native total is unknown, so it stays empty.
    expect(col(byKey["B:IDR"]!, "Quantity")).toBe("");
    expect(col(byKey["C:IDR"]!, "MarketValue")).toBe("20");
    // CAD has no rate: a scope-level row without a depot or a value.
    expect(col(byKey[":CAD"]!, "Quantity")).toBe("3");
    expect(col(byKey[":CAD"]!, "MarketValue")).toBe("");
  });
});
