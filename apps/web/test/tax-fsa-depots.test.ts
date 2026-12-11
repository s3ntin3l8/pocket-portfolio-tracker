import { describe, it, expect } from "vitest";
import { fsaDepots, type FsaPortfolio } from "../src/lib/tax-fsa-depots";
import { depotCode } from "../src/lib/holdings-map/depot-code";

const p = (
  id: string,
  holder: string | null,
  allowance: string | null,
  country: string | null = "DE",
): FsaPortfolio => ({
  id,
  name: `Depot ${id}`,
  accountHolderId: holder,
  country,
  taxAllowanceAnnual: allowance,
});

describe("fsaDepots", () => {
  const all = [p("a", "h1", "300"), p("b", "h1", "600"), p("c", "h2", "1000"), p("d", "h1", null)];

  it("lists the holder's depots with an allocation, largest first", () => {
    const rows = fsaDepots({ accountHolderId: "h1", entryId: "h1" }, all);
    expect(rows.map((r) => [r.id, r.allocated])).toEqual([
      ["b", "600"],
      ["a", "300"],
    ]);
  });

  it("codes each depot over every portfolio, as on every other page", () => {
    const [first] = fsaDepots({ accountHolderId: "h1", entryId: "h1" }, all);
    expect(first!.code).toEqual(depotCode(all[1]!, all));
  });

  it("without a holder, lists only the portfolio the entry stands for", () => {
    const loose = [...all, p("e", null, "200")];
    expect(fsaDepots({ accountHolderId: null, entryId: "e" }, loose).map((r) => r.id)).toEqual([
      "e",
    ]);
  });

  it("leaves out a zero allocation", () => {
    expect(fsaDepots({ accountHolderId: "h3", entryId: "h3" }, [p("z", "h3", "0")])).toEqual([]);
  });
});

describe("fsaDepots with the API's per-depot usage", () => {
  const all = [p("a", "h1", "300"), p("b", "h1", "600")];

  it("takes used and taxable excess from the API row of the same depot", () => {
    const rows = fsaDepots({ accountHolderId: "h1", entryId: "h1" }, all, [
      { portfolioId: "a", allocated: "300.00", used: "300.00", taxableExcess: "40.00" },
      { portfolioId: "b", allocated: "600.00", used: "12.50", taxableExcess: "0.00" },
    ]);
    expect(rows.map((r) => [r.id, r.used, r.taxableExcess])).toEqual([
      ["b", "12.50", "0.00"],
      ["a", "300.00", "40.00"],
    ]);
  });

  it("leaves usage null (shown as —) when the API sent no row or no figure", () => {
    const none = fsaDepots({ accountHolderId: "h1", entryId: "h1" }, all);
    expect(none.every((r) => r.used === null && r.taxableExcess === null)).toBe(true);
    const noRate = fsaDepots({ accountHolderId: "h1", entryId: "h1" }, all, [
      { portfolioId: "a", allocated: "300.00", used: null, taxableExcess: null },
    ]);
    expect(noRate.find((r) => r.id === "a")!.used).toBeNull();
  });
});

describe("fsaDepots: a depot without an allocation", () => {
  const all = [p("a", "h1", "1000"), p("b", "h1", null), p("c", "h1", "0")];

  it("is listed (last, allocated 0) only when the API reports income beyond it", () => {
    const rows = fsaDepots({ accountHolderId: "h1", entryId: "h1" }, all, [
      { portfolioId: "a", allocated: "1000.00", used: "13.33", taxableExcess: "0.00" },
      { portfolioId: "b", allocated: "0.00", used: "0.00", taxableExcess: "147.24" },
      { portfolioId: "c", allocated: "0.00", used: "0.00", taxableExcess: "0.00" },
    ]);
    expect(rows.map((r) => [r.id, r.allocated, r.taxableExcess])).toEqual([
      ["a", "1000", "0.00"],
      ["b", "0", "147.24"],
    ]);
  });
});
