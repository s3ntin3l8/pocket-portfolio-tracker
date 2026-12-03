import { Decimal } from "decimal.js";
import { and, desc, inArray, isNull, lt } from "drizzle-orm";
import { corporateActions, prices } from "@portfolio/db";
import {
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
  /** Each instrument's last stored close before 1 January of `asOf`'s year. */
  startPrices: Map<string, DatedPrice>;
  /** The price-adjusting corporate actions (splits, bonus issues) of those instruments. */
  corporateActions: CorporateAction[];
}

/**
 * Load the start prices (one `DISTINCT ON` query for every instrument) and the splits/bonus
 * issues that adjust them. Splits and bonus issues are global rows (`portfolioId` null; only a
 * merger is depot-specific and it does not adjust the price), and loading them once here, not
 * by concatenating each portfolio's valuation list, keeps one row per action: a split listed
 * twice would be applied twice.
 */
export async function loadYtdInputs(
  db: DB,
  instrumentIds: string[],
  now: Date,
): Promise<YtdInputs> {
  const asOf = now.toISOString().slice(0, 10);
  const ids = [...new Set(instrumentIds)];
  if (ids.length === 0) return { asOf, startPrices: new Map(), corporateActions: [] };
  const yearStart = `${asOf.slice(0, 4)}-01-01`;
  const [startRows, caRows] = await Promise.all([
    db
      .selectDistinctOn([prices.instrumentId], {
        instrumentId: prices.instrumentId,
        date: prices.date,
        close: prices.close,
      })
      .from(prices)
      .where(and(inArray(prices.instrumentId, ids), lt(prices.date, yearStart)))
      .orderBy(prices.instrumentId, desc(prices.date)),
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
  ]);
  return {
    asOf,
    startPrices: new Map(startRows.map((r) => [r.instrumentId, { close: r.close, date: r.date }])),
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
 * conversion happens here, at the API boundary, and nowhere else. Null, never 0, when it cannot be measured: no close before
 * 1 January, no usable price (`valuedAtCost`, which is also how a stale price arrives here), no
 * FX rate (`fxMissing`), or a move that fails the period sanity gate.
 *
 * The end price is the row's own `price`, the quote it is valued at. The valuation already
 * refuses a quote older than `MAX_PRICE_CARRY_FORWARD_DAYS` (that row is valued at cost), so the
 * end price is dated `asOf`.
 */
export function ytdChangeFor(
  row: Pick<HoldingValuation, "instrumentId" | "price" | "valuedAtCost" | "fxMissing">,
  inputs: YtdInputs,
): string | null {
  if (row.price == null || row.valuedAtCost || row.fxMissing) return null;
  const fraction = yearToDateChange({
    instrumentId: row.instrumentId,
    start: inputs.startPrices.get(row.instrumentId) ?? null,
    end: { close: row.price, date: inputs.asOf },
    corporateActions: inputs.corporateActions,
    asOf: inputs.asOf,
  });
  return fraction === null ? null : new Decimal(fraction).mul(100).toString();
}
