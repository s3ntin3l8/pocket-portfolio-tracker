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
