import { describe, expect, it } from "vitest";
import {
  REPORT_PAGES,
  isReportSubPage,
  reportKeyFor,
  reportPills,
} from "../src/lib/reports/report-nav";

const withCosts = REPORT_PAGES.map((p) => (p.key === "costs" ? { ...p, enabled: true } : p));

describe("reportKeyFor", () => {
  it.each([
    ["/reports", "overview"],
    ["/reports/", "overview"],
    ["/income", "income"],
    ["/trades", "trades"],
    ["/savings", "savings"],
    ["/tax", "tax"],
    ["/tax/return", "tax"],
    ["/reports/gold", "gold"],
    ["/reports/documents", "documents"],
  ])("%s → %s", (path, key) => {
    expect(reportKeyFor(path)).toBe(key);
  });

  it("marks nothing outside Reports, and no look-alike prefix", () => {
    for (const path of ["/holdings", "/insights", "/taxes", "/incomes", "/reports-old", "/"]) {
      expect(reportKeyFor(path)).toBeNull();
    }
  });

  it("does not mark Overview below /reports", () => {
    // An unknown page under /reports belongs to no report (Overview matches exactly).
    expect(reportKeyFor("/reports/unknown")).toBeNull();
  });

  it("leaves Costs unmarked while its route is off, marks it once enabled", () => {
    expect(reportKeyFor("/reports/costs")).toBeNull();
    expect(reportKeyFor("/reports/costs", withCosts)).toBe("costs");
  });
});

describe("reportPills", () => {
  it("lists the round-7 order and hides Costs behind its flag", () => {
    expect(reportPills().map((p) => p.key)).toEqual([
      "overview",
      "income",
      "trades",
      "savings",
      "tax",
      "gold",
      "documents",
    ]);
    expect(reportPills(withCosts).map((p) => p.key)).toEqual([
      "overview",
      "income",
      "trades",
      "costs",
      "savings",
      "tax",
      "gold",
      "documents",
    ]);
  });
});

describe("isReportSubPage", () => {
  it("is true only below a report's own path", () => {
    expect(isReportSubPage("/tax/return")).toBe(true);
    expect(isReportSubPage("/tax")).toBe(false);
    expect(isReportSubPage("/tax/")).toBe(false);
    expect(isReportSubPage("/reports")).toBe(false);
    expect(isReportSubPage("/reports/gold")).toBe(false);
    expect(isReportSubPage("/holdings/x")).toBe(false);
  });
});
