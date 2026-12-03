import { describe, it, expect } from "vitest";
import { REGION_NAMES } from "@portfolio/core";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";

// The Holdings "Regions" box labels every `allocation.byRegion` key through the `Region`
// namespace: a region core can emit without a message would render its raw key.
describe("Region messages", () => {
  it("has a Region message for every region name core can emit, in every locale", () => {
    for (const bag of [messages.Region, idMessages.Region]) {
      expect(Object.keys(bag).sort()).toEqual([...REGION_NAMES].sort());
    }
  });
});
