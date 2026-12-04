import { describe, expect, it } from "vitest";
import type {
  HoldingValuation,
  NetWorth,
  NetWorthPortfolio,
  Portfolio,
} from "@portfolio/api-client";
import {
  buildHoldingsBento,
  countryName,
  isUnmeasured,
  sharePct,
  unmeasuredCounts,
} from "../src/lib/holdings-bento";
import { depotCode } from "../src/lib/holdings-map/depot-code";
import Decimal from "decimal.js";

const portfolio = (
  id: string,
  holder: string | null,
  name: string | null,
  country: string | null,
) =>
  ({
    id,
    name: id.toUpperCase(),
    accountHolderId: holder,
    accountHolder: name,
    country,
  }) as Portfolio;

const PORTFOLIOS = [
  portfolio("tr", "h1", "Alex", "DE"),
  portfolio("sb", "h1", "Alex", "ID"),
  portfolio("kid", "h2", "Sam", "DE"),
  portfolio("other", "h3", "Kim", "ID"), // not in the scope: still decides the codes
];

const merged = (id: string, symbol: string): HoldingValuation =>
  ({
    instrumentId: id,
    quantity: "1",
    instrument: { symbol, name: symbol, assetClass: "equity" },
  }) as HoldingValuation;

const row = (instrumentId: string, value: string | null, extra: Record<string, unknown> = {}) => ({
  instrumentId,
  quantity: "1",
  marketValueDisplay: value,
  unrealizedPnLDisplay: "0",
  costBasisDisplay: value,
  valuedAtCost: false,
  ...extra,
});

const depot = (
  id: string,
  holder: string | null,
  country: string | null,
  netWorth: string,
  holdings: ReturnType<typeof row>[],
  cashDisplay: Record<string, string> = {},
) =>
  ({
    portfolioId: id,
    name: id.toUpperCase(),
    accountHolderId: holder,
    country,
    cashCounted: Object.keys(cashDisplay).length > 0,
    netWorth,
    totalMarketValue: netWorth,
    totalUnrealizedPnL: "0",
    totalDayChange: "0",
    cashDisplay,
    holdings,
  }) as unknown as NetWorthPortfolio;

const summary = (byPortfolio: NetWorthPortfolio[] | undefined, netWorth = "1000") =>
  ({ netWorth, displayCurrency: "EUR", holdings: [], byPortfolio }) as unknown as NetWorth;

const HOUSEHOLD = summary([
  depot("kid", "h2", "DE", "100", [row("a", "100")]),
  depot(
    "tr",
    "h1",
    "DE",
    "600",
    [row("a", "200"), row("b", "350"), row("closed", "0", { quantity: "0" })],
    {
      EUR: "50",
    },
  ),
  depot("sb", "h1", "ID", "300", [row("c", null, { fxMissing: true }), row("d", "300")]),
]);

describe("buildHoldingsBento", () => {
  const bento = buildHoldingsBento({
    summary: HOUSEHOLD,
    holdings: [merged("a", "VWCE"), merged("b", "MSFT"), merged("c", "BBRI"), merged("d", "TLKM")],
    cashDisplay: {},
    cashTracked: true,
    portfolios: PORTFOLIOS,
  });

  it("ranks depots by the API's own net worth, largest first, with their share of the total", () => {
    expect(bento.depots.map((d) => [d.portfolioId, d.value, d.share])).toEqual([
      ["tr", "600", 60],
      ["sb", "300", 30],
      ["kid", "100", 10],
    ]);
    expect(bento.depots[0]!.accountHolder).toBe("Alex");
  });

  it("gives each depot its code among ALL portfolios, so it is stable across scopes", () => {
    const tr = bento.depots[0]!;
    const all = PORTFOLIOS.map((p) => ({
      id: p.id,
      accountHolderId: p.accountHolderId,
      country: p.country,
    }));
    expect(tr.code).toEqual(depotCode(all[0]!, all));
  });

  it("joins instrument meta, drops closed positions, sorts by value and appends cash", () => {
    const tr = bento.depots[0]!;
    expect(tr.rows.map((r) => r.key)).toEqual(["tr:b", "tr:a", "tr:cash:EUR"]);
    const first = tr.rows[0]!;
    expect(first.kind === "holding" && first.holding.instrument?.symbol).toBe("MSFT");
    expect(first.share).toBe(35);
    expect(tr.positionCount).toBe(2);
    expect(bento.positionCount).toBe(5);
  });

  it("keys a position held in two depots apart, and puts a row without a value last", () => {
    expect(bento.depots[2]!.rows[0]!.key).toBe("kid:a");
    const sb = bento.depots[1]!.rows;
    expect(sb.map((r) => r.key)).toEqual(["sb:d", "sb:c"]);
    expect(sb[1]!.share).toBeNull();
  });

  it("splits the scope by the depots' country and by person, largest first", () => {
    expect(bento.countries).toEqual([
      { country: "DE", value: "700", share: 70 },
      { country: "ID", value: "300", share: 30 },
    ]);
    expect(bento.people.map((p) => [p.accountHolderId, p.name, p.value, p.depotCount])).toEqual([
      ["h1", "Alex", "900", 2],
      ["h2", "Sam", "100", 1],
    ]);
    expect(bento.people[0]!.onlyPortfolioId).toBeNull();
    expect(bento.people[1]!.onlyPortfolioId).toBe("kid");
    expect(bento.people[0]!.countries.map((c) => [c.country, c.value])).toEqual([
      ["DE", "600"],
      ["ID", "300"],
    ]);
  });

  it("falls back to one group of the selected depot when the scope has no per-depot split", () => {
    const one = buildHoldingsBento({
      summary: summary(undefined, "500"),
      holdings: [{ ...merged("a", "VWCE"), marketValueDisplay: "450" } as HoldingValuation],
      cashDisplay: { EUR: "50" },
      cashTracked: true,
      portfolios: PORTFOLIOS,
      selectedPortfolioId: "tr",
    });
    expect(one.depots).toHaveLength(1);
    expect(one.depots[0]).toMatchObject({
      portfolioId: "tr",
      name: "TR",
      value: "500",
      share: 100,
    });
    expect(one.depots[0]!.rows.map((r) => r.key)).toEqual(["tr:a", "tr:cash:EUR"]);
    expect(one.people).toHaveLength(1);
  });

  it("leaves out untracked cash and has no header depot without a known portfolio", () => {
    const none = buildHoldingsBento({
      summary: null,
      holdings: [{ ...merged("a", "VWCE"), marketValueDisplay: "450" } as HoldingValuation],
      cashDisplay: { EUR: "50" },
      cashTracked: false,
      portfolios: PORTFOLIOS,
    });
    // No valuation loaded: no value and no share, never a made-up 0 or 100%.
    expect(none.depots[0]).toMatchObject({
      portfolioId: null,
      code: null,
      value: null,
      share: null,
    });
    expect(none.depots[0]!.rows).toHaveLength(1);
    expect(none.people).toEqual([]);
    const selected = buildHoldingsBento({
      summary: null,
      holdings: [{ ...merged("a", "VWCE"), marketValueDisplay: "450" } as HoldingValuation],
      cashDisplay: {},
      cashTracked: false,
      portfolios: PORTFOLIOS,
      selectedPortfolioId: "tr",
    });
    expect(selected.depots[0]).toMatchObject({ portfolioId: "tr", value: null, share: null });
    expect(none.countries).toEqual([]);
  });

  it("drops an empty depot with no value", () => {
    const b = buildHoldingsBento({
      summary: summary(
        [depot("tr", "h1", "DE", "0", []), depot("sb", "h1", "ID", "10", [row("d", "10")])],
        "10",
      ),
      holdings: [merged("d", "TLKM")],
      cashDisplay: {},
      cashTracked: false,
      portfolios: PORTFOLIOS,
    });
    expect(b.depots.map((d) => d.portfolioId)).toEqual(["sb"]);
  });
});

describe("unmeasuredCounts", () => {
  it("counts the per-depot rows, so a position at cost in one depot only is still counted", () => {
    const b = buildHoldingsBento({
      summary: summary(
        [
          depot("tr", "h1", "DE", "300", [
            row("x", "100", { valuedAtCost: true }),
            row("y", "200"),
          ]),
          depot("sb", "h1", "ID", "100", [
            row("x", "50"),
            row("z", null, { fxMissing: true }),
            row("w", "50", { valuedAtCost: true }),
          ]),
        ],
        "400",
      ),
      // The merged row of x is only partly at cost: it says nothing about depot tr.
      holdings: [
        { ...merged("x", "X"), valuedAtCostPartial: true } as HoldingValuation,
        merged("y", "Y"),
        merged("z", "Z"),
        {
          ...merged("w", "W"),
          instrument: { symbol: "W", assetClass: "bond" },
        } as HoldingValuation,
      ],
      cashDisplay: {},
      cashTracked: false,
      portfolios: PORTFOLIOS,
    });
    const c = unmeasuredCounts(b.depots);
    expect([c.atCost, c.noFx]).toEqual([2, 1]);
    expect([...c.atCostByClass].map(([k, v]) => [k, v.toString()])).toEqual([
      ["equity", "100"],
      ["bond", "50"],
    ]);
    expect(b.depots.flatMap((d) => d.rows).filter(isUnmeasured)).toHaveLength(3);
  });
});

describe("sharePct", () => {
  it("is null without a positive total or a parsable part", () => {
    expect(sharePct("5", new Decimal(0))).toBeNull();
    expect(sharePct(null, new Decimal(10))).toBeNull();
    expect(sharePct("x", new Decimal(10))).toBeNull();
    expect(sharePct(new Decimal(5), new Decimal(10))).toBe(50);
  });
});

describe("countryName", () => {
  it("names a country in the locale and falls back to the code", () => {
    expect(countryName("DE", "en")).toBe("Germany");
    expect(countryName("ID", "id")).toBe("Indonesia");
    expect(countryName("not a code", "en")).toBe("not a code");
  });
});
