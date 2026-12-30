import { Decimal } from "decimal.js";
import type { CorporateAction } from "./types.js";
import { splitAdjustmentFactor } from "./twr.js";
import { daysBetweenKeys } from "./date-utils.js";
import {
  MAX_PRICE_CARRY_FORWARD_DAYS,
  PERIOD_GAIN_MAX_PCT,
  PERIOD_LOSS_MAX_PCT,
} from "./sanity-gates.js";

/** Whether the instrument's stored closes can be used to measure a period move. */
export function hasObservedPriceSeries({
  assetClass,
  manualPrice,
}: {
  assetClass: string;
  manualPrice: string | null;
}): boolean {
  // Backfill writes par closes for bonds without a manual price and copies a single NAV
  // across dates for mutual funds.
  if (assetClass === "mutual_fund") return false;
  if (assetClass === "bond") return manualPrice !== null && new Decimal(manualPrice).gt(0);
  return true;
}

/** A price observation: the close (instrument currency, decimal string) and its YYYY-MM-DD date. */
export interface DatedPrice {
  close: string;
  date: string;
}

export interface PeriodPriceChangeInput {
  instrumentId: string;
  /** The period's opening price. The start split factor is taken at `start.date`. */
  start: DatedPrice | null;
  /**
   * The closing price, dated by the day the price belongs to. Stale when `asOf − end.date`
   * exceeds the carry-forward window.
   */
  end: DatedPrice | null;
  /** Splits and bonus issues (other action types do not adjust the price). */
  corporateActions: CorporateAction[];
  /** YYYY-MM-DD the move is measured up to. */
  asOf: string;
}

/**
 * Why a period move could not be measured:
 * - `missing`: no start or end price, or a start price that is not positive.
 * - `stale`: the end price is older than `MAX_PRICE_CARRY_FORWARD_DAYS` before `asOf`.
 * - `invalid`: a split factor of zero (a corrupt corporate action).
 * - `implausible`: the move fails the period sanity gate (`pct` is the rejected value).
 */
export type PeriodPriceChange =
  | { ok: true; pct: number }
  | { ok: false; reason: "missing" | "stale" | "invalid" }
  | { ok: false; reason: "implausible"; pct: number };

/**
 * An instrument's split-adjusted price move from `start` to `end`, as a fraction (0.25 = +25%),
 * in the instrument's own currency. A price move, not a holder's return: it is the same for every
 * depot holding the instrument.
 *
 * Each price is divided by `splitAdjustmentFactor` at its own point in time (the start price at
 * `start.date`, the end price at `end.date`), so a 4:1 split during the period does not read as a
 * −75% move; a close carried forward from before a split stays in pre-split terms (#1334). Moves beyond `PERIOD_GAIN_MAX_PCT` / `PERIOD_LOSS_MAX_PCT` are rejected as data
 * artifacts (a missing split, a unit mismatch), never clamped.
 *
 * Shared by the Insights best/worst performers and the per-holding `ytdChangePct`: one arithmetic,
 * staleness rule and sanity gate. The callers choose the start close (Insights: on or before the
 * period boundary; `ytdChangePct`: strictly before 1 January), see docs/integrity.md.
 */
export function periodPriceChange(input: PeriodPriceChangeInput): PeriodPriceChange {
  const { start, end, instrumentId, corporateActions, asOf } = input;
  if (!start || !end || new Decimal(start.close).lte(0)) return { ok: false, reason: "missing" };
  if (daysBetweenKeys(end.date, asOf) > MAX_PRICE_CARRY_FORWARD_DAYS) {
    return { ok: false, reason: "stale" };
  }
  const saStart = splitAdjustmentFactor(corporateActions, instrumentId, start.date);
  const saEnd = splitAdjustmentFactor(corporateActions, instrumentId, end.date);
  if (saStart.isZero() || saEnd.isZero()) return { ok: false, reason: "invalid" };
  const adjustedStart = new Decimal(start.close).div(saStart);
  const adjustedEnd = new Decimal(end.close).div(saEnd);
  const pct = adjustedEnd.div(adjustedStart).toNumber() - 1;
  if (pct > PERIOD_GAIN_MAX_PCT / 100 || pct < -PERIOD_LOSS_MAX_PCT / 100) {
    return { ok: false, reason: "implausible", pct };
  }
  return { ok: true, pct };
}

/**
 * Year-to-date price change: from the last close before 1 January of `asOf`'s year to `end`.
 * `start` must be that close (dated before 1 January); anything else means the instrument was
 * first priced during the year and has no value. Null, never 0, whenever the move cannot be
 * measured (see {@link periodPriceChange}).
 */
export function yearToDateChange(input: PeriodPriceChangeInput): number | null {
  const yearStart = `${input.asOf.slice(0, 4)}-01-01`;
  if (input.start && input.start.date >= yearStart) return null;
  const r = periodPriceChange(input);
  return r.ok ? r.pct : null;
}
