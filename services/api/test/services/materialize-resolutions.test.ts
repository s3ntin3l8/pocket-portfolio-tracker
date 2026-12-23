import { describe, it, expect } from "vitest";
import { decideDuplicates } from "../../src/services/materialize-drafts/resolutions.js";
import type { CommittedCandidate } from "../../src/services/materialize-drafts/duplicates.js";

const matched: CommittedCandidate = {
  id: "tx-1",
  key: "i-1",
  action: "buy",
  quantity: "1",
  price: "10",
  executedAt: new Date("2026-06-15T00:00:00.000Z"),
  source: "csv",
};

describe("decideDuplicates", () => {
  it("an 'import' resolution clears a plain match and leaves a pending one blocked", () => {
    const decisions = decideDuplicates({
      enrichmentMatches: [],
      plainDuplicates: [{ draftIndex: 0, matched }],
      pendingDuplicates: [{ draftIndex: 1, matched }],
      resolutions: [
        { draftIndex: 0, action: "import" },
        { draftIndex: 1, action: "import" },
      ],
    });
    expect(decisions.blockedPlain).toEqual([]);
    expect(decisions.blockedPending).toEqual([{ draftIndex: 1, matched }]);
  });
});
