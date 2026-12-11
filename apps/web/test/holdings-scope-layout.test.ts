import { describe, expect, it } from "vitest";
import {
  clampMapView,
  holdingsScopeKind,
  holdingsScopeLayout,
  multiRow,
} from "../src/lib/holdings-scope-layout";

describe("holdingsScopeKind", () => {
  it("reads a portfolio scope as one depot", () => {
    expect(holdingsScopeKind({ scope: "portfolio" })).toBe("depot");
  });
  it("reads a household of a single depot as that depot", () => {
    expect(holdingsScopeKind({ scope: "all", depots: 1 })).toBe("depot");
  });
  it("reads a holder scope as one person, the aggregate as the household", () => {
    expect(holdingsScopeKind({ scope: "holder", depots: 2 })).toBe("person");
    expect(holdingsScopeKind({ scope: "all", depots: 7 })).toBe("household");
  });
});

describe("holdingsScopeLayout", () => {
  it("household: depots on the right, people, every grouping, depot codes", () => {
    expect(holdingsScopeLayout({ scope: "all", depots: 7, positions: 30, people: 2 })).toEqual({
      kind: "household",
      rightPanel: "depots",
      people: true,
      mapViews: ["depot", "person", "type"],
      slimMap: false,
      depotCodes: true,
    });
  });

  it("household of one person: no People box and no person grouping", () => {
    const l = holdingsScopeLayout({ scope: "all", depots: 3, positions: 9, people: 1 });
    expect(l.people).toBe(false);
    expect(l.mapViews).toEqual(["depot", "type"]);
    // Nesting is one person's view; a household keeps the plain depot ranking.
    expect(l.rightPanel).toBe("depots");
  });

  it("one person with three depots or fewer: depots with their positions nested", () => {
    for (const depots of [2, 3]) {
      expect(
        holdingsScopeLayout({ scope: "holder", depots, positions: 6, people: 1 }),
      ).toMatchObject({
        kind: "person",
        rightPanel: "depots-nested",
        people: false,
        mapViews: ["depot", "type"],
        depotCodes: true,
      });
    }
  });

  it("one person with more than three depots: the plain depot ranking", () => {
    expect(
      holdingsScopeLayout({ scope: "holder", depots: 4, positions: 12, people: 1 }).rightPanel,
    ).toBe("depots");
  });

  it("one depot: positions by value, grouped by type only, no depot codes", () => {
    expect(holdingsScopeLayout({ scope: "portfolio", depots: 1, positions: 4 })).toEqual({
      kind: "depot",
      rightPanel: "positions",
      people: false,
      mapViews: ["type"],
      slimMap: false,
      depotCodes: false,
    });
  });

  it("one or two positions: no right panel and a slim map, in every scope", () => {
    for (const scope of ["all", "holder", "portfolio"] as const) {
      for (const positions of [1, 2]) {
        const l = holdingsScopeLayout({ scope, depots: 2, positions, people: 2 });
        expect(l.rightPanel).toBeNull();
        expect(l.slimMap).toBe(true);
      }
    }
    expect(holdingsScopeLayout({ scope: "portfolio", positions: 3 }).slimMap).toBe(false);
  });

  it("while loading (no counts) keeps the scope's full layout", () => {
    expect(holdingsScopeLayout({ scope: "all" })).toMatchObject({
      rightPanel: "depots",
      people: true,
      slimMap: false,
    });
    expect(holdingsScopeLayout({ scope: "holder" }).rightPanel).toBe("depots");
    expect(holdingsScopeLayout({ scope: "portfolio" }).rightPanel).toBe("positions");
  });
});

describe("clampMapView", () => {
  it("keeps an offered view and falls back to the scope's default otherwise", () => {
    expect(clampMapView("person", ["depot", "person", "type"])).toBe("person");
    expect(clampMapView("person", ["depot", "type"])).toBe("depot");
    expect(clampMapView("depot", ["type"])).toBe("type");
  });
});

describe("multiRow", () => {
  it("drops a box that would hold a single row", () => {
    const lists = [
      { title: "a", rows: [1] },
      { title: "b", rows: [1, 2] },
      { title: "c", rows: [] },
    ];
    expect(multiRow(lists).map((l) => l.title)).toEqual(["b"]);
  });
});
