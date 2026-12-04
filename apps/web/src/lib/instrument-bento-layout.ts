/**
 * The instrument page's bento (the agreed sketch, DESIGN.md "Layout"), on the Holdings grid's
 * steps: one column on a phone in reading order, two from 760px (`tab:`), 14 from a 72rem page
 * column (a 1200px window without the docked assistant; a container query, so the dock narrows
 * it).
 *
 * - Row 1: the position box (4 of 14) beside the price box (10 of 14); side by side on a tablet.
 * - Row 2: open lots, income, the bond's manual price and corporate actions in one strip that
 *   closes its own gaps: each section may stream back empty (not held, no lots, not a bond), so
 *   the strip is an auto-fit grid rather than fixed spans.
 * - Then fundamentals and transactions across the full width.
 *
 * Every class is a literal string so Tailwind sees it.
 */
export const INSTRUMENT_CONTAINER = "@container";

export const INSTRUMENT_GRID =
  "grid grid-cols-1 items-start gap-3 tab:grid-cols-2 @min-[72rem]:grid-cols-14";

export const INSTRUMENT_PLACE = {
  position: "self-stretch @min-[72rem]:col-span-4",
  price: "self-stretch @min-[72rem]:col-span-10",
  strip:
    "grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] items-stretch gap-3 tab:col-span-2 @min-[72rem]:col-span-14",
  full: "tab:col-span-2 @min-[72rem]:col-span-14",
} as const;
