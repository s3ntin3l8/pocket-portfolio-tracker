/** `pickPortfolio`'s fail-open branch: a failed portfolio listing never blocks the draft. */
import type { ApiClient } from "@portfolio/api-client";
import { describe, expect, it } from "vitest";
import { pickPortfolio } from "../../src/routes/mcp-elicit.js";

const modernFormRequest = {
  envelope: {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": { elicitation: { form: {} } },
  },
};

describe("pickPortfolio", () => {
  it("carries on without asking when the portfolio list can't be loaded", async () => {
    const client = {
      listPortfolios: async () => {
        throw new Error("429 rate limited");
      },
    } as unknown as ApiClient;
    await expect(pickPortfolio(client, {}, modernFormRequest)).resolves.toEqual({
      kind: "proceed",
    });
  });

  it("asks when the same request can list two portfolios", async () => {
    const client = {
      listPortfolios: async () => [
        { id: "a", name: "A", brokerage: null },
        { id: "b", name: "B", brokerage: "Broker" },
      ],
    } as unknown as ApiClient;
    const pick = await pickPortfolio(client, {}, modernFormRequest);
    expect(pick.kind).toBe("ask");
  });
});
