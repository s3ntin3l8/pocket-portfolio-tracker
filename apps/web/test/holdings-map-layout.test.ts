import { describe, expect, it } from "vitest";
import {
  DEFAULT_LABEL_HEIGHT,
  layoutCells,
  layoutMap,
  type MapLayout,
  type MapLayoutGroup,
  type MapRect,
} from "../src/lib/holdings-map/layout";

const EPS = 1e-6;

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
function checkInvariants(layout: MapLayout, width: number, height: number) {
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

  // Every cell's area is its value share of the item area, within 1%.
  const items = layout.groups.flatMap((g) => g.items);
  const itemArea = items.reduce((s, r) => s + r.width * r.height, 0);
  const total = items.reduce((s, r) => s + r.value, 0);
  for (const it of items) {
    const expected = (itemArea * it.value) / total;
    expect(Math.abs(it.width * it.height - expected) / expected, it.id).toBeLessThan(0.01);
  }
}

/** 54 positions in 7 groups with a deterministic spread of values. */
function many(): MapLayoutGroup[] {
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

describe("layoutMap", () => {
  it("one group with one item fills the box (label row plus cell)", () => {
    const layout = layoutMap([{ id: "a", items: [{ id: "x", value: 10 }] }], 400, 300, {
      minGroupWidth: 80,
    });
    expect(layout.groups).toHaveLength(1);
    const g = layout.groups[0]!;
    expect(g.label).toEqual({ x: 0, y: 0, width: 400, height: DEFAULT_LABEL_HEIGHT });
    expect(g.items).toEqual([
      { id: "x", value: 10, x: 0, y: DEFAULT_LABEL_HEIGHT, width: 400, height: 256 },
    ]);
    expect(g.rect).toEqual({ x: 0, y: 0, width: 400, height: 300 });
  });

  it("with no label row, one item is the whole box", () => {
    const layout = layoutMap([{ id: "a", items: [{ id: "x", value: 1 }] }], 320, 200, {
      minGroupWidth: 0,
      labelHeight: 0,
    });
    expect(layout.groups[0]!.items[0]).toMatchObject({ x: 0, y: 0, width: 320, height: 200 });
  });

  it("lays out 54 items in 7 groups without overlap, inside the box, by value", () => {
    const groups = many();
    expect(groups.flatMap((g) => g.items)).toHaveLength(54);
    for (const [w, h] of [
      [1200, 640],
      [700, 520],
      [360, 640],
    ] as const) {
      const layout = layoutMap(groups, w, h, { minGroupWidth: 96 });
      expect(layout.groups.flatMap((g) => g.items)).toHaveLength(54);
      checkInvariants(layout, w, h);
    }
  });

  it("moves a group at 3% of the total into a full-width row at the bottom", () => {
    const groups: MapLayoutGroup[] = [
      {
        id: "big",
        items: [
          { id: "a", value: 600 },
          { id: "b", value: 370 },
        ],
      },
      {
        id: "small",
        items: [
          { id: "c", value: 20 },
          { id: "d", value: 10 },
        ],
      },
    ];
    const layout = layoutMap(groups, 1000, 600, { minGroupWidth: 120 });
    const small = layout.groups.find((g) => g.id === "small")!;
    const big = layout.groups.find((g) => g.id === "big")!;
    expect(small.ownRow).toBe(true);
    expect(big.ownRow).toBe(false);
    expect(small.rect.width).toBe(1000);
    expect(small.rect.y + small.rect.height).toBeCloseTo(600, 6);
    expect(small.rect.y).toBeCloseTo(big.rect.y + big.rect.height, 6);
    expect(layout.groups.map((g) => g.id)).toEqual(["big", "small"]);
    checkInvariants(layout, 1000, 600);
  });

  it("keeps a group in the band when it is wide enough", () => {
    const layout = layoutMap(
      [
        { id: "a", items: [{ id: "x", value: 60 }] },
        { id: "b", items: [{ id: "y", value: 40 }] },
      ],
      1000,
      400,
      { minGroupWidth: 120 },
    );
    expect(layout.groups.map((g) => [g.id, g.ownRow, g.rect.width])).toEqual([
      ["a", false, 600],
      ["b", false, 400],
    ]);
  });

  it("moves only the narrowest group when moving it makes the rest fit", () => {
    // Band widths at 1000px: 900, 50, 50 (min 60). Moving one 5% group widens the other to
    // 1000 × 5/95 ≈ 52.6, still failing; moving both leaves the big one alone.
    const layout = layoutMap(
      [
        { id: "big", items: [{ id: "a", value: 90 }] },
        { id: "m1", items: [{ id: "b", value: 5 }] },
        { id: "m2", items: [{ id: "c", value: 5 }] },
      ],
      1000,
      600,
      { minGroupWidth: 60 },
    );
    expect(layout.groups.map((g) => [g.id, g.ownRow])).toEqual([
      ["big", false],
      ["m1", true],
      ["m2", true],
    ]);
    // Here one move suffices: widths 800, 150, 50 (min 60) → move "c", then 842 and 158 fit.
    const one = layoutMap(
      [
        { id: "a", items: [{ id: "x", value: 80 }] },
        { id: "b", items: [{ id: "y", value: 15 }] },
        { id: "c", items: [{ id: "z", value: 5 }] },
      ],
      1000,
      600,
      { minGroupWidth: 60 },
    );
    expect(one.groups.map((g) => [g.id, g.ownRow])).toEqual([
      ["a", false],
      ["b", false],
      ["c", true],
    ]);
    checkInvariants(one, 1000, 600);
  });

  it("puts every group in its own row on a box too narrow for any of them", () => {
    const layout = layoutMap(many(), 80, 900, { minGroupWidth: 96 });
    expect(layout.groups.every((g) => g.ownRow)).toBe(true);
    checkInvariants(layout, 80, 900);
  });

  it("shares the height among label rows when they alone would overflow", () => {
    const layout = layoutMap(many(), 50, 100, { minGroupWidth: 96 });
    for (const g of layout.groups) {
      expect(g.label.height).toBeCloseTo(100 / 7, 6);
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
    const groups = many();
    const a = layoutMap(groups, 900, 600, { minGroupWidth: 96 });
    const b = layoutMap(groups, 900, 600, { minGroupWidth: 96 });
    expect(a).toEqual(b);
    const shuffled = [...groups].reverse().map((g) => ({ ...g, items: [...g.items].reverse() }));
    expect(layoutMap(shuffled, 900, 600, { minGroupWidth: 96 })).toEqual(a);
  });

  it("orders equal values by id", () => {
    const layout = layoutMap(
      [
        { id: "b", items: [{ id: "y", value: 1 }] },
        { id: "a", items: [{ id: "x", value: 1 }] },
      ],
      200,
      100,
      { minGroupWidth: 0, labelHeight: 0 },
    );
    expect(layout.groups.map((g) => g.id)).toEqual(["a", "b"]);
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
