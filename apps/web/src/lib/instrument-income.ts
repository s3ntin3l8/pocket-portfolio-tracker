import Decimal from "decimal.js";
import type { IncomeEvent, UpcomingPayment } from "@portfolio/api-client";

/*
 * The instrument income box's payment rows, picked from the `/networth/income` payload the
 * page already loads (`incomeStatsOnce`). Nothing here projects or converts:
 *
 * - `events` only reaches back three years (the route trims it); the lifetime payment count
 *   comes from `byInstrument[].paymentCount`, not from counting `events`.
 * - An event's `amount` is the net cash booked, in the event's own currency. The web has no
 *   FX rates, so the last payment stays in that currency instead of the display currency.
 * - An event's `tax` is the withholding on that payment in the event's own currency (absent
 *   when the stored tax was null or zero). `lastPayment` sums the chosen day's rows.
 * - In `upcoming`, only `announced` / `paid` dividend rows carry an issuer's ex-date. A
 *   `projected` / `grown` row's date is an estimated pay date, not an ex-date, so it is never
 *   offered as the next ex-dividend. A bond's `scheduled` coupon is not shown either: its date
 *   is counted back from maturity, not announced, and drifts for month-end maturities (#1383).
 */

export interface LastPayment {
  date: string;
  amount: string;
  currency: string;
  /** Summed withholding of the day's rows, in `currency`; null when none or zero. */
  tax: string | null;
}

/**
 * The instrument's most recent income payment. Events are per transaction, so one payment
 * held in two depots is two rows on one date: each date's rows are summed. A reversal is a
 * negative row; the TR CSV importer (the one that emits them) always dates it on the payment's
 * own date, so that day nets to zero or less and the payment before it is taken. A negative day
 * AFTER the latest payment (a manual correction, another source) cannot be attributed to one
 * payment, so nothing is shown rather than a payment that may have been reversed. A day that
 * mixes currencies has no single honest amount, so it is left out too.
 */
export function lastPayment(
  events: readonly IncomeEvent[],
  instrumentId: string,
): LastPayment | null {
  const byDate = new Map<string, IncomeEvent[]>();
  for (const e of events) {
    if (e.instrumentId !== instrumentId) continue;
    byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  }
  const dates = [...byDate.keys()].sort().reverse();
  for (const date of dates) {
    const rows = byDate.get(date)!;
    const currency = rows[0]!.currency;
    if (rows.some((e) => e.currency !== currency)) return null;
    const amount = rows.reduce((sum, e) => sum.add(e.amount), new Decimal(0));
    if (amount.gt(0)) {
      const tax = rows.reduce((sum, e) => sum.add(e.tax ?? "0"), new Decimal(0));
      return {
        date,
        amount: amount.toString(),
        currency,
        tax: tax.isZero() ? null : tax.toString(),
      };
    }
    // A later reversal that is not netted on its own payment's day: unattributable.
    if (amount.lt(0)) return null;
  }
  return null;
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

function earliest(rows: UpcomingPayment[]): UpcomingPayment | null {
  return rows.reduce<UpcomingPayment | null>(
    (min, u) => (min && min.date <= u.date ? min : u),
    null,
  );
}
