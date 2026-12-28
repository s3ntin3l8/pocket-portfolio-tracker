import { describe, expect, it } from "vitest";
import {
  barShare,
  cellNumber,
  columnScales,
  ledgerCsv,
  ledgerTotals,
  newestFirst,
  paidKinds,
  rowForParam,
  yearCsv,
  yearStartValue,
} from "@/lib/reports/overview";
import { fees, row, sampleLedger } from "./overview-fixtures";

describe("reports overview helpers", () => {
  it("reads each column from its own field, null where nothing was measured", () => {
    const r = row(2024, {
      tax: {
        estimated: null,
        allowanceUsed: null,
        unavailable: "no_tax_allowance",
        partial: false,
      },
      netWorthYearEnd: null,
      netWorthYearStart: null,
      gain: null,
    });
    expect(cellNumber(r, "netContributed")).toBe(1000);
    expect(cellNumber(r, "income")).toBe(40);
    expect(cellNumber(r, "costs")).toBe(0);
    expect(cellNumber(r, "tax")).toBeNull();
    expect(cellNumber(r, "value")).toBeNull();
  });

  it("scales each column to its largest absolute value", () => {
    const scales = columnScales(sampleLedger().years);
    expect(scales.netContributed).toBe(1000);
    expect(scales.realized).toBe(250);
    expect(scales.value).toBe(1100);
    expect(barShare(-500, scales.netContributed)).toBe(0.5);
    expect(barShare(null, 10)).toBe(0);
    expect(barShare(5, 0)).toBe(0);
  });

  it("sums the flow columns exactly and takes the latest value, not a sum", () => {
    const t = ledgerTotals(sampleLedger().years);
    expect(t.netContributed).toBe("600");
    expect(t.income).toBe("87");
    expect(t.realized).toBe("230");
    expect(t.costs).toBe("7.5");
    expect(t.tax).toBe("81.76");
    expect(t.value).toBe("950");
    expect(t.valueDate).toBe("2026-03-14");
  });

  it("leaves the tax total out when any year has no estimate", () => {
    const years = sampleLedger().years;
    years[0] = row(2024, {
      tax: { estimated: null, allowanceUsed: null, unavailable: "holder_level", partial: false },
    });
    expect(ledgerTotals(years).tax).toBeNull();
  });

  it("orders the rows newest first and finds a year only from a valid param", () => {
    const years = sampleLedger().years;
    expect(newestFirst(years).map((r) => r.year)).toEqual([2026, 2025, 2024]);
    expect(rowForParam(years, "2025")?.year).toBe(2025);
    expect(rowForParam(years, "1999")).toBeNull();
    expect(rowForParam(years, "25")).toBeNull();
    expect(rowForParam(years, null)).toBeNull();
  });

  it("starts a year at the year before's year-end value", () => {
    const years = sampleLedger().years;
    expect(yearStartValue(years, 2025)?.value).toBe("1100");
    expect(yearStartValue(years, 2024)).toBeNull();
  });

  it("lists the cost kinds a year paid, in the Costs order", () => {
    expect(paidKinds(fees({ account: "5", order: "2.5", total: "7.5" }))).toEqual([
      { kind: "order", amount: "2.5" },
      { kind: "account", amount: "5" },
    ]);
    expect(paidKinds(fees())).toEqual([]);
  });

  it("exports one line per year with the API's strings unchanged", () => {
    const ledger = sampleLedger();
    ledger.years[0]!.tax = {
      estimated: null,
      allowanceUsed: null,
      unavailable: "no_tax_allowance",
      partial: false,
    };
    const csv = ledgerCsv(ledger, {
      headers: ["h"],
      reason: (r) => `reason:${r}`,
    });
    expect(csv.rows).toHaveLength(3);
    const [first, second] = csv.rows;
    expect(first![0]).toBe(2024);
    expect(first![14]).toBe("");
    expect(first![16]).toBe("reason:no_tax_allowance");
    expect(second![6]).toBe("30");
    expect(second![17]).toBe("yes");
    expect(second![20]).toBe("0.4545");
    expect(second!.at(-1)).toBe("EUR");
  });

  it("exports the year sheet one figure per line, a return without a currency", () => {
    const csv = yearCsv(
      [
        { figure: "Net contributed", amount: "100", currency: "EUR", note: "" },
        { figure: "XIRR", amount: "0.1", currency: "", note: "x" },
        { figure: "Tax", amount: "", currency: "EUR", note: "none" },
      ],
      ["Figure", "Amount", "Currency", "Note"],
    );
    expect(csv.rows).toEqual([
      ["Net contributed", "100", "EUR", ""],
      ["XIRR", "0.1", "", "x"],
      ["Tax", "", "", "none"],
    ]);
  });
});
