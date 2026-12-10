import { describe, expect, it } from "vitest";
import type { Instrument, InstrumentSearchResult } from "@portfolio/api-client";
import { groupSearchRows } from "../src/components/add-transaction-form/search-results";
import { heldInFor } from "../src/components/add-transaction-form/use-form-context";

const saved = (id: string, over: Partial<Instrument> = {}): Instrument => ({
  id,
  isin: null,
  wkn: null,
  symbol: "VWCE",
  market: "XETRA",
  assetClass: "etf",
  unit: "shares",
  currency: "EUR",
  name: "Vanguard FTSE All-World UCITS ETF (USD) Accumulating",
  ...over,
});

const found = (over: Partial<InstrumentSearchResult> = {}): InstrumentSearchResult => ({
  symbol: "VWCE",
  name: "Vanguard FTSE All-World UCITS ETF (USD) Accumulating",
  market: "XETRA",
  assetClass: "etf",
  currency: "EUR",
  isin: "IE00BK5BQT80",
  source: "eodhd",
  ...over,
});

const keys = (rows: ReturnType<typeof groupSearchRows>["market"]) =>
  rows.map((r) =>
    r.kind === "discovered"
      ? `${r.match.source}:${r.match.market}:${r.match.currency}`
      : `saved:${r.instrument.id}`,
  );

describe("groupSearchRows", () => {
  it("drops a listing two providers both found, keeping the first", () => {
    const { market } = groupSearchRows({
      results: [],
      discovered: [
        found({ source: "eodhd" }),
        found({ source: "yahoo" }),
        found({ source: "yahoo", market: "AMS" }),
        found({ source: "justetf", market: "AMS", currency: "USD" }),
      ],
      heldIn: new Map(),
      portfolioId: "p1",
    });
    expect(keys(market)).toEqual(["eodhd:XETRA:EUR", "yahoo:AMS:EUR", "justetf:AMS:USD"]);
  });

  it("treats a missing ISIN the same whether null, empty or absent, and ignores case", () => {
    const { market } = groupSearchRows({
      results: [],
      discovered: [
        found({ isin: undefined, source: "a" }),
        found({ isin: "", source: "b" }),
        found({ isin: undefined, symbol: "vwce", market: "xetra", source: "c" }),
        found({ isin: "IE00BK5BQT80", source: "d" }),
      ],
      heldIn: new Map(),
      portfolioId: "p1",
    });
    expect(market.map((r) => (r.kind === "discovered" ? r.match.source : ""))).toEqual(["a", "d"]);
  });

  it("keeps a saved instrument over the provider's copy of it", () => {
    const { market } = groupSearchRows({
      results: [saved("i1", { isin: "IE00BK5BQT80" })],
      discovered: [found(), found({ market: "MIL" })],
      heldIn: new Map(),
      portfolioId: "p1",
    });
    expect(keys(market)).toEqual(["saved:i1", "eodhd:MIL:EUR"]);
  });

  it("drops a provider's copy of a saved instrument when either has no ISIN", () => {
    const { market } = groupSearchRows({
      results: [saved("i1")],
      discovered: [found(), found({ isin: undefined, source: "yahoo" }), found({ market: "MIL" })],
      heldIn: new Map(),
      portfolioId: "p1",
    });
    expect(keys(market)).toEqual(["saved:i1", "eodhd:MIL:EUR"]);
  });

  it("keeps a listing whose ISIN differs from the saved instrument's", () => {
    const { market } = groupSearchRows({
      results: [saved("i1", { isin: "IE00BK5BQT80" })],
      discovered: [found({ isin: "IE0000000000" })],
      heldIn: new Map(),
      portfolioId: "p1",
    });
    expect(keys(market)).toEqual(["saved:i1", "eodhd:XETRA:EUR"]);
  });

  it("lists matches held in any depot, the current depot's first, its own name first", () => {
    const { held, market } = groupSearchRows({
      results: [
        saved("a", { symbol: "AAA" }),
        saved("b", { symbol: "BBB" }),
        saved("c", { symbol: "CCC" }),
      ],
      discovered: [],
      heldIn: new Map([
        ["a", [{ id: "p2", name: "Second" }]],
        [
          "b",
          [
            { id: "p2", name: "Second" },
            { id: "p1", name: "Current" },
          ],
        ],
      ]),
      portfolioId: "p1",
    });
    expect(held.map((r) => (r.kind === "held" ? [r.key, r.depots.map((d) => d.id)] : []))).toEqual([
      ["b", ["p1", "p2"]],
      ["a", ["p2"]],
    ]);
    expect(keys(market)).toEqual(["saved:c"]);
  });
});

describe("heldInFor", () => {
  it("is empty before anything loaded", () => {
    expect(heldInFor(null, null, "p1").size).toBe(0);
  });

  it("uses the current depot alone until the net worth answers", () => {
    const map = heldInFor(null, new Map([["i1", "5"]]), "p1");
    expect(map.get("i1")).toEqual([{ id: "p1", name: "" }]);
  });

  it("lets the current depot's summary decide for it and adds the other depots", () => {
    const all = new Map([
      [
        "i1",
        [
          { id: "p2", name: "Second" },
          { id: "p1", name: "Current" },
        ],
      ],
      ["i2", [{ id: "p1", name: "Current" }]],
    ]);
    // The current depot's own summary no longer holds i2 and now holds i3.
    const map = heldInFor(all, new Map([["i3", "1"]]), "p1");
    expect(map.get("i1")).toEqual([{ id: "p2", name: "Second" }]);
    expect(map.has("i2")).toBe(false);
    expect(map.get("i3")).toEqual([{ id: "p1", name: "Current" }]);
  });

  it("takes every depot from the net worth when there is no summary", () => {
    const all = new Map([["i1", [{ id: "p2", name: "Second" }]]]);
    expect(heldInFor(all, null, "p1").get("i1")).toEqual([{ id: "p2", name: "Second" }]);
  });
});
