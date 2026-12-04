import type Decimal from "decimal.js";
import type { HoldingValuation } from "@portfolio/api-client";
import { parseDecimal as dec } from "./decimal";

/**
 * The gain or loss shade of a position on the holdings map and on a position row's heat tab
 * (DESIGN.md "Holdings map", "The Basis Rule"). Pure; the matching CSS utilities are
 * `bg-heat-*` in `globals.css`, reached through {@link SHADE_CLASS}.
 */

/** What the colour measures: gain vs cost of the holding, today's move, or the move this year. */
export type ShadeBasis = "cost" | "day" | "ytd";

/** One map shade. `unmeasured` (hatched, neutral) is never a gain or loss colour. */
export type Shade =
  | "gain-1"
  | "gain-2"
  | "gain-3"
  | "gain-4"
  | "gain-5"
  | "loss-1"
  | "loss-2"
  | "loss-3"
  | "flat"
  | "cash"
  | "unmeasured";

/**
 * The fields of a holding row {@link shadeFor} reads. Cash is not a holding (no asset class
 * "cash"), so the map marks the cash cells it adds with `cash: true`.
 */
export type ShadeRow = Partial<
  Pick<
    HoldingValuation,
    | "unrealizedPnLDisplay"
    | "costBasisDisplay"
    | "dayChangePct"
    | "ytdChangePct"
    | "valuedAtCost"
    | "valuedAtCostPartial"
    | "fxMissing"
  >
> & { cash?: boolean };

/**
 * Lower bounds (percent) of gain steps 1..5 above zero, and of loss steps 1..2 below zero:
 * a loss is `loss-1` down to and including the first bound, `loss-2` down to the second,
 * `loss-3` beyond. Exactly zero is `flat`.
 */
interface Scale {
  gain: readonly number[];
  loss: readonly number[];
}
/** The scale for gains over months or years: vs cost and this year share it. */
const LONG_SCALE: Scale = { gain: [0, 4, 8, 15, 25], loss: [-5, -10] };
/** The scale for one day's move. */
const DAY_SCALE: Scale = { gain: [0, 0.5, 1, 2, 3], loss: [-0.5, -1.5] };
const THRESHOLDS: Record<ShadeBasis, Scale> = { cost: LONG_SCALE, ytd: LONG_SCALE, day: DAY_SCALE };

/** The percent from which a gain takes the strongest step (`gain-5`) on a basis: the legend's top. */
export function gainScaleTop(basis: ShadeBasis): number {
  return THRESHOLDS[basis].gain[THRESHOLDS[basis].gain.length - 1]!;
}

/**
 * Unrealized gain vs cost as a percent (`unrealizedPnLDisplay / costBasisDisplay × 100`), in
 * Decimal arithmetic. Null when either figure is missing or the cost is zero.
 *
 * Also null for a `valuedAtCostPartial` row (a merged row where some depots hold the position at
 * cost): its cost basis is summed over every depot, but the at-cost depots add 0 to its P&L, so
 * the ratio divides a partly measured P&L by the full cost and reads too close to zero (a
 * lighter gain or loss step). There is no figure for the measured part alone, so vs cost it is
 * unmeasured. Today and this year are price moves, the same for every depot, and stay measured.
 */
export function costGainPct(row: ShadeRow): Decimal | null {
  if (row.valuedAtCostPartial) return null;
  const pnl = dec(row.unrealizedPnLDisplay);
  const cost = dec(row.costBasisDisplay);
  if (!pnl || !cost || cost.isZero()) return null;
  return pnl.div(cost.abs()).times(100);
}

/** The percent figure the basis colours by, or null when it cannot be measured. */
export function shadePct(row: ShadeRow, basis: ShadeBasis): Decimal | null {
  if (basis === "cost") return costGainPct(row);
  return dec(basis === "day" ? row.dayChangePct : row.ytdChangePct);
}

/** Maps a percent to its step on the given basis' scale. */
export function shadeForPct(pct: Decimal, basis: ShadeBasis): Shade {
  return stepOn(pct, THRESHOLDS[basis]);
}

function stepOn(pct: Decimal, { gain, loss }: Scale): Shade {
  if (pct.isZero()) return "flat";
  if (pct.gt(0)) {
    let step = 1;
    for (let i = 1; i < gain.length; i++) if (pct.gte(gain[i]!)) step = i + 1;
    return `gain-${step}` as Shade;
  }
  if (pct.gte(loss[0]!)) return "loss-1";
  if (pct.gte(loss[1]!)) return "loss-2";
  return "loss-3";
}

/**
 * The shade of a holding row on a basis. Cash is `cash`. A row valued at cost, without an FX
 * rate, or with no figure for the basis is `unmeasured` (never a gain shade). A row only partly
 * valued at cost (`valuedAtCostPartial`) is `unmeasured` vs cost (see {@link costGainPct}) and
 * shaded normally today and this year.
 */
export function shadeFor(row: ShadeRow, basis: ShadeBasis): Shade {
  if (row.cash) return "cash";
  if (row.valuedAtCost || row.fxMissing) return "unmeasured";
  const pct = shadePct(row, basis);
  return pct ? shadeForPct(pct, basis) : "unmeasured";
}

/**
 * The utility class for each shade: background plus the text colour that reads on it in the
 * current theme. Literal strings, so Tailwind sees every class.
 */
export const SHADE_CLASS: Record<Shade, string> = {
  "gain-1": "bg-heat-gain-1",
  "gain-2": "bg-heat-gain-2",
  "gain-3": "bg-heat-gain-3",
  "gain-4": "bg-heat-gain-4",
  "gain-5": "bg-heat-gain-5",
  "loss-1": "bg-heat-loss-1",
  "loss-2": "bg-heat-loss-2",
  "loss-3": "bg-heat-loss-3",
  flat: "bg-heat-flat",
  cash: "bg-heat-cash",
  unmeasured: "bg-heat-unmeasured",
};

/**
 * The scale for one calendar month's time-weighted return (Insights › Streaks heatmap): a month
 * moves far less than a holding does since purchase, so it has its own steps. Not a map basis
 * (the map's `?basis=` never selects it).
 */
const MONTH_SCALE: Scale = { gain: [0, 1, 2, 4, 8], loss: [-1, -3] };

/**
 * The shade of one month's return, given as a fraction ("0.012" = +1.2%). A month of exactly 0
 * takes the lightest gain step: the API counts a month as positive when its return is ≥ 0, so
 * the green cells add up to the card's "positive months". Null when unparsable.
 */
export function monthShade(returnFraction: string): Shade | null {
  const f = dec(returnFraction);
  if (!f) return null;
  return f.isZero() ? "gain-1" : stepOn(f.times(100), MONTH_SCALE);
}
