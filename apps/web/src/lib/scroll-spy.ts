/**
 * Pure rules behind the settings page frame's pinned jump pills and sticky side column. The DOM
 * hooks (`components/settings-frame/*`) only measure and call these, so the rules are tested
 * without a layout engine.
 */

/** How far below the pinned pill row a section lands after a jump (its top, in px). */
export const LANDING_GAP_PX = 16;
/** The scroll-spy line sits this far below the pinned row: a section whose top has passed it is
 *  the one being read. Larger than the landing gap, so a section reached by a jump is marked. */
export const SPY_LINE_GAP_PX = 24;
/** The side column may be sticky only when it fits this far above the viewport's bottom. */
export const STICKY_BOTTOM_GAP_PX = 16;
/** Within this many px of the end of the page, the last section is the one being read. */
export const PAGE_END_SLACK_PX = 4;

export interface SectionTop {
  id: string;
  /** The section's top edge, in the same coordinates as `line`. */
  top: number;
}

/**
 * The section being read: at the page end the last one; otherwise the last section whose top has
 * passed `line`; before any has, the first one.
 */
export function activeSectionId(
  sections: SectionTop[],
  line: number,
  atEnd: boolean,
): string | null {
  if (sections.length === 0) return null;
  if (atEnd) return sections[sections.length - 1].id;
  let active = sections[0].id;
  for (const s of sections) {
    if (s.top <= line) active = s.id;
    else break;
  }
  return active;
}

/** True when the scroller is scrolled to (within `PAGE_END_SLACK_PX` of) its end. */
export function isAtScrollEnd(scrollTop: number, clientHeight: number, scrollHeight: number) {
  // A page that does not scroll at all is not "at the end": the line rule decides there.
  if (scrollHeight <= clientHeight) return false;
  return scrollTop + clientHeight >= scrollHeight - PAGE_END_SLACK_PX;
}

/**
 * Whether the side column fits in the viewport below the pinned row, with `STICKY_BOTTOM_GAP_PX`
 * to spare. Only then may it be sticky; otherwise it scrolls with the page (it never becomes a
 * scroll container of its own).
 */
export function sideColumnFits(sideHeight: number, viewportHeight: number, pinnedBottom: number) {
  return sideHeight <= viewportHeight - pinnedBottom - STICKY_BOTTOM_GAP_PX;
}

/**
 * The click hold: a clicked pill is marked at once and stays marked until the user scrolls by
 * hand (the smooth scroll the click starts must not hand it back to the spy half way). After a
 * hand scroll the spy decides again.
 */
export interface JumpHoldState {
  held: string | null;
}

export type JumpHoldEvent = { type: "jump"; id: string } | { type: "hand-scroll" };

export function jumpHoldReducer(state: JumpHoldState, event: JumpHoldEvent): JumpHoldState {
  switch (event.type) {
    case "jump":
      return state.held === event.id ? state : { held: event.id };
    case "hand-scroll":
      return state.held === null ? state : { held: null };
  }
}

/** The pill to mark: a held one wins over the spy. */
export function markedPill(hold: JumpHoldState, spied: string | null) {
  return hold.held ?? spied;
}

/** Keys that scroll the page by hand (they end a click hold). */
const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
  "Spacebar",
]);

export function isScrollKey(key: string) {
  return SCROLL_KEYS.has(key);
}
