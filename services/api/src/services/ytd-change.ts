import { Decimal } from "decimal.js";
import { and, desc, inArray, isNull, lte, sql } from "drizzle-orm";
import { corporateActions, instruments, prices } from "@portfolio/db";
import {
  hasObservedPriceSeries,
  toDateKey,
  yearToDateChange,
  type CorporateAction,
  type DatedPrice,
  type HoldingValuation,
} from "@portfolio/core";
import type { DB } from "../db/client.js";

/**
 * Everything the per-holding year-to-date price change needs beyond the valued row itself,
 * loaded once per request for every instrument in it.
 */
export interface YtdInputs {
  /** YYYY-MM-DD (UTC) the change is measured up to: today. */
  asOf: string;
  /** Instruments whose backfilled closes do not measure a price move. */
  unmeasuredIds: Set<string>;
  /** Each instrument's last stored close before 1 January of `asOf`'s year. */
  startPrices: Map<string, DatedPrice>;
  /**
   * Each instrument's latest stored close on or before `asOf`: the last known price date, for a
   * row whose price carries no date of its own (see {@link ytdChangeFor}).
   */
  lastCloseDates: Map<string, string>;
  /** The price-adjusting corporate actions (splits, bonus issues) of those instruments. */
  corporateActions: CorporateAction[];
}

/**
 * Load the start prices and the last stored close dates (one `DISTINCT ON` scan for both, for
 * every instrument) and the splits/bonus issues that adjust them. Splits and bonus issues are
 * global rows (`portfolioId` null; only a merger is depot-specific and it does not adjust the
 * price), and loading them once here, not by concatenating each portfolio's valuation list,
 * keeps one row per action: a split listed twice would be applied twice.
 */
export async function loadYtdInputs(
  db: DB,
  instrumentIds: string[],
  now: Date,
): Promise<YtdInputs> {
  const asOf = toDateKey(now);
  const ids = [...new Set(instrumentIds)];
  if (ids.length === 0) {
    return {
      asOf,
      unmeasuredIds: new Set(),
      startPrices: new Map(),
      lastCloseDates: new Map(),
      corporateActions: [],
    };
  }
  // One scan for both price lookups: DISTINCT ON (instrument, before-1-January) keeps, per
  // instrument, the latest close before 1 January (the start) and the latest close from 1 January
  // up to today. The last stored close overall is the later of the two. The year is an integer
  // from the date key, inlined (no bind parameter) so the DISTINCT ON and ORDER BY expressions
  // are textually identical, as Postgres requires.
  const year = Number(asOf.slice(0, 4));
  const preYear = sql<boolean>`(${prices.date} < make_date(${sql.raw(String(year))}, 1, 1))`;
  const [priceRows, caRows, instrumentRows] = await Promise.all([
    db
      .selectDistinctOn([prices.instrumentId, preYear], {
        instrumentId: prices.instrumentId,
        date: prices.date,
        close: prices.close,
        preYear,
      })
      .from(prices)
      .where(and(inArray(prices.instrumentId, ids), lte(prices.date, asOf)))
      .orderBy(prices.instrumentId, preYear, desc(prices.date)),
    db
      .select()
      .from(corporateActions)
      .where(
        and(
          inArray(corporateActions.instrumentId, ids),
          inArray(corporateActions.type, ["split", "bonus"]),
          isNull(corporateActions.portfolioId),
        ),
      ),
    db
      .select({
        id: instruments.id,
        assetClass: instruments.assetClass,
        manualPrice: instruments.manualPrice,
      })
      .from(instruments)
      .where(inArray(instruments.id, ids)),
  ]);
  const startPrices = new Map<string, DatedPrice>();
  const lastCloseDates = new Map<string, string>();
  for (const r of priceRows) {
    if (r.preYear) startPrices.set(r.instrumentId, { close: r.close, date: r.date });
    const last = lastCloseDates.get(r.instrumentId);
    if (last === undefined || r.date > last) lastCloseDates.set(r.instrumentId, r.date);
  }
  return {
    asOf,
    unmeasuredIds: new Set(
      instrumentRows.filter((i) => !hasObservedPriceSeries(i)).map((i) => i.id),
    ),
    startPrices,
    lastCloseDates,
    corporateActions: caRows.map((r) => ({
      instrumentId: r.instrumentId,
      type: r.type,
      ratio: r.ratio,
      exDate: new Date(r.exDate),
    })),
  };
}

/**
 * `ytdChangePct` for one valued holding row (merged or per depot): the instrument's price change
 * since the last close before 1 January, split adjusted, in the instrument's own currency, as a
 * PERCENT decimal string ("25" = +25%), the same unit and serialization as `dayChangePct` on the
 * same row. Core (`yearToDateChange`, shared with the Insights movers) works in fractions; the
 * conversion happens here, at the API boundary, and nowhere else. Null, never 0, when it cannot
 * be measured: synthetic price series, no close before 1 January, no usable price
 * (`valuedAtCost`), no FX rate (`fxMissing`), a stale end price, or a move that fails the period
 * sanity gate.
 *
 * The end price is the row's own `price`, the price it is valued at, dated by `priceDate`: the
 * day that price belongs to, from the valuation (`Valuation.priceDates`). A dated end price is
 * split adjusted at its own date, so a close carried forward over a split stays in pre-split
 * terms, and it goes stale like any other close.
 *
 * An undated live quote (`priceDate` null) is measured as of today,
 * unless a split or bonus issue is dated after the instrument's last known price date (its latest
 * stored close, `lastCloseDates`) and on or before today: then whether the price is in pre- or
 * post-split terms is unknown, and the figure is null.
 */
export function ytdChangeFor(
  row: Pick<HoldingValuation, "instrumentId" | "price" | "valuedAtCost" | "fxMissing">,
  priceDate: string | null,
  inputs: YtdInputs,
): string | null {
  if (inputs.unmeasuredIds.has(row.instrumentId)) return null;
  if (row.price == null || row.valuedAtCost || row.fxMissing) return null;
  if (priceDate === null) {
    const lastKnown = inputs.lastCloseDates.get(row.instrumentId);
    const adjustsAfterLastKnown = inputs.corporateActions.some((ca) => {
      // Only splits and bonus issues change the terms a price is quoted in (the same types
      // `splitAdjustmentFactor` applies); a rights issue or merger must not null the figure.
      if (ca.instrumentId !== row.instrumentId) return false;
      if (ca.type !== "split" && ca.type !== "bonus") return false;
      const exDate = toDateKey(new Date(ca.exDate));
      return (lastKnown === undefined || exDate > lastKnown) && exDate <= inputs.asOf;
    });
    if (adjustsAfterLastKnown) return null;
  }
  const fraction = yearToDateChange({
    instrumentId: row.instrumentId,
    start: inputs.startPrices.get(row.instrumentId) ?? null,
    end: { close: row.price, date: priceDate ?? inputs.asOf },
    corporateActions: inputs.corporateActions,
    asOf: inputs.asOf,
  });
  return fraction === null ? null : new Decimal(fraction).mul(100).toString();
}
