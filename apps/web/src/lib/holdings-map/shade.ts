import Decimal from "decimal.js";
import type { HoldingValuation } from "@portfolio/api-client";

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

/** The fields of a holding row {@link shadeFor} reads. `cash` marks a cash cell the map adds. */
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
> & { instrument?: { assetClass: string } | null; cash?: boolean };

/**
 * Lower bounds (percent) of gain steps 1..5 above zero, and of loss steps 1..2 below zero:
 * a loss is `loss-1` down to and including the first bound, `loss-2` down to the second,
 * `loss-3` beyond. Exactly zero is `flat`.
 */
const THRESHOLDS: Record<ShadeBasis, { gain: number[]; loss: number[] }> = {
  cost: { gain: [0, 4, 8, 15, 25], loss: [-5, -10] },
  ytd: { gain: [0, 4, 8, 15, 25], loss: [-5, -10] },
  day: { gain: [0, 0.5, 1, 2, 3], loss: [-0.5, -1.5] },
};

/** Parses a decimal string; null for null, empty or unparseable input. */
function dec(value: string | null | undefined): Decimal | null {
  if (value == null || value.trim() === "") return null;
  try {
    const d = new Decimal(value);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

/**
 * Unrealized gain vs cost as a percent (`unrealizedPnLDisplay / costBasisDisplay × 100`), in
 * Decimal arithmetic. Null when either figure is missing or the cost is zero.
 */
export function costGainPct(row: ShadeRow): Decimal | null {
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
  if (pct.isZero()) return "flat";
  const { gain, loss } = THRESHOLDS[basis];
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
 * rate, or with no figure for the basis is `unmeasured` (never a gain shade); a row only partly
 * valued at cost (`valuedAtCostPartial`) has a real gain and is shaded normally.
 */
export function shadeFor(row: ShadeRow, basis: ShadeBasis): Shade {
  if (row.cash || row.instrument?.assetClass === "cash") return "cash";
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
