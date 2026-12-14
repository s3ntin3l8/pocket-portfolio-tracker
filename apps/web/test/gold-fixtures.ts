import type { GoldHoldingRow, GoldPlan, GoldReport } from "@portfolio/api-client";

/** Synthetic gold report fixtures (demo-style figures, no real account data). */
export function plan(over: Partial<GoldPlan> = {}): GoldPlan {
  return {
    loanId: "l1",
    instrumentId: "i1",
    portfolioId: "p1",
    provider: "GALERI24",
    contractNo: "C-0001234",
    currency: "IDR",
    grams: "5",
    purchasePrice: "6000000",
    downPayment: "1000000",
    principal: "5000000",
    marginTotal: "500000",
    tenorMonths: 4,
    monthlyInstallment: "1375000",
    startDate: "2026-01-13",
    paidCount: 1,
    remainingCount: 3,
    closedAt: null,
    paidPrincipal: "1250000",
    paidMargin: "125000",
    outstandingPrincipal: "3750000",
    outstandingTotal: "4125000",
    nextDue: { n: 2, dueDate: "2026-03-13", amount: "1375000", overdue: false },
    completed: false,
    value: "6100000",
    valuedAtCost: false,
    fxMissing: false,
    schedule: [1, 2, 3, 4].map((n) => ({
      n,
      dueDate: `2026-0${n + 1}-13`,
      pokok: "1250000",
      sewaModal: "125000",
      angsuran: "1375000",
      paid: n === 1,
      skipped: false,
      closed: false,
      overdue: false,
    })),
    ...over,
  };
}

/** The same plan paid off early after its first installment. */
export function paidOffPlan(over: Partial<GoldPlan> = {}): GoldPlan {
  const base = plan({ loanId: "l2", instrumentId: "i2", contractNo: "C-0009876", ...over });
  return {
    ...base,
    closedAt: "2026-02-20",
    remainingCount: 0,
    outstandingPrincipal: "0",
    outstandingTotal: "0",
    nextDue: null,
    schedule: base.schedule.map((r) => ({ ...r, closed: !r.paid })),
    ...over,
  };
}

export function holding(over: Partial<GoldHoldingRow> = {}): GoldHoldingRow {
  return {
    portfolioId: "p1",
    instrumentId: "i1",
    symbol: "LM5",
    name: "LM 5 Gram",
    market: "GALERI24",
    grams: "5",
    pricePerGram: "1220000",
    priceAsOf: "2026-03-10T09:00:00.000Z",
    currency: "IDR",
    value: "6100000",
    cost: "6000000",
    unrealized: "100000",
    valuedAtCost: false,
    fxMissing: false,
    ...over,
  };
}

export function report(over: Partial<GoldReport> = {}): GoldReport {
  return {
    displayCurrency: "IDR",
    totals: {
      grams: "10",
      value: "12200000",
      cost: "12000000",
      unrealized: "200000",
      measuredCost: "12000000",
      outstandingByCurrency: { IDR: "3750000" },
      outstandingTotalByCurrency: { IDR: "4125000" },
      outstandingDisplay: "4125000",
    },
    holdings: [holding(), holding({ instrumentId: "i2", symbol: "LM5B", name: "LM 5 Gram bar" })],
    plans: [plan(), paidOffPlan()],
    ...over,
  };
}
