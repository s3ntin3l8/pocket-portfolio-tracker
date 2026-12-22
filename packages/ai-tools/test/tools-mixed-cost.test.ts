import type { ApiClient } from "@portfolio/api-client";
import { describe, expect, it } from "vitest";
import { createTools } from "../src/index.js";

const row = (over: Record<string, unknown>) => ({
  instrumentId: "i1",
  quantity: "2",
  avgCost: "100",
  costBasis: "200",
  costCurrency: "EUR",
  price: null,
  currency: null,
  marketValueDisplay: "200",
  costBasisDisplay: "200",
  unrealizedPnLDisplay: "0",
  ...over,
});

const client = {
  getNetWorth: async () => ({
    displayCurrency: "EUR",
    holdings: [row({}), row({ instrumentId: "i2", costCurrencyMixed: true, costCurrency: null })],
  }),
} as unknown as ApiClient;

describe("get_holdings — costCurrencyMixed (#1302)", () => {
  const tools = createTools(client);
  const byName = (n: string) => tools.find((t) => t.name === n)!;

  it("reports no native cost figures for a mixed row", async () => {
    const t = byName("get_holdings");
    const out = (await t.handler(t.inputSchema.parse({}))) as {
      holdings: Record<string, unknown>[];
    };
    const mixed = out.holdings.find((h) => h.instrumentId === "i2")!;
    expect(mixed.costCurrencyMixed).toBe(true);
    expect(mixed.avgCost).toBeNull();
    expect(mixed.costBasis).toBeNull();
    expect(mixed.costCurrency).toBeNull();
    const plain = out.holdings.find((h) => h.instrumentId === "i1")!;
    expect(plain.costCurrencyMixed).toBe(false);
    expect(plain.avgCost).toBe("100");
  });

  it("documents the flag in the tool description and the basis note", () => {
    expect(byName("get_holdings").description).toMatch(/costCurrencyMixed/);
    expect(byName("get_net_worth").description).toMatch(/costCurrencyMixed/);
  });
});
