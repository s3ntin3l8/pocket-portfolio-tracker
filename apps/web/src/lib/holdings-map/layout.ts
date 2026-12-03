/**
 * Geometry for the holdings map (DESIGN.md "Holdings map"): a nested treemap where groups
 * (depots, people or asset types) are sized by value and every position inside a group is its
 * own cell, sized by value. Pure: numbers in, rectangles out, no DOM.
 *
 * Shape of the result:
 * - The groups themselves form a treemap: the sketch's balanced binary split (`lay()`) over the
 *   groups, largest first, along the longer side, so groups fall into rows and columns. Each
 *   group's rectangle takes its label row (`labelHeight`) at the top and lays out its cells in
 *   the rest (the body) by the same split.
 * - A group whose rectangle would be narrower than `minGroupWidth` (narrowest first), or else
 *   shorter than its label row plus `minOwnRowBody` (shortest first; it would show no cells),
 *   is taken out, one at a time, and the rest are laid out again in a box shortened by the own
 *   rows. Own rows are full width at the bottom, largest first; own-row groups that each get at
 *   least `minGroupWidth` when the row is split by value share one row.
 * - An own row's body is at least `minOwnRowBody` tall. When that makes it taller than its value
 *   share, its groups are marked `approximate`: their cells are drawn larger than their share.
 *
 * Proportionality. Inside a group every cell's area is exactly its value share of the group's
 * body. Across groups each label row costs area, so it is approximate: among the groups whose
 * body is at least 3 × the label height and that are not `approximate`, every cell is within 10%
 * of its value share of those groups' total cell area. Two corrections keep it there: the tall
 * groups' treemap weights are nudged toward an equal body area per unit of value, and own rows
 * are drawn at the treemap's measured body density. Checked on ~50,000 random layouts (worst
 * 8.6%) in addition to the unit tests.
 *
 * Deterministic; zero, negative and non-finite values are skipped. The tiling has no gaps: a
 * renderer insets each rectangle for its gutters.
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
  /** A group narrower than this (px) in the treemap moves into a full-width own row. */
  minGroupWidth: number;
  /** Height (px) of a group label row. Default {@link DEFAULT_LABEL_HEIGHT}; 0 for no labels. */
  labelHeight?: number;
  /** Minimum body (cell area) height (px) of an own row. Default {@link DEFAULT_MIN_OWN_ROW_BODY}. */
  minOwnRowBody?: number;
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
  /** The label row plus the body. */
  rect: MapRect;
  label: MapRect;
  body: MapRect;
  items: MapItemRect[];
  /** True when the group was too narrow for the treemap and sits in a full-width own row. */
  ownRow: boolean;
  /** True when the own row's minimum body height drew it larger than its value share. */
  approximate: boolean;
}

/** The whole map: treemap groups first (in split order), then own-row groups (top to bottom). */
export interface MapLayout {
  groups: MapGroupRect[];
}

/** The name row's height: one 44px hit target (DESIGN.md: every control is at least 44px). */
export const DEFAULT_LABEL_HEIGHT = 44;
/** An own row's minimum body height, so its cells stay visible and tappable as a strip. */
export const DEFAULT_MIN_OWN_ROW_BODY = 28;
/** Most rounds of label-cost correction of the group weights (see `treemap`). */
const BALANCE_ROUNDS = 16;
/** Most rounds to settle the own rows' density against the treemap's (see `layoutMap`). */
const SETTLE_ROUNDS = 8;
/** A body at least this many label heights tall is covered by the cross-group guarantee. */
const TALL_BODY = 3;

const cmpId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Larger value first; equal values by id, so the same input always gives the same order. */
function byValueThenId<T extends { id: string }>(value: (t: T) => number) {
  return (a: T, b: T) => value(b) - value(a) || cmpId(a.id, b.id);
}

/**
 * The sketch's balanced binary split: cut the (sorted) list where the running weight comes
 * closest to half the total (first such index on a tie), split the rectangle along its longer
 * side in that ratio, and recurse into both halves.
 */
function split<T>(
  list: readonly T[],
  weight: (t: T) => number,
  r: MapRect,
  out: { of: T; rect: MapRect }[],
): void {
  if (list.length === 0) return;
  if (list.length === 1) {
    out.push({ of: list[0]!, rect: r });
    return;
  }
  const total = list.reduce((s, t) => s + weight(t), 0);
  let acc = 0;
  let k = 1;
  let best = Infinity;
  for (let i = 0; i < list.length - 1; i++) {
    acc += weight(list[i]!);
    const d = Math.abs(acc - total / 2);
    if (d < best) {
      best = d;
      k = i + 1;
    }
  }
  const a = list.slice(0, k);
  const b = list.slice(k);
  const f = a.reduce((s, t) => s + weight(t), 0) / total;
  if (r.width >= r.height) {
    split(a, weight, { x: r.x, y: r.y, width: r.width * f, height: r.height }, out);
    split(
      b,
      weight,
      { x: r.x + r.width * f, y: r.y, width: r.width * (1 - f), height: r.height },
      out,
    );
  } else {
    split(a, weight, { x: r.x, y: r.y, width: r.width, height: r.height * f }, out);
    split(
      b,
      weight,
      { x: r.x, y: r.y + r.height * f, width: r.width, height: r.height * (1 - f) },
      out,
    );
  }
}

const positive = (it: MapLayoutItem) => Number.isFinite(it.value) && it.value > 0;

/**
 * Places `items` in a rectangle by the balanced binary split, largest first. Non-positive
 * values are skipped. Exported for a zoomed group, which fills the map on its own.
 */
export function layoutCells(items: readonly MapLayoutItem[], rect: MapRect): MapItemRect[] {
  const sorted = items.filter(positive).sort(byValueThenId((it) => it.value));
  const out: { of: MapLayoutItem; rect: MapRect }[] = [];
  split(sorted, (it) => it.value, rect, out);
  return out.map(({ of, rect: r }) => ({ id: of.id, value: of.value, ...r }));
}

interface Prepared {
  id: string;
  items: MapLayoutItem[];
  total: number;
}

interface Placed {
  of: Prepared;
  rect: MapRect;
}

interface OwnRow {
  members: Prepared[];
  height: number;
  approximate: boolean;
}

const totalOf = (list: readonly Prepared[]) => list.reduce((s, g) => s + g.total, 0);

/** A group's rectangle split into its label row (at most the rectangle's height) and body. */
function place(g: Prepared, rect: MapRect, label: number, ownRow: boolean, approximate: boolean) {
  const lh = Math.min(label, rect.height);
  const body: MapRect = { x: rect.x, y: rect.y + lh, width: rect.width, height: rect.height - lh };
  return {
    id: g.id,
    total: g.total,
    rect,
    label: { x: rect.x, y: rect.y, width: rect.width, height: lh },
    body,
    items: layoutCells(g.items, body),
    ownRow,
    approximate,
  } satisfies MapGroupRect;
}

/**
 * The treemap of `groups` in `box`. The weights start at the group totals. Groups whose body is
 * at least {@link TALL_BODY} label heights tall (the ones the cross-group guarantee covers) then
 * get their weight nudged a few rounds toward the mean body area per unit of value among them,
 * so their bodies, not their whole rectangles, end up close to proportional; the round with the
 * smallest spread is kept. Shorter groups keep
 * their plain value weight, so a small group is never inflated for its label's sake.
 */
function treemap(groups: readonly Prepared[], box: MapRect, label: number) {
  const weight = new Map(groups.map((g) => [g.id, g.total]));
  const run = () => {
    const out: { of: Prepared; rect: MapRect }[] = [];
    split(groups, (g) => weight.get(g.id)!, box, out);
    return out;
  };
  const body = (r: MapRect) => r.width * (r.height - label);
  /** The tall groups, their mean body area per unit of value, and the worst deviation from it. */
  const measure = (placed: { of: Prepared; rect: MapRect }[]) => {
    const tall = placed.filter((p) => p.rect.height - label >= TALL_BODY * label);
    const mean =
      tall.reduce((s, p) => s + body(p.rect), 0) / tall.reduce((s, p) => s + p.of.total, 0);
    const spread = Math.max(0, ...tall.map((p) => Math.abs(body(p.rect) / p.of.total / mean - 1)));
    return { tall, mean, spread };
  };
  let placed = run();
  if (label === 0) return placed;
  let best = { placed, spread: measure(placed).spread };
  for (let round = 0; round < BALANCE_ROUNDS; round++) {
    const { tall, mean } = measure(placed);
    if (tall.length < 2) break;
    for (const p of tall) {
      const density = body(p.rect) / p.of.total;
      weight.set(p.of.id, weight.get(p.of.id)! * Math.sqrt(mean / density));
    }
    placed = run();
    const { spread } = measure(placed);
    if (spread < best.spread) best = { placed, spread };
  }
  return best.placed;
}

/**
 * Packs own-row groups (sorted large to small) into rows: a group joins the current row when
 * every member still gets at least `minWidth` of the full width, split by value.
 */
function packRows(groups: readonly Prepared[], width: number, minWidth: number): Prepared[][] {
  const rows: Prepared[][] = [];
  for (const g of groups) {
    const row = rows[rows.length - 1];
    if (row) {
      const next = [...row, g];
      const t = totalOf(next);
      if (next.every((m) => (width * m.total) / t >= minWidth)) {
        rows[rows.length - 1] = next;
        continue;
      }
    }
    rows.push([g]);
  }
  return rows;
}

/**
 * Lays out the holdings map in a `width` × `height` box. See the module comment for the shape
 * and the proportionality guarantee.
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
      const items = g.items.filter(positive);
      return { id: g.id, items, total: items.reduce((s, it) => s + it.value, 0) };
    })
    .filter((g) => g.items.length > 0)
    .sort(byValueThenId((g) => g.total));
  if (prepared.length === 0 || W === 0 || H === 0) return { groups: [] };

  const label = Math.max(0, options.labelHeight ?? DEFAULT_LABEL_HEIGHT);
  const minBody = Math.max(0, options.minOwnRowBody ?? DEFAULT_MIN_OWN_ROW_BODY);
  const grandTotal = totalOf(prepared);

  const rowsHeightOf = (rows: readonly OwnRow[]) => rows.reduce((s, r) => s + r.height, 0);

  /**
   * Own rows for `own` at a body density `density` (body area per unit of value): each row's
   * body is `density × value ÷ width`, raised to `minBody` (and marked `approximate`) when short.
   */
  const ownRows = (own: readonly Prepared[], density: number): OwnRow[] =>
    packRows([...own].sort(byValueThenId((g) => g.total)), W, options.minGroupWidth).map(
      (members) => {
        const total = totalOf(members);
        const body = (density * total) / W;
        return { members, height: label + Math.max(body, minBody), approximate: body < minBody };
      },
    );

  /**
   * With no treemap, the density at which the own rows fill the box exactly: the smallest `k`
   * rows (by value) are held at the minimum, for the smallest `k` at which every other row's
   * body still reaches it. If even the largest row falls short, every row is at the minimum
   * and together they overflow the box (they are then scaled to fit).
   */
  const ownOnlyDensity = (own: readonly Prepared[]) => {
    const totals = packRows([...own].sort(byValueThenId((g) => g.total)), W, options.minGroupWidth)
      .map(totalOf)
      .sort((a, b) => a - b);
    const n = totals.length;
    for (let k = 0; k < n; k++) {
      const rest = totals.slice(k).reduce((s, v) => s + v, 0);
      const density = (W * (H - label * n - minBody * k)) / rest;
      if ((density * totals[k]!) / W >= minBody) return density;
    }
    return 0;
  };

  /**
   * The treemap of `main` above the own rows of `own`, with the rows' cells drawn at the same
   * density as the treemap's (measured on its tall groups, the ones the guarantee covers). The
   * rows change the treemap's box and so its density, so this settles in a few rounds.
   */
  const arrange = (main: readonly Prepared[], own: readonly Prepared[]) => {
    // First guess: one label row for the treemap and one per own row, the rest shared by value.
    const rowCount = packRows(
      [...own].sort(byValueThenId((g) => g.total)),
      W,
      options.minGroupWidth,
    ).length;
    const labelRows = (main.length > 0 ? 1 : 0) + rowCount;
    let density = (W * Math.max(0, H - label * labelRows)) / grandTotal;
    let rows: OwnRow[] = [];
    let placed: Placed[] = [];
    for (let round = 0; round < SETTLE_ROUNDS; round++) {
      rows = ownRows(own, density);
      if (main.length === 0) {
        density = ownOnlyDensity(own);
        rows = ownRows(own, density);
        break;
      }
      const mainHeight = H - rowsHeightOf(rows);
      placed =
        mainHeight > 0 ? treemap(main, { x: 0, y: 0, width: W, height: mainHeight }, label) : [];
      if (placed.length === 0) break;
      const tall = placed.filter((q) => q.rect.height - label >= TALL_BODY * label);
      const basis = tall.length > 0 ? tall : placed;
      const area = basis.reduce((s, q) => s + q.rect.width * Math.max(0, q.rect.height - label), 0);
      const measured = area / basis.reduce((s, q) => s + q.of.total, 0);
      if (!(measured > 0) || Math.abs(measured - density) <= density * 1e-3) break;
      // Halfway: the rows and the treemap pull the density in opposite directions.
      density = (density + measured) / 2;
    }
    return { placed, rows };
  };

  // Take out one failing group at a time and lay the rest out again: removing one changes every
  // other rectangle, so removing all failing groups at once would remove some that then fit.
  let main = prepared;
  const own: Prepared[] = [];
  let { placed, rows } = arrange(main, own);
  for (;;) {
    // Too narrow for its name, or too short for its label row plus a strip of cells.
    const narrow = placed.filter((p) => p.rect.width < options.minGroupWidth);
    const short = placed.filter((p) => p.rect.height < label + minBody);
    if (narrow.length === 0 && short.length === 0) break;
    const by = (size: (r: MapRect) => number) => (a: Placed, b: Placed) =>
      size(b.rect) < size(a.rect) ||
      (size(b.rect) === size(a.rect) && byValueThenId<Prepared>((g) => g.total)(a.of, b.of) < 0)
        ? b
        : a;
    const narrowest = (
      narrow.length > 0 ? narrow.reduce(by((r) => r.width)) : short.reduce(by((r) => r.height))
    ).of;
    main = main.filter((g) => g !== narrowest);
    own.push(narrowest);
    ({ placed, rows } = arrange(main, own));
  }
  // No room left for the treemap: its groups join the own rows too.
  if (placed.length === 0 && main.length > 0) {
    own.push(...main);
    main = [];
    ({ placed, rows } = arrange(main, own));
  }

  const out: MapGroupRect[] = placed.map((p) => place(p.of, p.rect, label, false, false));

  // Own rows stack under the treemap; if they alone overflow the box they share it by height.
  const rowsHeight = rowsHeightOf(rows);
  const scale = rowsHeight > H ? H / rowsHeight : 1;
  let y = H - rowsHeight * scale;
  for (const row of rows) {
    const h = row.height * scale;
    const t = totalOf(row.members);
    let x = 0;
    for (const g of row.members) {
      const w = (W * g.total) / t;
      out.push(place(g, { x, y, width: w, height: h }, label, true, row.approximate));
      x += w;
    }
    y += h;
  }
  return { groups: out };
}
