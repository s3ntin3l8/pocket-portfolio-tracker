import { describe, expect, it } from "vitest";
import {
  LANDING_GAP_PX,
  SPY_LINE_GAP_PX,
  activeSectionId,
  isAtScrollEnd,
  isScrollKey,
  jumpHoldReducer,
  markedPill,
  sideColumnFits,
} from "../src/lib/scroll-spy";

const sections = [
  { id: "investing", top: 200 },
  { id: "preferences", top: 900 },
  { id: "assistant", top: 1600 },
  { id: "maintenance", top: 2300 },
];

describe("activeSectionId", () => {
  it("marks the first section before any top has passed the line", () => {
    expect(activeSectionId(sections, 150, false)).toBe("investing");
  });

  it("marks the last section whose top has passed the line", () => {
    expect(activeSectionId(sections, 900, false)).toBe("preferences");
    expect(activeSectionId(sections, 1599, false)).toBe("preferences");
    expect(activeSectionId(sections, 1600, false)).toBe("assistant");
  });

  it("marks the last section at the page end, even when its top never reaches the line", () => {
    expect(activeSectionId(sections, 1700, true)).toBe("maintenance");
  });

  it("returns null without sections", () => {
    expect(activeSectionId([], 0, true)).toBeNull();
  });

  it("lands a jumped-to section above the spy line, so the jump target is the one marked", () => {
    // A jump puts the section's top LANDING_GAP_PX below the pinned row; the line is further down.
    const pinnedBottom = 120;
    const landed = [
      { id: "a", top: pinnedBottom + LANDING_GAP_PX - 700 },
      { id: "b", top: pinnedBottom + LANDING_GAP_PX },
      { id: "c", top: pinnedBottom + LANDING_GAP_PX + 500 },
    ];
    expect(activeSectionId(landed, pinnedBottom + SPY_LINE_GAP_PX, false)).toBe("b");
  });
});

describe("isAtScrollEnd", () => {
  it("is true within the slack of the end", () => {
    expect(isAtScrollEnd(1000, 800, 1800)).toBe(true);
    expect(isAtScrollEnd(997, 800, 1800)).toBe(true);
    expect(isAtScrollEnd(990, 800, 1800)).toBe(false);
  });

  it("is false for a page that does not scroll", () => {
    expect(isAtScrollEnd(0, 800, 800)).toBe(false);
  });
});

describe("sideColumnFits", () => {
  it("fits when the column is no taller than the viewport below the pinned row, minus 16px", () => {
    // 900 viewport, pinned row ends at 140: 900 - 140 - 16 = 744 available.
    expect(sideColumnFits(744, 900, 140)).toBe(true);
    expect(sideColumnFits(745, 900, 140)).toBe(false);
  });

  it("does not fit in a short viewport", () => {
    expect(sideColumnFits(792, 700, 140)).toBe(false);
    expect(sideColumnFits(792, 900, 80)).toBe(true);
  });
});

describe("jumpHoldReducer", () => {
  it("holds a clicked pill until a hand scroll", () => {
    let state = jumpHoldReducer({ held: null }, { type: "jump", id: "assistant" });
    expect(markedPill(state, "investing")).toBe("assistant");
    // The smooth scroll the click starts moves the spy, but the hold wins.
    expect(markedPill(state, "preferences")).toBe("assistant");
    state = jumpHoldReducer(state, { type: "hand-scroll" });
    expect(markedPill(state, "preferences")).toBe("preferences");
  });

  it("keeps the same state object when nothing changes", () => {
    const free = { held: null };
    expect(jumpHoldReducer(free, { type: "hand-scroll" })).toBe(free);
    const held = { held: "a" };
    expect(jumpHoldReducer(held, { type: "jump", id: "a" })).toBe(held);
  });

  it("a second click moves the hold", () => {
    const state = jumpHoldReducer({ held: "a" }, { type: "jump", id: "b" });
    expect(state.held).toBe("b");
  });
});

describe("isScrollKey", () => {
  it("knows the keys that scroll the page", () => {
    for (const key of ["ArrowDown", "PageUp", "End", " "]) expect(isScrollKey(key)).toBe(true);
    for (const key of ["a", "Tab", "Enter"]) expect(isScrollKey(key)).toBe(false);
  });
});
