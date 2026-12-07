import type { GoldHoldingRow, GoldPlan, GoldPlanScheduleRow } from "@portfolio/api-client";

/**
 * Pure helpers of the Gold report (`/reports/gold`, STRUCTURE-reports round 6 "Gold: one list of
 * plans"). They only pick and group what `GET /networth/gold` already returns; no figure the API
 * gives is recomputed here.
 */

/** A plan with nothing left to pay: paid off early (`closedAt`) or every installment paid. */
export const isPlanFinished = (plan: GoldPlan): boolean =>
  plan.closedAt !== null || plan.completed;

/** Open plans first (soonest next installment first), then finished plans (latest first). */
export function sortPlans(plans: GoldPlan[]): { open: GoldPlan[]; finished: GoldPlan[] } {
  const open = plans
    .filter((p) => !isPlanFinished(p))
    .sort((a, b) => (a.nextDue?.dueDate ?? "9999").localeCompare(b.nextDue?.dueDate ?? "9999"));
  const finished = plans
    .filter(isPlanFinished)
    .sort((a, b) => (b.closedAt ?? b.startDate).localeCompare(a.closedAt ?? a.startDate));
  return { open, finished };
}

/** The contract number with all but its last four characters hidden ("••••4821"). */
export function maskContract(contractNo: string | null): string | null {
  if (!contractNo) return null;
  const tail = contractNo.slice(-4);
  return contractNo.length > 4 ? `••••${tail}` : tail;
}

/**
 * The one buyback price per gram the strip can name: only when every priced holding shares the
 * same price and currency (one dealer). Several prices: null, and the strip points at the table.
 */
export function sharedBuybackPrice(
  holdings: GoldHoldingRow[],
): { price: string; currency: string } | null {
  const priced = holdings.filter((h) => h.pricePerGram !== null && h.currency !== null);
  if (priced.length === 0) return null;
  const [first] = priced;
  const same = priced.every(
    (h) => Number(h.pricePerGram) === Number(first.pricePerGram) && h.currency === first.currency,
  );
  return same ? { price: first.pricePerGram as string, currency: first.currency as string } : null;
}

/** The earliest next installment across the open plans, or null. */
export function nextInstallment(open: GoldPlan[]): string | null {
  const dates = open.flatMap((p) => (p.nextDue ? [p.nextDue.dueDate] : []));
  return dates.length === 0 ? null : dates.sort()[0];
}

/** The plan financing a holding (same depot and instrument): an open one before a finished one. */
export function planForHolding(holding: GoldHoldingRow, plans: GoldPlan[]): GoldPlan | null {
  const own = plans.filter(
    (p) => p.portfolioId === holding.portfolioId && p.instrumentId === holding.instrumentId,
  );
  return own.find((p) => !isPlanFinished(p)) ?? own[0] ?? null;
}

/** A run of installments folded into one schedule row. */
export interface FoldedRun {
  kind: "paid" | "closed";
  from: GoldPlanScheduleRow;
  to: GoldPlanScheduleRow;
  count: number;
  /** Sum of the run's installments (principal + margin) as a decimal string. */
  total: string;
  rows: GoldPlanScheduleRow[];
}

/** The schedule as the overlay draws it: paid installments folded into one row, installments
 *  settled by an early payoff into another, the rest (skipped, overdue, upcoming) one by one. */
export function scheduleView(schedule: GoldPlanScheduleRow[]): {
  paid: FoldedRun | null;
  closed: FoldedRun | null;
  open: GoldPlanScheduleRow[];
} {
  const fold = (kind: FoldedRun["kind"], rows: GoldPlanScheduleRow[]): FoldedRun | null =>
    rows.length === 0
      ? null
      : {
          kind,
          from: rows[0],
          to: rows[rows.length - 1],
          count: rows.length,
          total: sumDecimal(rows.map((r) => r.angsuran)),
          rows,
        };
  const sorted = [...schedule].sort((a, b) => a.n - b.n);
  return {
    paid: fold(
      "paid",
      sorted.filter((r) => r.paid),
    ),
    closed: fold(
      "closed",
      sorted.filter((r) => !r.paid && r.closed),
    ),
    open: sorted.filter((r) => !r.paid && !r.closed),
  };
}

/** Margin of the installments not paid yet: what an early payoff would leave unpaid if the
 *  dealer waives it. Read from the schedule's own rows. */
export function openMargin(plan: GoldPlan): string {
  return sumDecimal(plan.schedule.filter((r) => !r.paid && !r.closed).map((r) => r.sewaModal));
}

/**
 * Sum decimal strings exactly enough for display. Amounts here are whole rupiah or cents, so a
 * scaled-integer sum (6 decimal places) is exact; it avoids float drift over many rows.
 */
export function sumDecimal(values: string[]): string {
  const SCALE = 1_000_000n;
  let total = 0n;
  for (const v of values) {
    const [int, frac = ""] = v.replace(/^-/, "").split(".");
    const n = BigInt(int || "0") * SCALE + BigInt((frac + "000000").slice(0, 6));
    total += v.startsWith("-") ? -n : n;
  }
  const neg = total < 0n;
  const abs = neg ? -total : total;
  const frac = (abs % SCALE).toString().padStart(6, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${abs / SCALE}${frac ? `.${frac}` : ""}`;
}
