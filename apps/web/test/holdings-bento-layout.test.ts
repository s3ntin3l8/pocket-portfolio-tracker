import { describe, expect, it } from "vitest";
import { BENTO_GRID, bentoPlacement } from "../src/lib/holdings-bento-layout";

const has = (classes: string, ...want: string[]) => {
  const set = new Set(classes.split(/\s+/));
  for (const w of want) expect(set, `${classes} should contain ${w}`).toContain(w);
};

describe("bentoPlacement", () => {
  it("is one column, two from tab and fourteen from desk", () => {
    has(BENTO_GRID, "grid-cols-1", "tab:grid-cols-2", "@min-[72rem]:grid-cols-14");
  });

  it("orders the boxes on phones as DESIGN.md lists them and drops the ranked panel there", () => {
    const p = bentoPlacement({ ranked: true, people: true, shareLists: 3 });
    const order = (c: string) => Number(/(?:^|\s)order-(\d+)/.exec(c)![1]);
    expect([
      order(p.total),
      order(p.alert),
      order(p.map),
      order(p.attention),
      order(p.positions),
      order(p.people),
      ...p.shareLists.map(order),
      order(p.history),
    ]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    has(p.ranked, "max-tab:hidden");
    has(p.alert, "tab:hidden");
  });

  it("places the desktop rail, the map and the ranked panel side by side", () => {
    const p = bentoPlacement({ ranked: true, people: true, shareLists: 2 });
    has(
      p.total,
      "@min-[72rem]:col-span-4",
      "@min-[90.75rem]:col-span-3",
      "@min-[72rem]:row-start-1",
    );
    has(p.attention, "@min-[72rem]:row-start-2");
    has(p.people, "@min-[72rem]:row-start-3");
    has(p.map, "@min-[72rem]:col-span-6", "@min-[72rem]:row-span-3", "@min-[90.75rem]:col-span-7");
    has(
      p.ranked,
      "@min-[72rem]:col-start-11",
      "@min-[72rem]:col-span-4",
      "@min-[72rem]:row-span-3",
    );
    expect(p.shareLists).toHaveLength(2);
    for (const c of p.shareLists) has(c, "@min-[72rem]:col-span-7", "@min-[72rem]:row-start-5");
    has(p.positions, "@min-[72rem]:col-span-14", "@min-[72rem]:row-start-6");
  });

  it("widens the map without a ranked panel and stretches attention without people", () => {
    const p = bentoPlacement({ ranked: false, people: false, shareLists: 1 });
    has(p.map, "@min-[72rem]:col-span-10", "@min-[90.75rem]:col-span-11");
    has(p.attention, "@min-[72rem]:row-span-2");
    has(p.shareLists[0]!, "@min-[72rem]:col-span-14");
    expect(p.shareLists[0]).not.toContain("tab:col-start-2");
  });

  it("stacks people and the share lists beside the ranked panel on tablets", () => {
    const p = bentoPlacement({ ranked: true, people: true, shareLists: 3 });
    has(p.ranked, "tab:row-start-4", "tab:row-span-4");
    has(p.people, "tab:col-start-2", "tab:row-start-4");
    expect(p.shareLists.map((c) => /tab:row-start-(\d)/.exec(c)![1])).toEqual(["5", "6", "7"]);
    expect(p.shareLists.map((c) => /@min-\[72rem\]:col-span-(\d+)/.exec(c)![1])).toEqual([
      "5",
      "5",
      "4",
    ]);
  });

  it("has no share-list slots for none", () => {
    expect(bentoPlacement({ ranked: false, people: true, shareLists: 0 }).shareLists).toEqual([]);
  });
});
