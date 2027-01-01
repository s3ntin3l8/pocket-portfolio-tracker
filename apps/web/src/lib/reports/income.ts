import type { UpcomingPayment } from "@portfolio/api-client";

/**
 * Pure helpers of the Income report (`/income`, STRUCTURE-reports round 8). Every figure comes
 * from `/income`; these only pick, order and key the rows the API returned.
 */

/** Which selection the Income figures were loaded for. The page figures and the timeline's
 *  on-demand older years must read the same scope, or a filtered page shows household rows. */
export type IncomeScope =
  | { kind: "portfolio"; portfolioId: string }
  | { kind: "holder"; holderId: string }
  | { kind: "all" };

/** The `?pay=` key of an upcoming payment. A received payment uses its transaction id; an
 *  upcoming one has none, so it is keyed by instrument and date (`c-` keeps the two apart). */
export function upcomingKey(p: Pick<UpcomingPayment, "instrumentId" | "date">): string {
  return `c-${p.instrumentId}-${p.date}`;
}

/** Whether a `?pay=` value names an upcoming payment rather than a transaction. */
export function isUpcomingKey(key: string): boolean {
  return key.startsWith("c-");
}

/** The upcoming payment a `?pay=` key names, or null. */
export function findUpcoming(upcoming: UpcomingPayment[], key: string): UpcomingPayment | null {
  if (!isUpcomingKey(key)) return null;
  return upcoming.find((p) => upcomingKey(p) === key) ?? null;
}

/** The next `count` payments still to come (on or after `today`, `YYYY-MM-DD`), earliest
 *  first: the "Coming up" box and the strip's "Next payment". Paid rows are left out. */
export function comingUp(upcoming: UpcomingPayment[], today: string, count = 5): UpcomingPayment[] {
  return upcoming
    .filter((p) => p.status !== "paid" && p.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol))
    .slice(0, count);
}

/** Today as `YYYY-MM-DD` (UTC, like the API's dates). */
export function todayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Seasonality steps: none, then five steps of the busiest month (STRUCTURE round 6). */
export const HEAT_STEPS = 5;

/**
 * The seasonality step of a month: 0 for nothing received, else 1–5 by its share of the
 * busiest month (each step a fifth). Relative, so it reads the same in any display currency.
 */
export function heatStep(value: number, max: number): number {
  if (!(value > 0) || !(max > 0)) return 0;
  return Math.min(HEAT_STEPS, Math.max(1, Math.ceil((value / max) * HEAT_STEPS)));
}

/** The gain-colour opacity of a seasonality step (round 6: 20/38/58/78/100%). */
export const HEAT_OPACITY = [0, 0.2, 0.38, 0.58, 0.78, 1] as const;

/** The upper bound of each step, for the legend: the busiest month split in fifths. */
export function heatBounds(max: number): number[] {
  return Array.from({ length: HEAT_STEPS }, (_, i) => (max * (i + 1)) / HEAT_STEPS);
}

/** Calendar statuses as the page names them: announced by the issuer, or projected. */
export type PaymentState = "announced" | "scheduled" | "projected";

export function paymentState(status: UpcomingPayment["status"]): PaymentState {
  if (status === "announced" || status === "paid") return "announced";
  if (status === "scheduled") return "scheduled";
  return "projected";
}

/** The calendar's window: the first day of this month and of the month 11 months on (UTC), the
 *  same 12 months `IncomeCalendar` buckets payments into. */
export function calendarWindow(now: Date = new Date()): { from: Date; to: Date } {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  return { from: new Date(Date.UTC(y, m, 1)), to: new Date(Date.UTC(y, m + 11, 1)) };
}

/** The `Income` message of each state's word, a closed map (no template-literal keys). */
export const STATE_LABEL_KEY = {
  announced: "state.announced",
  scheduled: "state.scheduled",
  projected: "state.projected",
} as const satisfies Record<PaymentState, string>;

/** The `Income` message saying where an upcoming payment's amount comes from. */
export const STATE_BASIS_KEY = {
  announced: "pay.basis.announced",
  scheduled: "pay.basis.scheduled",
  projected: "pay.basis.projected",
} as const satisfies Record<PaymentState, string>;
