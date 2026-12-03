/**
 * Geometry for the holdings map (DESIGN.md "Holdings map"): a nested treemap where groups
 * (depots, people or asset types) are sized by value and every position inside a group is its
 * own cell, sized by value. Pure: numbers in, rectangles out, no DOM.
 *
 * Shape of the result:
 * - Groups wide enough for their name sit side by side in one band at the top, each as wide as
 *   its share of the band's value. The band has one label row (`labelHeight`) across the top.
 * - A group that would be narrower than `minGroupWidth` gets a full-width row of its own at the
 *   bottom instead (its own label row, then its cells), so its name stays readable.
 * - Label rows are taken out first; the rest of the box is the item area, shared by value, so
 *   every cell's area is exactly its value share of the item area, whichever row it is in.
 * - Inside a group, cells are placed by a balanced binary split along the longer side (the
 *   sketch's `lay()`), values sorted large to small.
 *
 * The tiling has no gaps: a renderer insets each rectangle for its gutters.
 */

/** An axis-aligned rectangle in pixels, origin at the map's top left. */
export interface MapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One position to place. `value` is its weight (display-currency value as a number). */
export interface MapLayoutItem {
  id: string;
  value: number;
}

/** One group (depot, person or asset type) and its positions. */
export interface MapLayoutGroup {
  id: string;
  items: MapLayoutItem[];
}

/** Layout options. */
export interface MapLayoutOptions {
  /** A band group narrower than this (px) moves into a full-width row of its own. */
  minGroupWidth: number;
  /** Height (px) of a group label row. Default {@link DEFAULT_LABEL_HEIGHT}; 0 for no labels. */
  labelHeight?: number;
}

/** A placed cell. */
export interface MapItemRect extends MapRect {
  id: string;
  value: number;
}

/** A placed group: its whole rectangle, its label row, its cell area and its cells. */
export interface MapGroupRect {
  id: string;
  /** Sum of the group's positive item values. */
  total: number;
  /** The label row plus the cell area. */
  rect: MapRect;
  label: MapRect;
  body: MapRect;
  items: MapItemRect[];
  /** True when the group was too narrow for the band and got its own full-width row. */
  ownRow: boolean;
}

/** The whole map: band groups first (left to right), then own-row groups (top to bottom). */
export interface MapLayout {
  groups: MapGroupRect[];
}

/** The name row's height: one 44px hit target (DESIGN.md: every control is at least 44px). */
export const DEFAULT_LABEL_HEIGHT = 44;

/** Larger value first; equal values by id, so the same input always gives the same order. */
function byValueThenId<T extends { id: string }>(value: (t: T) => number) {
  return (a: T, b: T) => value(b) - value(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

const sum = (items: readonly MapLayoutItem[]) => items.reduce((s, it) => s + it.value, 0);

/**
 * The sketch's balanced binary split: cut the (value-sorted) list where the running sum comes
 * closest to half the total (first such index on a tie), split the rectangle along its longer
 * side in that ratio, and recurse into both halves.
 */
function split(
  items: readonly MapLayoutItem[],
  x: number,
  y: number,
  w: number,
  h: number,
  out: MapItemRect[],
): void {
  if (items.length === 0) return;
  if (items.length === 1) {
    out.push({ id: items[0]!.id, value: items[0]!.value, x, y, width: w, height: h });
    return;
  }
  const total = sum(items);
  let acc = 0;
  let k = 1;
  let best = Infinity;
  for (let i = 0; i < items.length - 1; i++) {
    acc += items[i]!.value;
    const d = Math.abs(acc - total / 2);
    if (d < best) {
      best = d;
      k = i + 1;
    }
  }
  const a = items.slice(0, k);
  const b = items.slice(k);
  const f = sum(a) / total;
  if (w >= h) {
    split(a, x, y, w * f, h, out);
    split(b, x + w * f, y, w * (1 - f), h, out);
  } else {
    split(a, x, y, w, h * f, out);
    split(b, x, y + h * f, w, h * (1 - f), out);
  }
}

/**
 * Places `items` in a rectangle by the balanced binary split, largest first. Non-positive
 * values are skipped. Exported for a zoomed group, which fills the map without the band.
 */
export function layoutCells(items: readonly MapLayoutItem[], rect: MapRect): MapItemRect[] {
  const sorted = items
    .filter((it) => Number.isFinite(it.value) && it.value > 0)
    .sort(byValueThenId((it) => it.value));
  const out: MapItemRect[] = [];
  split(sorted, rect.x, rect.y, rect.width, rect.height, out);
  return out;
}

interface Prepared {
  id: string;
  items: MapLayoutItem[];
  total: number;
}

/**
 * Lays out the holdings map in a `width` × `height` box. Deterministic; zero and negative
 * values (and groups left empty by them) are skipped. See the module comment for the shape.
 */
export function layoutMap(
  groups: readonly MapLayoutGroup[],
  width: number,
  height: number,
  options: MapLayoutOptions,
): MapLayout {
  const W = Math.max(0, width);
  const H = Math.max(0, height);
  const prepared: Prepared[] = groups
    .map((g) => {
      const items = g.items.filter((it) => Number.isFinite(it.value) && it.value > 0);
      return { id: g.id, items, total: sum(items) };
    })
    .filter((g) => g.items.length > 0)
    .sort(byValueThenId((g) => g.total));
  if (prepared.length === 0 || W === 0 || H === 0) return { groups: [] };

  const grandTotal = sum(prepared.map((g) => ({ id: g.id, value: g.total })));
  const wantedLabel = Math.max(0, options.labelHeight ?? DEFAULT_LABEL_HEIGHT);

  // Move the narrowest too-narrow group out of the band one at a time: removing one widens the
  // others, so moving every failing group at once would move some that then fit.
  let band = prepared;
  const rows: Prepared[] = [];
  for (;;) {
    const bandTotal = sum(band.map((g) => ({ id: g.id, value: g.total })));
    const failing = band.filter((g) => (W * g.total) / bandTotal < options.minGroupWidth);
    if (failing.length === 0) break;
    const narrowest = failing[failing.length - 1]!; // `band` is sorted large to small
    band = band.filter((g) => g !== narrowest);
    rows.push(narrowest);
    if (band.length === 0) break;
  }
  rows.sort(byValueThenId((g) => g.total));

  // Label rows come out first; if they alone would overflow the box they share it evenly.
  const labelRows = (band.length > 0 ? 1 : 0) + rows.length;
  const label = Math.min(wantedLabel, H / labelRows);
  const itemHeightTotal = Math.max(0, H - label * labelRows);
  const heightOf = (value: number) => (itemHeightTotal * value) / grandTotal;

  const out: MapGroupRect[] = [];
  let y = 0;

  if (band.length > 0) {
    const bandTotal = sum(band.map((g) => ({ id: g.id, value: g.total })));
    const bodyHeight = heightOf(bandTotal);
    let x = 0;
    for (const g of band) {
      const w = (W * g.total) / bandTotal;
      const body: MapRect = { x, y: y + label, width: w, height: bodyHeight };
      out.push({
        id: g.id,
        total: g.total,
        rect: { x, y, width: w, height: label + bodyHeight },
        label: { x, y, width: w, height: label },
        body,
        items: layoutCells(g.items, body),
        ownRow: false,
      });
      x += w;
    }
    y += label + bodyHeight;
  }

  for (const g of rows) {
    const bodyHeight = heightOf(g.total);
    const body: MapRect = { x: 0, y: y + label, width: W, height: bodyHeight };
    out.push({
      id: g.id,
      total: g.total,
      rect: { x: 0, y, width: W, height: label + bodyHeight },
      label: { x: 0, y, width: W, height: label },
      body,
      items: layoutCells(g.items, body),
      ownRow: true,
    });
    y += label + bodyHeight;
  }

  return { groups: out };
}
