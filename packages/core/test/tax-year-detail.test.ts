import { describe, it, expect } from "vitest";
import {
  taxYearDetail,
  type TaxDetailIncomeTransaction,
  type TaxDetailTrade,
  type TradeLeg,
} from "../src/index.js";

const leg = (o: Partial<TradeLeg>): TradeLeg => ({
  acqDate: "2024-01-01",
  sellDate: "2026-04-01",
  quantity: "10",
  cost: "1000",
  proceeds: "1200",
  gain: "200",
  holdingDays: 100,
  longTerm: false,
  taxYear: 2026,
  ...o,
});

const trade = (instrumentId: string, symbol: string | null, legs: TradeLeg[]): TaxDetailTrade => ({
  instrumentId,
  instrument: symbol ? { symbol } : null,
  legs,
});

const income = (o: Partial<TaxDetailIncomeTransaction>): TaxDetailIncomeTransaction => ({
  instrumentId: null,
  type: "interest",
  quantity: "0",
  price: "0",
  fees: "0",
  tax: "0",
  currency: "EUR",
  executedAt: new Date("2026-06-30T10:00:00.000Z"),
  ...o,
});

const detail = (
  trades: TaxDetailTrade[],
  incomeTransactions: TaxDetailIncomeTransaction[] = [],
  tfRates: Record<string, string> = {},
) => taxYearDetail({ trades, incomeTransactions, year: 2026, tfRates });

describe("taxYearDetail sales", () => {
  it("merges two partial sales of one instrument on one day into one row with two lots", () => {
    const d = detail([
      trade("i1", "IWDA", [
        leg({
          acqDate: "2022-06-10",
          quantity: "8",
          cost: "644",
          proceeds: "771.2",
          gain: "127.2",
        }),
        leg({
          acqDate: "2021-01-15",
          quantity: "12",
          cost: "853.2",
          proceeds: "1156.8",
          gain: "303.6",
        }),
        // Another year's leg is not reported.
        leg({ sellDate: "2025-04-01", taxYear: 2025 }),
      ]),
    ]);
    expect(d.disposals).toHaveLength(1);
    const [row] = d.disposals;
    expect(row).toMatchObject({
      symbol: "IWDA",
      when: "2026-04-01",
      instrumentId: "i1",
      quantity: "20",
      proceeds: "1928.00",
      cost: "1497.20",
      gain: "430.80",
      tfRate: "0",
      gainAdjusted: "430.80",
      avgBuyPrice: "74.86",
      sellPrice: "96.4",
    });
    expect(row!.lots.map((l) => [l.acqDate, l.buyPrice, l.sellPrice])).toEqual([
      ["2021-01-15", "71.1", "96.4"],
      ["2022-06-10", "80.5", "96.4"],
    ]);
    expect(d.totalProceeds).toBe("1928.00");
    expect(d.totalGain).toBe("430.80");
  });

  it("applies a Teilfreistellung rate of 0.3 and names an unnamed instrument by its id", () => {
    const d = detail([trade("abcdef12-3456", null, [leg({})])], [], { "abcdef12-3456": "0.30" });
    expect(d.disposals[0]).toMatchObject({
      symbol: "abcdef12",
      gain: "200.00",
      tfRate: "0.3",
      gainAdjusted: "140.00",
    });
  });
});

describe("taxYearDetail income", () => {
  it("nets a per-unit dividend of its fees and adds the withheld tax back for the gross", () => {
    // net = 10 × 2.50 − 1 = 24; gross = 24 + 6 = 30.
    const d = detail(
      [],
      [
        income({
          type: "dividend",
          instrumentId: "i-sap",
          instrument: { symbol: "SAP" },
          quantity: "10",
          price: "2.50",
          fees: "1",
          tax: "6",
        }),
      ],
    );
    expect(d.dividendRows).toEqual([
      { symbol: "SAP", currency: "EUR", gross: "30.00", tax: "6.00", net: "24.00" },
    ]);
    expect(d.dividendTotalsByCurrency).toEqual([
      { currency: "EUR", gross: "30.00", tax: "6.00", net: "24.00" },
    ]);
  });

  it("splits cash interest per depot but rounds the currency total once per group", () => {
    const d = detail(
      [],
      [
        income({ portfolioId: "p1", price: "10.005" }),
        income({ portfolioId: "p2", price: "10.005" }),
      ],
    );
    expect(d.dividendRows).toEqual(
      ["p1", "p2"].map((portfolioId) => ({
        symbol: "interest",
        cashType: "interest",
        portfolioId,
        currency: "EUR",
        gross: "10.01",
        tax: "0.00",
        net: "10.01",
      })),
    );
    // 20.01 (the merged group), not 10.01 + 10.01.
    expect(d.dividendTotalsByCurrency).toEqual([
      { currency: "EUR", gross: "20.01", tax: "0.00", net: "20.01" },
    ]);
  });

  it("merges an instrument across depots and keeps currencies apart", () => {
    const sap = { type: "dividend" as const, instrumentId: "i-sap", instrument: { symbol: "SAP" } };
    const d = detail(
      [],
      [
        income({ ...sap, portfolioId: "p1", price: "3.0849" }),
        income({ ...sap, portfolioId: "p2", price: "20" }),
        income({ description: "Zinsen Tagesgeld", price: "5", currency: "USD" }),
      ],
    );
    expect(d.dividendRows).toEqual([
      { symbol: "SAP", currency: "EUR", gross: "23.08", tax: "0.00", net: "23.08" },
      { symbol: "Zinsen Tagesgeld", currency: "USD", gross: "5.00", tax: "0.00", net: "5.00" },
    ]);
    expect(d.dividendTotalsByCurrency.map((t) => t.currency)).toEqual(["EUR", "USD"]);
  });

  it("ignores drafts, archived rows, untaxed types and other UTC years", () => {
    const d = detail(
      [],
      [
        income({ price: "1", status: "draft" }),
        income({ price: "2", status: "archived" }),
        income({ price: "3", type: "bonus_cash" }),
        income({ price: "4", executedAt: new Date("2025-12-31T23:59:59.000Z") }),
        income({ price: "5", executedAt: new Date("2027-01-01T00:00:00.000Z") }),
      ],
    );
    expect(d.dividendRows).toEqual([]);
    expect(d.dividendTotalsByCurrency).toEqual([]);
    expect(d.totalGain).toBe("0.00");
  });
});
