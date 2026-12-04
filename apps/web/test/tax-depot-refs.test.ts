import { describe, it, expect } from "vitest";
import { taxDepotRefs } from "../src/lib/tax-depot-refs";
import { depotCode } from "../src/lib/holdings-map/depot-code";

describe("taxDepotRefs", () => {
  it("maps each portfolio id to its name and its code over all portfolios", () => {
    const all = [
      { id: "a", name: "Savings", accountHolderId: "h1", country: "DE" },
      { id: "b", name: "Broker", accountHolderId: "h1", country: "ID" },
    ];
    const refs = taxDepotRefs(all);
    expect(Object.keys(refs).sort()).toEqual(["a", "b"]);
    expect(refs.b).toEqual({ name: "Broker", code: depotCode(all[1]!, all) });
  });
});
