import { describe, expect, it } from "vitest";
import {
  isPlanFinished,
  maskContract,
  nextInstallment,
  openMargin,
  planForHolding,
  scheduleView,
  sharedBuybackPrice,
  sortPlans,
  sumDecimal,
} from "../src/lib/reports/gold";
import { holding, paidOffPlan, plan } from "./gold-fixtures";

describe("gold report helpers", () => {
  it("treats a paid-off or completed plan as finished", () => {
    expect(isPlanFinished(plan())).toBe(false);
    expect(isPlanFinished(paidOffPlan())).toBe(true);
    expect(isPlanFinished(plan({ completed: true }))).toBe(true);
  });

  it("sorts open plans by next installment and finished plans latest first", () => {
    const a = plan({
      loanId: "a",
      nextDue: { n: 2, dueDate: "2026-05-01", amount: "1", overdue: false },
    });
    const b = plan({
      loanId: "b",
      nextDue: { n: 2, dueDate: "2026-04-01", amount: "1", overdue: false },
    });
    const c = paidOffPlan({ loanId: "c", closedAt: "2024-01-01" });
    const d = paidOffPlan({ loanId: "d", closedAt: "2025-01-01" });
    const { open, finished } = sortPlans([a, c, b, d]);
    expect(open.map((p) => p.loanId)).toEqual(["b", "a"]);
    expect(finished.map((p) => p.loanId)).toEqual(["d", "c"]);
  });

  it("masks all but the last four characters of a contract number", () => {
    expect(maskContract("C-0001234")).toBe("••••1234");
    expect(maskContract("12")).toBe("12");
    expect(maskContract(null)).toBeNull();
  });

  it("names one buyback price only when every priced holding shares it", () => {
    expect(sharedBuybackPrice([holding(), holding({ instrumentId: "x" })])).toEqual({
      price: "1220000",
      currency: "IDR",
      asOf: "2026-03-10T09:00:00.000Z",
    });
    expect(
      sharedBuybackPrice([holding(), holding({ instrumentId: "x", pricePerGram: "1300000" })]),
    ).toBeNull();
    expect(sharedBuybackPrice([holding({ pricePerGram: null, currency: null })])).toBeNull();
  });

  it("picks the earliest next installment", () => {
    expect(nextInstallment([plan(), plan({ nextDue: null })])).toBe("2026-03-13");
    expect(nextInstallment([])).toBeNull();
  });

  it("matches a holding to its plan by depot and instrument, open plans first", () => {
    const open = plan({ loanId: "open" });
    const done = paidOffPlan({ loanId: "done", instrumentId: "i1" });
    expect(planForHolding(holding(), [done, open])?.loanId).toBe("open");
    expect(planForHolding(holding({ portfolioId: "p9" }), [open])).toBeNull();
  });

  it("folds paid and paid-off installments and lists the rest", () => {
    const view = scheduleView(paidOffPlan().schedule);
    expect(view.paid?.count).toBe(1);
    expect(view.closed?.from.n).toBe(2);
    expect(view.closed?.to.n).toBe(4);
    expect(view.open).toEqual([]);
    const openView = scheduleView(plan().schedule);
    expect(openView.paid?.count).toBe(1);
    expect(openView.closed).toBeNull();
    expect(openView.open.map((r) => r.n)).toEqual([2, 3, 4]);
  });

  it("sums the margin of the installments not paid yet", () => {
    expect(openMargin(plan())).toBe("375000");
  });

  it("sums decimal strings without float drift", () => {
    expect(sumDecimal(["0.1", "0.2"])).toBe("0.3");
    expect(sumDecimal(["1e+3", "0.1234567"])).toBe("1000.1234567");
    expect(sumDecimal(["10", "-2.5"])).toBe("7.5");
    expect(sumDecimal([])).toBe("0");
  });
});
