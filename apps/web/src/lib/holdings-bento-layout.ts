/**
 * Where each Holdings box sits on the bento grid (DESIGN.md "Layout"):
 *
 * - Phone (below 760px): one column in the documented order: total, alert, map, needs
 *   attention, positions, people, then the share lists, then the history chart (not in the
 *   design's list; it goes last). The ranked panel is left out: the positions list carries the
 *   same depots with their totals.
 * - Tablet (`tab:`, 760px): two columns; the map and the history chart span both, the ranked
 *   panel runs down the left beside people and the share lists.
 * - Desktop (page column 72rem and wider: a 1200px window without the docked assistant): 14
 *   columns. Left rail (total, needs attention, people), the map in the middle, the ranked panel
 *   on the right; then the history chart, the share lists in one row, and the positions list.
 *   The rail takes four columns below a 90.75rem column (a 1500px window) and three from there,
 *   so the hero figure fits in a long currency (IDR).
 *
 * The desktop steps follow the page column's own width (a container query on
 * {@link BENTO_CONTAINER}), not the window's: the docked assistant narrows the column while the
 * window stays wide, and the 14-column grid must not be squeezed into what is left.
 *
 * A box that would hold a single row is left out by the page; the placement closes the gap.
 * Every class is a literal string so Tailwind sees it.
 */

export interface BentoPresence {
  ranked: boolean;
  people: boolean;
  /** How many share lists (currencies, asset types, regions) are shown, in that order. */
  shareLists: number;
}

export interface BentoPlacement {
  total: string;
  alert: string;
  attention: string;
  people: string;
  map: string;
  ranked: string;
  history: string;
  /** One entry per shown share list, in order. */
  shareLists: string[];
  positions: string;
}

/**
 * The wrapper the desktop steps measure. Named, so a box that is a container itself (the
 * holdings map) can still ask for the page column's width (`@min-[72rem]/bento:`); unnamed
 * queries keep resolving to it as the nearest container.
 */
export const BENTO_CONTAINER = "@container/bento";

export const BENTO_GRID =
  "grid grid-cols-1 gap-3 tab:grid-cols-2 @min-[72rem]:grid-cols-14 @min-[72rem]:grid-rows-[auto_auto_minmax(0,1fr)]";

const RAIL = "@min-[72rem]:col-start-1 @min-[72rem]:col-span-4 @min-[90.75rem]:col-span-3";

/** Tablet rows for the boxes stacked to the right of the ranked panel (row 4 on). */
const TAB_ROW = ["tab:row-start-4", "tab:row-start-5", "tab:row-start-6", "tab:row-start-7"];
const TAB_RANKED_SPAN = [
  "tab:row-span-1",
  "tab:row-span-1",
  "tab:row-span-2",
  "tab:row-span-3",
  "tab:row-span-4",
];

/** Desktop column spans of the share-list row, by how many lists there are. */
const DESK_SHARE_SPANS: Record<number, string[]> = {
  1: ["@min-[72rem]:col-span-14"],
  2: ["@min-[72rem]:col-span-7", "@min-[72rem]:col-span-7"],
  3: ["@min-[72rem]:col-span-5", "@min-[72rem]:col-span-5", "@min-[72rem]:col-span-4"],
};

const PHONE_SHARE_ORDER = ["order-7", "order-8", "order-9"];

export function bentoPlacement({ ranked, people, shareLists }: BentoPresence): BentoPlacement {
  const n = Math.max(0, Math.min(3, shareLists));
  // Tablet: with the ranked panel, people and the share lists stack in column 2 beside it.
  const rightStack = (people ? 1 : 0) + n;
  const right = (i: number) => (ranked ? `tab:col-start-2 ${TAB_ROW[i] ?? ""}` : "");

  const shareSpans = DESK_SHARE_SPANS[n] ?? [];
  const shareOffset = people ? 1 : 0;

  return {
    total: `order-1 tab:order-none tab:col-start-1 tab:row-start-1 ${RAIL} @min-[72rem]:row-start-1`,
    alert: "order-2 tab:hidden",
    attention: `order-4 tab:order-none tab:col-start-2 tab:row-start-1 ${RAIL} @min-[72rem]:row-start-2 ${
      people ? "" : "@min-[72rem]:row-span-2"
    }`,
    people: `order-6 tab:order-none ${right(0)} ${RAIL} @min-[72rem]:row-start-3`,
    map: `order-3 tab:order-none tab:col-span-2 tab:row-start-2 @min-[72rem]:row-start-1 @min-[72rem]:row-span-3 @min-[72rem]:col-start-5 @min-[90.75rem]:col-start-4 ${
      ranked
        ? "@min-[72rem]:col-span-6 @min-[90.75rem]:col-span-7"
        : "@min-[72rem]:col-span-10 @min-[90.75rem]:col-span-11"
    }`,
    ranked: `max-tab:hidden tab:col-start-1 tab:row-start-4 ${
      TAB_RANKED_SPAN[rightStack] ?? "tab:row-span-1"
    } @min-[72rem]:col-start-11 @min-[72rem]:col-span-4 @min-[72rem]:row-start-1 @min-[72rem]:row-span-3`,
    history:
      "order-10 tab:order-none tab:col-span-2 tab:row-start-3 @min-[72rem]:col-span-14 @min-[72rem]:row-start-4",
    shareLists: shareSpans.map(
      (span, i) =>
        `${PHONE_SHARE_ORDER[i]} tab:order-none ${right(shareOffset + i)} ${span} @min-[72rem]:col-start-auto @min-[72rem]:row-start-5`,
    ),
    positions:
      "order-5 tab:order-none tab:col-span-2 @min-[72rem]:col-span-14 @min-[72rem]:row-start-6",
  };
}
