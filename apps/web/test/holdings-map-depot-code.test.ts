import { describe, expect, it } from "vitest";
import {
  depotCode,
  depotCodeLegend,
  type DepotCodePortfolio,
} from "../src/lib/holdings-map/depot-code";

const p = (id: string, holder: string | null, country: string | null): DepotCodePortfolio => ({
  id,
  accountHolderId: holder,
  country,
});

/** Two people (h1, h2), Germany and Indonesia, several depots each. */
const PORTFOLIOS = [
  p("p1", "h2", "DE"),
  p("p2", "h1", "DE"),
  p("p3", "h1", "ID"),
  p("p4", "h1", "DE"),
  p("p5", "h2", "ID"),
  p("p6", "h1", "DE"),
  p("p7", "h1", "DE"),
];

describe("depotCode", () => {
  it("colours the owner by the holder's position among holders sorted by id", () => {
    expect(depotCode(PORTFOLIOS[1]!, PORTFOLIOS).owner).toBe("code-yellow"); // h1
    expect(depotCode(PORTFOLIOS[0]!, PORTFOLIOS).owner).toBe("code-blue"); // h2
  });

  it("colours the country in the order first seen (by portfolio id): ink, then red", () => {
    expect(depotCode(PORTFOLIOS[0]!, PORTFOLIOS).country).toBe("ink"); // p1 is DE
    expect(depotCode(PORTFOLIOS[2]!, PORTFOLIOS).country).toBe("code-red"); // ID
  });

  it("tells one owner's depots in one country apart, cycling green, orange, grey", () => {
    const h1de = ["p2", "p4", "p6", "p7"].map(
      (id) =>
        depotCode(
          PORTFOLIOS.find((x) => x.id === id)!,
          PORTFOLIOS,
        ).depot,
    );
    expect(h1de).toEqual(["code-green", "code-orange", "code-grey", "code-green"]);
    expect(depotCode(PORTFOLIOS[2]!, PORTFOLIOS).depot).toBe("code-green"); // h1 in ID
    expect(depotCode(PORTFOLIOS[0]!, PORTFOLIOS).depot).toBe("code-green"); // h2 in DE
  });

  it("is the same for any order of the portfolios", () => {
    const reversed = [...PORTFOLIOS].reverse();
    const rotated = [...PORTFOLIOS.slice(3), ...PORTFOLIOS.slice(0, 3)];
    for (const x of PORTFOLIOS) {
      const code = depotCode(x, PORTFOLIOS);
      expect(depotCode(x, reversed)).toEqual(code);
      expect(depotCode(x, rotated)).toEqual(code);
    }
  });

  it("sorts ids by code unit, not by locale", () => {
    // "B" < "a" by code unit; localeCompare would put "a" first.
    const list = [p("x", "a", "DE"), p("y", "B", "DE")];
    expect(depotCode(list[1]!, list).owner).toBe("code-yellow");
    expect(depotCode(list[0]!, list).owner).toBe("code-blue");
  });

  it("puts a null holder after every known holder", () => {
    const list = [p("a", null, "DE"), p("b", "h9", "DE"), p("c", "h1", "DE")];
    expect(depotCode(list[2]!, list).owner).toBe("code-yellow"); // h1
    expect(depotCode(list[1]!, list).owner).toBe("code-blue"); // h9
    expect(depotCode(list[0]!, list).owner).toBe("code-orange"); // null
  });

  it("puts a null country after every known country", () => {
    const list = [p("a", "h1", null), p("b", "h1", "ID"), p("c", "h1", "DE")];
    expect(depotCode(list[1]!, list).country).toBe("ink"); // ID, first seen
    expect(depotCode(list[2]!, list).country).toBe("code-red"); // DE
    expect(depotCode(list[0]!, list)).toEqual({
      owner: "code-yellow",
      country: "code-blue", // null
      depot: "code-green",
    });
  });

  it("cycles owners after six and countries after four", () => {
    const owners = Array.from({ length: 7 }, (_, i) => p(`p${i}`, `h${i}`, "DE"));
    expect(owners.map((x) => depotCode(x, owners).owner)).toEqual([
      "code-yellow",
      "code-blue",
      "code-orange",
      "code-grey",
      "code-green",
      "code-red",
      "code-yellow",
    ]);
    const countries = ["DE", "ID", "US", "SG", "NL"].map((c, i) => p(`p${i}`, "h1", c));
    expect(countries.map((x) => depotCode(x, countries).country)).toEqual([
      "ink",
      "code-red",
      "code-blue",
      "code-orange",
      "ink",
    ]);
  });

  it("counts a portfolio missing from the list as one of them", () => {
    const extra = p("p9", "h3", "SG");
    expect(depotCode(extra, PORTFOLIOS)).toEqual({
      owner: "code-orange",
      country: "code-blue",
      depot: "code-green",
    });
  });

  it("uses the given portfolio over a stale list entry with the same id", () => {
    // The list still has p1 under h2 in DE; the portfolio now belongs to a new holder in SG.
    // p1 sorts first, so SG is the first country seen (ink); h3 is the third holder (orange).
    const moved = p("p1", "h3", "SG");
    expect(depotCode(moved, PORTFOLIOS)).toEqual({
      owner: "code-orange",
      country: "ink",
      depot: "code-green",
    });
  });
});

describe("depotCodeLegend", () => {
  it("lists owners and countries in block order, matching depotCode", () => {
    const legend = depotCodeLegend(PORTFOLIOS);
    expect(legend.owners).toEqual([
      { key: "h1", token: "code-yellow" },
      { key: "h2", token: "code-blue" },
    ]);
    expect(legend.countries).toEqual([
      { key: "DE", token: "ink" },
      { key: "ID", token: "code-red" },
    ]);
    for (const x of PORTFOLIOS) {
      const code = depotCode(x, PORTFOLIOS);
      expect(legend.owners.find((o) => o.key === x.accountHolderId)!.token).toBe(code.owner);
      expect(legend.countries.find((c) => c.key === x.country)!.token).toBe(code.country);
    }
  });

  it("is empty for no portfolios", () => {
    expect(depotCodeLegend([])).toEqual({ owners: [], countries: [] });
  });
});
