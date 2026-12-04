import Decimal from "decimal.js";
import type { IncomeEvent, UpcomingPayment } from "@portfolio/api-client";

/*
 * The instrument income box's payment rows, picked from the `/networth/income` payload the
 * page already loads (`incomeStatsOnce`). Nothing here projects or converts:
 *
 * - `events` only reaches back three years (the route trims it), so there is no lifetime
 *   payment count to derive from it, and an event carries no withheld tax. Neither is shown.
 * - An event's `amount` is the net cash booked, in the event's own currency. The web has no
 *   FX rates, so the last payment stays in that currency instead of the display currency.
 * - In `upcoming`, only `announced` / `paid` dividend rows carry an issuer's ex-date. A
 *   `projected` / `grown` row's date is an estimated pay date, not an ex-date, so it is never
 *   offered as the next ex-dividend. A `scheduled` coupon comes from the bond's stored terms
 *   (maturity date and coupon frequency).
 */

export interface LastPayment {
  date: string;
  amount: string;
  currency: string;
}

/**
 * The instrument's most recent income payment. Events are per transaction, so one payment
 * held in two depots is two rows on one date: the latest date's rows are summed. When that
 * date mixes currencies there is no single honest amount, and the row is left out.
 */
export function lastPayment(
  events: readonly IncomeEvent[],
  instrumentId: string,
): LastPayment | null {
  const own = events.filter((e) => e.instrumentId === instrumentId);
  if (own.length === 0) return null;
  const latest = own.reduce((max, e) => (e.date > max ? e.date : max), own[0]!.date);
  const onLatest = own.filter((e) => e.date === latest);
  const currency = onLatest[0]!.currency;
  if (onLatest.some((e) => e.currency !== currency)) return null;
  const amount = onLatest.reduce((sum, e) => sum.add(e.amount), new Decimal(0));
  return { date: latest, amount: amount.toString(), currency };
}

const CONFIRMED_DIVIDEND = new Set<UpcomingPayment["status"]>(["announced", "paid"]);

/**
 * The earliest issuer-announced ex-dividend date for the instrument, or null. The API only
 * lists future ex-dates, so the list is not re-filtered against the browser's clock.
 */
export function nextExDividend(
  upcoming: readonly UpcomingPayment[],
  instrumentId: string,
): UpcomingPayment | null {
  return earliest(
    upcoming.filter(
      (u) =>
        u.instrumentId === instrumentId &&
        u.kind === "dividend" &&
        CONFIRMED_DIVIDEND.has(u.status),
    ),
  );
}

/** The bond's next coupon on its stored schedule, or null. */
export function nextCoupon(
  upcoming: readonly UpcomingPayment[],
  instrumentId: string,
): UpcomingPayment | null {
  return earliest(
    upcoming.filter(
      (u) => u.instrumentId === instrumentId && u.kind === "coupon" && u.status === "scheduled",
    ),
  );
}

function earliest(rows: UpcomingPayment[]): UpcomingPayment | null {
  return rows.reduce<UpcomingPayment | null>(
    (min, u) => (min && min.date <= u.date ? min : u),
    null,
  );
}
