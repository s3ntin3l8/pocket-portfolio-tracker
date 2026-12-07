import { describe, expect, it } from "vitest";
import {
  KAP_FORM_LABEL,
  KAP_LINES,
  finishedYearParam,
  formAmount,
  kapLineOf,
  taxReturnCsv,
  taxReturnHref,
  taxReturnYears,
} from "../src/lib/reports/tax-return";
import { taxSummary } from "./tax-return-fixtures";

describe("tax-return lines", () => {
  it("lists the nine filing lines in the form's order, each with its German form label", () => {
    expect(KAP_LINES).toEqual([
      "capitalIncome",
      "stockGains",
      "lossesExcludingStocks",
      "stockLosses",
      "allowanceUsed",
      "kapitalertragsteuer",
      "solidaritaetszuschlag",
      "kirchensteuer",
      "foreignTaxCreditable",
    ]);
    // Every filing field of the API is a line, and every line has its form label.
    expect(Object.keys(taxSummary().filing).sort()).toEqual([...KAP_LINES].sort());
    for (const l of KAP_LINES) expect(KAP_FORM_LABEL[l]).toBeTruthy();
  });

  it("reads a line key, and nothing else", () => {
    expect(kapLineOf("stockGains")).toBe("stockGains");
    expect(kapLineOf("toString")).toBeNull();
    expect(kapLineOf(null)).toBeNull();
  });

  it("writes amounts the way the German form takes them", () => {
    expect(formAmount("940.22")).toBe("940,22");
    expect(formAmount("1234.5")).toBe("1234,50");
    expect(formAmount("0")).toBe("0,00");
    expect(formAmount("-12.3")).toBe("-12,30");
  });
});

describe("tax years", () => {
  it("offers finished years only, newest first, with last year always there", () => {
    expect(taxReturnYears([2023, 2025, 2026, 2024], 2026)).toEqual([2025, 2024, 2023]);
    expect(taxReturnYears([], 2026)).toEqual([2025]);
    expect(taxReturnYears([], 2026, 2021)).toEqual([2025, 2021]);
    expect(taxReturnYears([], 2026, 2026)).toEqual([2025]);
  });

  it("accepts only a finished year from the URL", () => {
    expect(finishedYearParam("2024", 2026)).toBe(2024);
    expect(finishedYearParam("2026", 2026)).toBeNull();
    expect(finishedYearParam("2031", 2026)).toBeNull();
    expect(finishedYearParam("24", 2026)).toBeNull();
    expect(finishedYearParam(undefined, 2026)).toBeNull();
  });

  it("links a person's finished year, and the default for an unfinished one", () => {
    expect(taxReturnHref("h1", 2024, 2026)).toBe("/tax/return?holder=h1&year=2024");
    expect(taxReturnHref("h1", 2026, 2026)).toBe("/tax/return?holder=h1");
    expect(taxReturnHref(null, 2026, 2026)).toBe("/tax/return");
  });
});

describe("taxReturnCsv", () => {
  it("writes one row per line plus the bank-credited row, then the notes as comments", () => {
    const csv = taxReturnCsv(
      [
        {
          name: "Person A",
          year: 2025,
          currency: "EUR",
          summary: taxSummary(),
          fxMissingCurrencies: ["CAD"],
        },
      ],
      {
        headers: ["Person", "Year", "Line", "Form", "Amount", "Currency"],
        line: (l) => `meaning:${l}`,
        bankCredited: "Bank credited",
        notKnown: "not known",
        notes: (p) => [`basis ${p.name}`, `left out ${p.fxMissingCurrencies.join(" ")}`],
      },
    );
    expect(csv.headers).toHaveLength(6);
    expect(csv.rows).toHaveLength(10);
    expect(csv.rows[0]).toEqual([
      "Person A",
      "2025",
      "meaning:capitalIncome",
      "Kapitalerträge",
      "940.22",
      "EUR",
    ]);
    expect(csv.rows[9]).toEqual(["Person A", "2025", "Bank credited", "", "not known", "EUR"]);
    expect(csv.trailer).toEqual(["# basis Person A", "# left out CAD"]);
  });
});
