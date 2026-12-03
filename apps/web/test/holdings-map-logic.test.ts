import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import {
  basisPct,
  cellBox,
  cellFigureSizes,
  clickZooms,
  formatPct,
  GROUP_GAP,
  insetRect,
  labelBox,
  mapGeometry,
  nextCell,
  parseBasis,
  parseView,
  placeCard,
} from "../src/components/holdings-map/logic";
import type { MapGroup, MapPosition } from "../src/components/holdings-map/model";
import { gainScaleTop } from "../src/lib/holdings-map/shade";

const pos = (id: string, weight: number, shade: MapPosition["shade"] = {}): MapPosition => ({
  id,
  portfolioId: "p",
  instrumentId: id,
  ticker: id.toUpperCase(),
  name: id,
  assetClass: "equity",
  weight,
  value: String(weight),
  quantity: "1",
  unit: "shares",
  price: "1",
  priceCurrency: "EUR",
  cash: false,
  shade,
});

const group = (id: string, ps: MapPosition[]): MapGroup => ({
  id,
  key: id,
  kind: "depot",
  total: ps.reduce((s, p) => s + p.weight, 0),
  positions: ps,
});

describe("URL values", () => {
  it("parses the switches, defaulting unknown values", () => {
    expect(parseView("person")).toBe("person");
    expect(parseView("type")).toBe("type");
    expect(parseView("nope")).toBe("depot");
    expect(parseView(null)).toBe("depot");
    expect(parseBasis("day")).toBe("day");
    expect(parseBasis("ytd")).toBe("ytd");
    expect(parseBasis("1")).toBe("cost");
  });
});

describe("mapGeometry (zoom state)", () => {
  const groups = [group("a", [pos("a1", 60), pos("a2", 40)]), group("b", [pos("b1", 30)])];

  it("lays every group out unzoomed", () => {
    expect(mapGeometry(groups, 600, 400, null).map((g) => g.id)).toEqual(["a", "b"]);
  });

  it("lets the zoomed group fill the box, name row on top", () => {
    const [z] = mapGeometry(groups, 600, 400, "b");
    expect(z!.id).toBe("b");
    expect(z!.rect).toEqual({ x: 0, y: 0, width: 600, height: 400 });
    expect(z!.label.height).toBe(44);
    expect(z!.items[0]).toMatchObject({ id: "b1", x: 0, y: 44, width: 600, height: 356 });
  });

  it("falls back to the full map for an unknown zoom and draws nothing without a size", () => {
    expect(mapGeometry(groups, 600, 400, "gone")).toHaveLength(2);
    expect(mapGeometry(groups, 0, 400, null)).toEqual([]);
  });
});

describe("gaps", () => {
  it("insets only sides with a neighbour", () => {
    expect(insetRect({ x: 0, y: 0, width: 100, height: 50 }, 8, 200, 50)).toEqual({
      x: 0,
      y: 0,
      width: 96,
      height: 50,
    });
  });

  it("puts a group gap at a group edge and a cell gap inside it", () => {
    const g = { x: 100, y: 0, width: 100, height: 100 };
    const c = cellBox({ x: 100, y: 44, width: 50, height: 56 }, g, 200, 100);
    expect(c.x).toBe(100 + GROUP_GAP / 2);
    expect(c.y).toBe(44 + 1.5);
    expect(c.x + c.width).toBe(150 - 1.5);
    expect(c.y + c.height).toBe(100);
  });

  it("uses a hairline gap for very thin cells", () => {
    const g = { x: 0, y: 0, width: 200, height: 100 };
    const c = cellBox({ x: 50, y: 50, width: 10, height: 50 }, g, 200, 100);
    expect(c.width).toBe(9);
  });

  it("insets the name row from its neighbours", () => {
    expect(labelBox({ x: 100, y: 0, width: 100, height: 44 }, 200)).toEqual({
      x: 104,
      y: 0,
      width: 96,
      height: 44,
      padTop: false,
    });
    // Below another group: still 44px tall, its content padded down by half a group gap.
    expect(labelBox({ x: 0, y: 200, width: 100, height: 44 }, 200)).toEqual({
      x: 0,
      y: 200,
      width: 96,
      height: 44,
      padTop: true,
    });
  });
});

describe("figures", () => {
  it("measures by basis and never for cash, at cost or without FX", () => {
    const p = pos("x", 1, {
      unrealizedPnLDisplay: "10",
      costBasisDisplay: "100",
      dayChangePct: "-2",
    });
    expect(basisPct(p, "cost")!.toNumber()).toBe(10);
    expect(basisPct(p, "day")!.toNumber()).toBe(-2);
    expect(basisPct(p, "ytd")).toBeNull();
    expect(basisPct({ ...p, shade: { ...p.shade, valuedAtCost: true } }, "day")).toBeNull();
    expect(basisPct({ ...p, shade: { ...p.shade, fxMissing: true } }, "day")).toBeNull();
    expect(basisPct({ ...p, cash: true }, "day")).toBeNull();
  });

  it("formats a signed percent with one decimal and a real minus", () => {
    expect(formatPct(new Decimal("18.24"), "en")).toBe("+18.2%");
    expect(formatPct(new Decimal("-3.2"), "en")).toBe("−3.2%");
    expect(formatPct(new Decimal("0"), "en")).toBe("0.0%");
    expect(formatPct(new Decimal("9.8"), "id")).toMatch(/^\+9,8\s?%$/);
  });

  it("scales figures with the cell in whole pixels, never below 13px", () => {
    const small = cellFigureSizes(86, 66);
    expect(small.value.font).toBe(13);
    const big = cellFigureSizes(600, 400);
    expect(big.value.font).toBe(36);
    for (const s of [small, big, cellFigureSizes(173, 211)]) {
      for (const f of Object.values(s)) {
        expect(Number.isInteger(f.font)).toBe(true);
        expect(Number.isInteger(f.line)).toBe(true);
        expect(f.font).toBeGreaterThanOrEqual(13);
      }
    }
  });

  it("names the top of each basis' gain scale", () => {
    expect(gainScaleTop("cost")).toBe(25);
    expect(gainScaleTop("ytd")).toBe(25);
    expect(gainScaleTop("day")).toBe(3);
  });
});

describe("clickZooms", () => {
  const big = { x: 0, y: 0, width: 300, height: 300 };
  const tiny = { x: 0, y: 0, width: 30, height: 30 };
  it("zooms on touch for a cell under 44px, and anywhere in a sliver group", () => {
    const base = { zoomed: false, keyboard: false, coarse: false };
    expect(clickZooms({ ...base, cell: tiny, group: big })).toBe(false);
    expect(clickZooms({ ...base, coarse: true, cell: tiny, group: big })).toBe(true);
    expect(clickZooms({ ...base, cell: big, group: { ...big, width: 80 } })).toBe(true);
  });
  it("never zooms when already zoomed or from the keyboard", () => {
    expect(
      clickZooms({ zoomed: true, keyboard: false, coarse: true, cell: tiny, group: tiny }),
    ).toBe(false);
    expect(
      clickZooms({ zoomed: false, keyboard: true, coarse: true, cell: tiny, group: tiny }),
    ).toBe(false);
  });
});

describe("nextCell", () => {
  // a | b
  // c | d
  const cells = [
    { id: "a", x: 0, y: 0, width: 50, height: 50 },
    { id: "b", x: 50, y: 0, width: 50, height: 50 },
    { id: "c", x: 0, y: 50, width: 50, height: 50 },
    { id: "d", x: 50, y: 50, width: 50, height: 50 },
  ];
  it("moves in the arrow's direction, staying in the row or column", () => {
    expect(nextCell(cells, "a", "ArrowRight")).toBe("b");
    expect(nextCell(cells, "a", "ArrowDown")).toBe("c");
    expect(nextCell(cells, "d", "ArrowLeft")).toBe("c");
    expect(nextCell(cells, "d", "ArrowUp")).toBe("b");
  });
  it("stops at the edge and jumps with Home and End", () => {
    expect(nextCell(cells, "b", "ArrowRight")).toBeNull();
    expect(nextCell(cells, "d", "Home")).toBe("a");
    expect(nextCell(cells, "a", "End")).toBe("d");
    expect(nextCell([], "a", "Home")).toBeNull();
    expect(nextCell(cells, "zz", "ArrowLeft")).toBeNull();
  });
});

describe("placeCard", () => {
  const box = { left: 0, top: 100, width: 390 };
  const card = { width: 280, height: 150 };
  it("goes below the cell when it fits, centred and inside the box", () => {
    const p = placeCard({
      cell: { left: 300, top: 200, width: 80, height: 40 },
      box,
      card,
      top: 60,
      bottom: 780,
    });
    expect(p).toEqual({ left: 110, top: 146 });
  });
  it("goes above when below would run under the bottom bar, else to the visible bottom", () => {
    const above = placeCard({
      cell: { left: 0, top: 650, width: 80, height: 40 },
      box,
      card,
      top: 60,
      bottom: 760,
    });
    expect(above).toEqual({ left: 0, top: 650 - 6 - 150 - 100 });
    const pinned = placeCard({
      cell: { left: 0, top: 100, width: 80, height: 600 },
      box,
      card,
      top: 60,
      bottom: 760,
    });
    expect(pinned.top).toBe(760 - 150 - 100);
  });
});
