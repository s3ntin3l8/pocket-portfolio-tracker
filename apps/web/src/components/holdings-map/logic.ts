import type Decimal from "decimal.js";
import {
  DEFAULT_LABEL_HEIGHT,
  layoutCells,
  layoutMap,
  type MapGroupRect,
  type MapRect,
} from "@/lib/holdings-map/layout";
import { shadePct, type ShadeBasis } from "@/lib/holdings-map/shade";
import type { MapGroup, MapPosition, MapView } from "./model";

/**
 * The holdings map's pure geometry and interaction rules: no React, no DOM, so each rule has a
 * unit test of its own (DESIGN.md "Holdings map").
 */

/** A group narrower than this (px) moves into a full-width own row: room for code and name. */
export const MIN_GROUP_WIDTH = 96;
/** Gap (px) between groups. */
export const GROUP_GAP = 8;
/** Gap (px) between cells; 1px between cells this small on their short side, so they keep colour. */
export const CELL_GAP = 3;
export const THIN_CELL = 14;
/** A cell smaller than this on its short side draws 2px corners (DESIGN.md Shapes). */
export const SMALL_CELL = 22;
/** On touch, a cell smaller than this on its short side zooms into its group instead. */
export const TOUCH_MIN = 44;
/** A click anywhere in a group smaller than this on its short side zooms into it. */
export const SLIVER_GROUP = 88;

/** The URL values of the two switches; the default of each is an absent param. */
export const DEFAULT_VIEW: MapView = "depot";

/**
 * The map box's size (DESIGN.md Layout): tall on a phone, by width on a tablet; on the desktop grid
 * it fills its cell beside the rail, at least the window-height size. The cell's height does not
 * depend on any interaction, so the box keeps its size through zoom, pin and switches. Shared with
 * the loading skeleton, so the page does not move when the map arrives.
 */
export const MAP_BOX_FULL =
  "h-[clamp(34rem,160vw,41rem)] shrink-0 tab:h-[clamp(26rem,58vw,44rem)] @min-[72rem]/bento:h-auto @min-[72rem]/bento:min-h-[max(24rem,min(calc(100vh-31rem),38rem))] @min-[72rem]/bento:flex-1";
/** The slim band for one or two positions. */
export const MAP_BOX_SLIM = "h-40 shrink-0";
export const DEFAULT_BASIS: ShadeBasis = "cost";
export const BASES: readonly ShadeBasis[] = ["cost", "day", "ytd"];

/** Message keys (namespace `HoldingsMap`) per switch value: literal keys, so next-intl checks them. */
export const VIEW_KEY = { depot: "view.depot", person: "view.person", type: "view.type" } as const;
export const VIEW_PICK_KEY = {
  depot: "viewPick.depot",
  person: "viewPick.person",
  type: "viewPick.type",
} as const;
export const BASIS_OPTION_KEY = {
  cost: "basisOption.cost",
  day: "basisOption.day",
  ytd: "basisOption.ytd",
} as const;
export const BASIS_KEY = { cost: "basis.cost", day: "basis.day", ytd: "basis.ytd" } as const;

/** A `?view=` value, or `fallback` (the scope's default grouping) when absent or unknown. */
export function parseView(v: string | null | undefined, fallback: MapView = DEFAULT_VIEW): MapView {
  return v === "depot" || v === "person" || v === "type" ? v : fallback;
}
export function parseBasis(v: string | null | undefined): ShadeBasis {
  return v === "day" || v === "ytd" ? v : DEFAULT_BASIS;
}

/**
 * The geometry of the map: unzoomed, every group by `layoutMap`; zoomed, the one group filling
 * the box (its name row on top, its cells below). Null size or no groups gives no rectangles.
 */
export function mapGeometry(
  groups: readonly MapGroup[],
  width: number,
  height: number,
  zoom: string | null,
): MapGroupRect[] {
  if (width <= 0 || height <= 0) return [];
  const zoomed = zoom ? groups.find((g) => g.id === zoom) : undefined;
  if (zoomed) {
    const label = { x: 0, y: 0, width, height: Math.min(DEFAULT_LABEL_HEIGHT, height) };
    const body = { x: 0, y: label.height, width, height: height - label.height };
    return [
      {
        id: zoomed.id,
        total: zoomed.total,
        rect: { x: 0, y: 0, width, height },
        label,
        body,
        items: layoutCells(
          zoomed.positions.map((p) => ({ id: p.id, value: p.weight })),
          body,
        ),
        ownRow: false,
        approximate: false,
      },
    ];
  }
  return layoutMap(
    groups.map((g) => ({
      id: g.id,
      items: g.positions.map((p) => ({ id: p.id, value: p.weight })),
    })),
    width,
    height,
    { minGroupWidth: MIN_GROUP_WIDTH },
  ).groups;
}

/** The gap between two cells of this size: hairline for very thin cells. */
export function cellGap(r: MapRect): number {
  return Math.min(r.width, r.height) < THIN_CELL ? 1 : CELL_GAP;
}

/** The percent a cell shows on a basis, or null when it has no measured figure. */
export function basisPct(p: MapPosition, basis: ShadeBasis): Decimal | null {
  if (p.cash || p.shade.valuedAtCost || p.shade.fxMissing) return null;
  return shadePct(p.shade, basis);
}

/** A signed percent with one decimal ("+18.2%", "−3.2%", "0.0%"), locale aware. */
export function formatPct(pct: Decimal, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  })
    .format(pct.div(100).toNumber())
    .replace("-", "−");
}

/** Pixel sizes (font and whole-pixel line height) of the figures in a large cell. */
export interface CellFigureSizes {
  ticker: { font: number; line: number };
  value: { font: number; line: number };
  gain: { font: number; line: number };
}

const clampPx = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)));
const sized = (font: number) => ({ font, line: Math.round(font * 1.2) });

/**
 * Figures scale with the cell (DESIGN.md Typography: from body small, 13px, up to hero size,
 * 36px), never below 13px. Whole pixels, so text never sits on a half pixel.
 */
export function cellFigureSizes(width: number, height: number): CellFigureSizes {
  return {
    ticker: sized(clampPx(Math.min(width * 0.1, height * 0.11), 13, 28)),
    value: sized(clampPx(Math.min(width * 0.15, height * 0.15), 13, 36)),
    gain: sized(clampPx(Math.min(width * 0.09, height * 0.09), 13, 21)),
  };
}

/** Whether a click on a cell zooms into its group instead of selecting the cell. */
export function clickZooms({
  zoomed,
  keyboard,
  coarse,
  cell,
  group,
}: {
  zoomed: boolean;
  keyboard: boolean;
  coarse: boolean;
  cell: MapRect;
  group: MapRect;
}): boolean {
  if (zoomed || keyboard) return false;
  if (coarse && Math.min(cell.width, cell.height) < TOUCH_MIN) return true;
  return Math.min(group.width, group.height) < SLIVER_GROUP;
}

type ArrowKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Home" | "End";

/**
 * The cell an arrow key moves to from `fromId` among one group's `cells` (in layout order):
 * the nearest cell whose centre lies in that direction, nearness weighing the cross-axis offset
 * double so the move stays in its row or column. Home and End go to the first and last cell.
 * Null when there is none in that direction.
 */
export function nextCell(
  cells: readonly ({ id: string } & MapRect)[],
  fromId: string,
  key: ArrowKey,
): string | null {
  if (cells.length === 0) return null;
  if (key === "Home") return cells[0]!.id;
  if (key === "End") return cells[cells.length - 1]!.id;
  const from = cells.find((c) => c.id === fromId);
  if (!from) return null;
  const cx = (r: MapRect) => r.x + r.width / 2;
  const cy = (r: MapRect) => r.y + r.height / 2;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const c of cells) {
    if (c.id === fromId) continue;
    const dx = cx(c) - cx(from);
    const dy = cy(c) - cy(from);
    const [main, cross] =
      key === "ArrowRight"
        ? [dx, dy]
        : key === "ArrowLeft"
          ? [-dx, dy]
          : key === "ArrowDown"
            ? [dy, dx]
            : [-dy, dx];
    if (main <= 0.5) continue;
    const score = main + 2 * Math.abs(cross);
    if (score < bestScore) {
      bestScore = score;
      best = c.id;
    }
  }
  return best;
}

/**
 * Where the phone card goes, relative to the map's container (`box`, viewport coordinates):
 * centred on the cell, below it when that fits on screen, else above it, else pinned to the
 * bottom of the visible area; always inside the box horizontally and between `top` and
 * `bottom` (the visible area above the bottom bar) vertically.
 */
export function placeCard({
  cell,
  box,
  card,
  top,
  bottom,
  gap = 6,
}: {
  cell: { left: number; top: number; width: number; height: number };
  box: { left: number; top: number; width: number };
  card: { width: number; height: number };
  top: number;
  bottom: number;
  gap?: number;
}): { left: number; top: number } {
  const left = Math.max(
    0,
    Math.min(box.width - card.width, cell.left - box.left + cell.width / 2 - card.width / 2),
  );
  let y = cell.top + cell.height + gap;
  if (y + card.height > bottom) y = cell.top - gap - card.height;
  if (y < top) y = Math.max(top, bottom - card.height);
  return { left, top: y - box.top };
}

/**
 * A cell's drawn box in map coordinates: its layout rectangle shrunk by half a gap on every side
 * that has a neighbour, a cell gap inside its group and a group gap at its group's edge; flush
 * with the map's own edges. The layout tiles without gaps, so the renderer makes them here.
 */
export function cellBox(cell: MapRect, group: MapRect, width: number, height: number): MapRect {
  const e = 0.5;
  const cg = cellGap(cell) / 2;
  const gg = GROUP_GAP / 2;
  const side = (atGroupEdge: boolean, atMapEdge: boolean) =>
    atMapEdge ? 0 : atGroupEdge ? gg : cg;
  const right = cell.x + cell.width;
  const bottom = cell.y + cell.height;
  const l = cell.x + side(Math.abs(cell.x - group.x) < e, cell.x < e);
  const t = cell.y + side(Math.abs(cell.y - group.y) < e, cell.y < e);
  const r = right - side(Math.abs(right - (group.x + group.width)) < e, right > width - e);
  const b = bottom - side(Math.abs(bottom - (group.y + group.height)) < e, bottom > height - e);
  return { x: l, y: t, width: Math.max(1, r - l), height: Math.max(1, b - t) };
}

/**
 * A group's name row as drawn: inset by half a group gap from its side neighbours. It keeps its
 * full height (the 44px hit target, DESIGN.md); a row below another group pads its content by
 * half a group gap instead (`padTop`).
 */
export function labelBox(label: MapRect, width: number): MapRect & { padTop: boolean } {
  const e = 0.5;
  const gg = GROUP_GAP / 2;
  const l = label.x + (label.x < e ? 0 : gg);
  const right = label.x + label.width;
  const r = right - (right > width - e ? 0 : gg);
  return { x: l, y: label.y, width: Math.max(1, r - l), height: label.height, padTop: label.y > e };
}
