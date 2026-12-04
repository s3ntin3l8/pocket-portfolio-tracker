import { describe, expect, it } from "vitest";
import type { HoldingValuation, NetWorth, Portfolio } from "@portfolio/api-client";
import { buildMapData, groupPositions } from "../src/components/holdings-map/model";

const inst = (symbol: string, assetClass = "equity") => ({
  symbol,
  name: `${symbol} Inc`,
  displayName: null,
  assetClass,
  unit: "shares",
  market: "X",
  sector: null,
  sectorWeights: null,
  countryWeights: null,
  country: null,
  industry: null,
});

const row = (instrumentId: string, value: string | null, extra: Partial<HoldingValuation> = {}) =>
  ({
    instrumentId,
    quantity: "1",
    avgCost: "1",
    costBasis: "1",
    price: "1",
    currency: "EUR",
    marketValue: value,
    unrealizedPnL: "0",
    marketValueDisplay: value,
    costBasisDisplay: "100",
    unrealizedPnLDisplay: "10",
    previousClose: null,
    dayChange: null,
    dayChangePct: "1.5",
    ytdChangePct: null,
    ...extra,
  }) as unknown as HoldingValuation;

const depot = (
  portfolioId: string,
  accountHolderId: string | null,
  holdings: HoldingValuation[],
  extra: Record<string, unknown> = {},
) => ({
  portfolioId,
  name: `Depot ${portfolioId}`,
  accountHolderId,
  country: "DE",
  cashCounted: false,
  netWorth: "0",
  totalMarketValue: "0",
  totalUnrealizedPnL: "0",
  totalDayChange: "0",
  cashDisplay: {} as Record<string, string>,
  holdings: holdings.map(({ instrument: _i, ...h }) => h),
  ...extra,
});

function netWorth(): NetWorth {
  return {
    displayCurrency: "EUR",
    holdings: [
      { ...row("i-a", "300"), instrument: inst("AAA") },
      { ...row("i-b", "50"), instrument: inst("BBB", "bond") },
      { ...row("i-c", null), instrument: inst("CCC") },
    ],
    byPortfolio: [
      depot("p1", "h1", [row("i-a", "200"), row("i-b", "50")], {
        cashCounted: true,
        cashDisplay: { EUR: "40", USD: "-5" },
      }),
      depot("p2", "h2", [row("i-a", "100"), row("i-c", null, { fxMissing: true })], {
        cashDisplay: { EUR: "999" },
      }),
    ],
    cash: {},
    cashTracked: true,
    cashDisplay: {},
  } as unknown as NetWorth;
}

const holders = [
  { id: "h1", name: "Ada" },
  { id: "h2", name: "Ben" },
];
const portfolios = [
  { id: "p1", accountHolderId: "h1", country: "DE" },
  { id: "p2", accountHolderId: "h2", country: "DE" },
  { id: "p3", accountHolderId: "h2", country: "ID" },
];

describe("buildMapData", () => {
  const data = buildMapData(netWorth(), holders, portfolios);

  it("makes one cell per depot row, so the same instrument in two depots is two cells", () => {
    const ids = data.positions.map((p) => p.id);
    expect(ids).toContain("p1:i-a");
    expect(ids).toContain("p2:i-a");
    expect(data.positions.find((p) => p.id === "p2:i-a")!.weight).toBe(100);
  });

  it("takes ticker and class from the merged row and figures from the depot row", () => {
    const b = data.positions.find((p) => p.id === "p1:i-b")!;
    expect(b.ticker).toBe("BBB");
    expect(b.assetClass).toBe("bond");
    expect(b.value).toBe("50");
    expect(b.shade.dayChangePct).toBe("1.5");
  });

  it("adds positive cash only for a depot with cash inside its boundary", () => {
    const cash = data.positions.filter((p) => p.cash);
    expect(cash.map((p) => p.id)).toEqual(["p1:cash:EUR"]);
    expect(cash[0]!.shade).toEqual({ cash: true });
  });

  it("leaves out a row with no display value and counts it when it has no FX rate", () => {
    expect(data.positions.some((p) => p.instrumentId === "i-c")).toBe(false);
    expect(data.omitted).toBe(1);
  });

  it("names owners and codes depots against every portfolio", () => {
    expect(data.depots.map((d) => d.holderName)).toEqual(["Ada", "Ben"]);
    expect(data.codePortfolios).toHaveLength(3);
    expect(data.codePortfolios[2]).toMatchObject({ id: "p3", accountHolder: "Ben" });
    expect(data.depots[0]!.code.owner).not.toBe(data.depots[1]!.code.owner);
  });

  it("falls back to the selected portfolio when the response has no byPortfolio", () => {
    const nw = { ...netWorth(), byPortfolio: undefined, cashDisplay: { EUR: "12" } };
    const selected = {
      id: "p1",
      name: "Solo",
      accountHolderId: "h1",
      country: "DE",
      cashCounted: true,
    } as Portfolio;
    const solo = buildMapData(nw as NetWorth, holders, portfolios, selected);
    expect(solo.depots.map((d) => d.name)).toEqual(["Solo"]);
    expect(solo.positions.map((p) => p.id)).toEqual(["p1:i-a", "p1:i-b", "p1:cash:EUR"]);
    expect(buildMapData(nw as NetWorth, holders, portfolios, null).positions).toEqual([]);
  });

  it("skips closed positions", () => {
    const nw = netWorth();
    nw.byPortfolio![0]!.holdings[0]!.quantity = "0";
    expect(buildMapData(nw, holders, portfolios).positions.some((p) => p.id === "p1:i-a")).toBe(
      false,
    );
  });
});

describe("groupPositions", () => {
  const data = buildMapData(netWorth(), holders, portfolios);

  it("groups by depot, largest first", () => {
    const g = groupPositions(data, "depot");
    expect(g.map((x) => x.id)).toEqual(["depot:p1", "depot:p2"]);
    expect(g[0]!.total).toBe(290);
    expect(g[0]!.positions.map((p) => p.id)).toEqual(["p1:i-a", "p1:i-b", "p1:cash:EUR"]);
  });

  it("groups by person and by asset type", () => {
    expect(groupPositions(data, "person").map((g) => [g.id, g.key])).toEqual([
      ["person:h1", "h1"],
      ["person:h2", "h2"],
    ]);
    expect(groupPositions(data, "type").map((g) => g.id)).toEqual([
      "type:equity",
      "type:bond",
      "type:cash",
    ]);
  });

  it("puts depots without an owner in one person group", () => {
    const nw = netWorth();
    nw.byPortfolio![1]!.accountHolderId = null;
    const g = groupPositions(buildMapData(nw, holders, portfolios), "person");
    expect(g.map((x) => x.id)).toContain("person:none");
  });
});
