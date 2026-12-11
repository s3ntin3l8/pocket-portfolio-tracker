import { describe, expect, it } from "vitest";
import {
  DEFAULT_LABEL_HEIGHT,
  DEFAULT_MIN_OWN_ROW_BODY,
  layoutCells,
  layoutMap,
  type MapLayout,
  type MapLayoutGroup,
  type MapRect,
} from "../src/lib/holdings-map/layout";

const EPS = 1e-6;
const L = DEFAULT_LABEL_HEIGHT;

/** Every rectangle the layout returns: label rows and cells. */
function rects(layout: MapLayout): (MapRect & { tag: string })[] {
  return layout.groups.flatMap((g) => [
    { ...g.label, tag: `${g.id}:label` },
    ...g.items.map((it) => ({ ...it, tag: `${g.id}:${it.id}` })),
  ]);
}

function overlap(a: MapRect, b: MapRect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The invariants every layout must hold, whatever the input. */
function checkInvariants(layout: MapLayout, width: number, height: number, minGroupWidth = 0) {
  const all = rects(layout);
  for (const r of all) {
    expect(r.x, r.tag).toBeGreaterThanOrEqual(-EPS);
    expect(r.y, r.tag).toBeGreaterThanOrEqual(-EPS);
    expect(r.x + r.width, r.tag).toBeLessThanOrEqual(width + EPS);
    expect(r.y + r.height, r.tag).toBeLessThanOrEqual(height + EPS);
  }
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      expect(overlap(all[i]!, all[j]!), `${all[i]!.tag} × ${all[j]!.tag}`).toBeLessThan(EPS);
    }
  }
  // Label rows plus cells tile the whole box.
  const area = all.reduce((s, r) => s + r.width * r.height, 0);
  expect(area).toBeCloseTo(width * height, 3);

  // No group narrower than the minimum outside an own row.
  for (const g of layout.groups) {
    if (!g.ownRow) expect(g.rect.width, g.id).toBeGreaterThanOrEqual(minGroupWidth - EPS);
  }

  // Within a group, every cell's area is exactly its value share of the body.
  for (const g of layout.groups) {
    const body = g.body.width * g.body.height;
    for (const it of g.items) {
      expect(it.width * it.height, it.id).toBeCloseTo((body * it.value) / g.total, 6);
    }
  }

  // Across groups whose body is at least 3 label heights tall (and not approximate), every cell
  // is within 10% of its value share of those groups' cell area.
  const tall = layout.groups.filter((g) => !g.approximate && g.body.height >= 3 * L);
  const cells = tall.flatMap((g) => g.items);
  const cellArea = cells.reduce((s, c) => s + c.width * c.height, 0);
  const total = cells.reduce((s, c) => s + c.value, 0);
  for (const c of cells) {
    const expected = (cellArea * c.value) / total;
    expect(Math.abs(c.width * c.height - expected) / expected, c.id).toBeLessThanOrEqual(0.1);
  }
}

/** Seven groups of mixed size (14, 11, 9, 8, 6, 4 and 2 positions), deterministic values. */
function seven(): MapLayoutGroup[] {
  const sizes = [14, 11, 9, 8, 6, 4, 2];
  let seed = 7;
  const next = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  return sizes.map((n, g) => ({
    id: `g${g}`,
    items: Array.from({ length: n }, (_, i) => ({
      id: `g${g}-p${i}`,
      value: Math.round(50 + next() * 9000 * (1 / (1 + i))),
    })),
  }));
}

/** Groups with the given totals, two positions each (60/40). */
function groupsOf(totals: number[]): MapLayoutGroup[] {
  return totals.map((v, i) => ({
    id: `d${i}`,
    items: [
      { id: `d${i}a`, value: v * 0.6 },
      { id: `d${i}b`, value: v * 0.4 },
    ],
  }));
}

/** Distinct top edges of the treemap (not own-row) groups: more than one means rows of groups. */
const treemapRows = (layout: MapLayout) =>
  new Set(layout.groups.filter((g) => !g.ownRow).map((g) => Math.round(g.rect.y * 1000))).size;

describe("layoutMap", () => {
  it("one group with one item fills the box (label row plus cell)", () => {
    const layout = layoutMap([{ id: "a", items: [{ id: "x", value: 10 }] }], 400, 300, {
      minGroupWidth: 80,
    });
    expect(layout.groups).toHaveLength(1);
    const g = layout.groups[0]!;
    expect(g.label).toEqual({ x: 0, y: 0, width: 400, height: L });
    expect(g.items).toEqual([{ id: "x", value: 10, x: 0, y: L, width: 400, height: 256 }]);
    expect(g.rect).toEqual({ x: 0, y: 0, width: 400, height: 300 });
    expect(g.ownRow).toBe(false);
    expect(g.approximate).toBe(false);
  });

  it("with no label row, one item is the whole box", () => {
    const layout = layoutMap([{ id: "a", items: [{ id: "x", value: 1 }] }], 320, 200, {
      minGroupWidth: 0,
      labelHeight: 0,
    });
    expect(layout.groups[0]!.items[0]).toMatchObject({ x: 0, y: 0, width: 320, height: 200 });
  });

  it.each([
    [700, 520],
    [340, 560],
  ])("arranges seven groups of mixed size as a treemap in %s × %s", (w, h) => {
    const layout = layoutMap(seven(), w, h, { minGroupWidth: 96 });
    expect(layout.groups.flatMap((g) => g.items)).toHaveLength(54);
    expect(treemapRows(layout)).toBeGreaterThanOrEqual(2);
    checkInvariants(layout, w, h, 96);
  });

  it("holds the invariants on wide and narrow boxes", () => {
    for (const [w, h] of [
      [1200, 640],
      [900, 600],
      [360, 640],
      [80, 900],
    ] as const) {
      checkInvariants(layoutMap(seven(), w, h, { minGroupWidth: 96 }), w, h, 96);
    }
  });

  it("puts two 3% groups side by side in one bottom row when both fit at the minimum width", () => {
    const layout = layoutMap(groupsOf([50, 44, 3, 3]), 700, 520, { minGroupWidth: 180 });
    const [a, b] = ["d2", "d3"].map((id) => layout.groups.find((g) => g.id === id)!);
    expect(a!.ownRow && b!.ownRow).toBe(true);
    expect(a!.rect.y).toBeCloseTo(b!.rect.y, 6);
    expect(a!.rect.y + a!.rect.height).toBeCloseTo(520, 6);
    expect(a!.rect.width).toBeCloseTo(350, 6);
    expect(b!.rect.x).toBeCloseTo(350, 6);
    expect(layout.groups.filter((g) => g.ownRow)).toHaveLength(2);
    checkInvariants(layout, 700, 520, 180);
  });

  it("gives two 3% groups one row each when sharing would make them too narrow", () => {
    const layout = layoutMap(groupsOf([50, 44, 3, 3]), 340, 560, { minGroupWidth: 180 });
    const [a, b] = ["d2", "d3"].map((id) => layout.groups.find((g) => g.id === id)!);
    expect(a!.ownRow && b!.ownRow).toBe(true);
    expect(a!.rect.width).toBe(340);
    expect(b!.rect.width).toBe(340);
    expect(b!.rect.y).toBeCloseTo(a!.rect.y + a!.rect.height, 6);
    expect(b!.rect.y + b!.rect.height).toBeCloseTo(560, 6);
    checkInvariants(layout, 340, 560, 180);
  });

  it("moves a group too short for its label row and a strip of cells into an own row", () => {
    // At 700 wide and a minimum of 120, both 3% groups are wide enough in the treemap, but only
    // as strips shorter than the label row plus the minimum body.
    const layout = layoutMap(groupsOf([50, 44, 3, 3]), 700, 520, { minGroupWidth: 120 });
    for (const g of layout.groups) {
      if (!g.ownRow) expect(g.rect.height).toBeGreaterThanOrEqual(L + DEFAULT_MIN_OWN_ROW_BODY);
    }
    expect(layout.groups.filter((g) => g.ownRow).map((g) => g.id)).toEqual(["d2", "d3"]);
  });

  it("marks own rows approximate exactly when the minimum body height applies", () => {
    const totals = [60, 25, 15];
    // A minimum of 300 at 700 wide sends the two smaller groups to own rows.
    const free = layoutMap(groupsOf(totals), 700, 520, { minGroupWidth: 300 });
    const freeRows = free.groups.filter((g) => g.ownRow);
    expect(freeRows.map((g) => g.id)).toEqual(["d1", "d2"]);
    for (const g of freeRows) {
      expect(g.approximate).toBe(false);
      expect(g.body.height).toBeGreaterThan(DEFAULT_MIN_OWN_ROW_BODY);
    }
    checkInvariants(free, 700, 520, 300);

    const held = layoutMap(groupsOf(totals), 700, 520, { minGroupWidth: 300, minOwnRowBody: 120 });
    const heldRows = held.groups.filter((g) => g.ownRow);
    for (const g of heldRows) {
      expect(g.approximate).toBe(true);
      expect(g.body.height).toBeCloseTo(120, 6);
    }
    checkInvariants(held, 700, 520, 300);

    // In general: a group is approximate exactly when it is an own row held at the minimum body.
    for (const [layout, minBody] of [
      [free, DEFAULT_MIN_OWN_ROW_BODY],
      [held, 120],
      [layoutMap(seven(), 700, 520, { minGroupWidth: 96 }), DEFAULT_MIN_OWN_ROW_BODY],
      [
        layoutMap(groupsOf([50, 44, 3, 3]), 340, 560, { minGroupWidth: 180 }),
        DEFAULT_MIN_OWN_ROW_BODY,
      ],
    ] as const) {
      for (const g of layout.groups) {
        const atMin = g.ownRow && Math.abs(g.body.height - minBody) < EPS;
        expect(g.approximate, g.id).toBe(atMin);
      }
    }
  });

  it("keeps two wide groups side by side, sized by value", () => {
    const layout = layoutMap(groupsOf([60, 40]), 1000, 400, { minGroupWidth: 120 });
    expect(layout.groups.map((g) => [g.id, g.ownRow])).toEqual([
      ["d0", false],
      ["d1", false],
    ]);
    expect(layout.groups[0]!.rect.width).toBeCloseTo(600, 6);
    expect(layout.groups[1]!.rect.width).toBeCloseTo(400, 6);
  });

  it("puts every group in its own row on a box too narrow for any of them", () => {
    const layout = layoutMap(seven(), 80, 900, { minGroupWidth: 96 });
    expect(layout.groups.every((g) => g.ownRow)).toBe(true);
    checkInvariants(layout, 80, 900, 96);
  });

  it("shares the height among own rows when they alone would overflow", () => {
    const layout = layoutMap(seven(), 50, 100, { minGroupWidth: 96 });
    for (const g of layout.groups) {
      expect(g.ownRow).toBe(true);
      expect(g.rect.height).toBeCloseTo(100 / 7, 6);
      for (const it of g.items) expect(it.height).toBe(0);
    }
  });

  it("skips zero and negative values and groups left empty by them", () => {
    const layout = layoutMap(
      [
        {
          id: "a",
          items: [
            { id: "x", value: 10 },
            { id: "zero", value: 0 },
            { id: "neg", value: -5 },
            { id: "nan", value: Number.NaN },
          ],
        },
        { id: "empty", items: [{ id: "y", value: 0 }] },
      ],
      300,
      200,
      { minGroupWidth: 0 },
    );
    expect(layout.groups.map((g) => g.id)).toEqual(["a"]);
    expect(layout.groups[0]!.items.map((i) => i.id)).toEqual(["x"]);
  });

  it("returns nothing for no positive values or an empty box", () => {
    expect(layoutMap([], 100, 100, { minGroupWidth: 0 }).groups).toEqual([]);
    const g = [{ id: "a", items: [{ id: "x", value: 1 }] }];
    expect(layoutMap(g, 0, 100, { minGroupWidth: 0 }).groups).toEqual([]);
    expect(layoutMap(g, 100, 0, { minGroupWidth: 0 }).groups).toEqual([]);
  });

  it("is deterministic: equal input gives equal output, whatever the input order", () => {
    const groups = seven();
    const a = layoutMap(groups, 900, 600, { minGroupWidth: 96 });
    const b = layoutMap(groups, 900, 600, { minGroupWidth: 96 });
    expect(a).toEqual(b);
    const shuffled = [...groups].reverse().map((g) => ({ ...g, items: [...g.items].reverse() }));
    expect(layoutMap(shuffled, 900, 600, { minGroupWidth: 96 })).toEqual(a);
  });

  it("orders equal values by id", () => {
    const layout = layoutMap(groupsOf([1, 1]).reverse(), 200, 100, {
      minGroupWidth: 0,
      labelHeight: 0,
    });
    expect(layout.groups.map((g) => g.id)).toEqual(["d0", "d1"]);
  });

  it("holds every invariant on 300 random layouts", () => {
    let seed = 11;
    const r = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };
    for (let t = 0; t < 300; t++) {
      const groups = Array.from({ length: 1 + Math.floor(r() * 9) }, (_, g) => ({
        id: `g${g}`,
        items: Array.from({ length: 1 + Math.floor(r() * 15) }, (_, i) => ({
          id: `g${g}-${i}`,
          value: 10 + r() ** 3 * 10000,
        })),
      }));
      const w = 200 + Math.floor(r() * 1200);
      const h = 200 + Math.floor(r() * 700);
      const min = [60, 96, 160][t % 3]!;
      checkInvariants(layoutMap(groups, w, h, { minGroupWidth: min }), w, h, min);
    }
  });
});

describe("layoutCells", () => {
  it("splits along the longer side at the value midpoint, like the sketch's lay()", () => {
    const cells = layoutCells(
      [
        { id: "a", value: 50 },
        { id: "b", value: 30 },
        { id: "c", value: 20 },
      ],
      { x: 0, y: 0, width: 200, height: 100 },
    );
    // Sorted 50, 30, 20: split after "a" (exactly half). The b+c half is 100×100, square, and
    // a square splits side by side (w >= h), as in the sketch.
    expect(cells).toEqual([
      { id: "a", value: 50, x: 0, y: 0, width: 100, height: 100 },
      { id: "b", value: 30, x: 100, y: 0, width: 60, height: 100 },
      { id: "c", value: 20, x: 160, y: 0, width: 40, height: 100 },
    ]);
  });

  it("splits a tall box top to bottom", () => {
    const cells = layoutCells(
      [
        { id: "a", value: 3 },
        { id: "b", value: 1 },
      ],
      { x: 10, y: 20, width: 50, height: 200 },
    );
    expect(cells).toEqual([
      { id: "a", value: 3, x: 10, y: 20, width: 50, height: 150 },
      { id: "b", value: 1, x: 10, y: 170, width: 50, height: 50 },
    ]);
  });
});
