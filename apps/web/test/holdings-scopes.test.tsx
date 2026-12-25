import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { openPicker, pickerTrigger } from "./picker-helpers";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
import type { NetWorth } from "@portfolio/api-client";
import type { DepotGroup, PositionRowData } from "../src/lib/holdings-bento";

vi.mock("@/components/scope-link", () => ({
  ScopeLink: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/gain-explainer", () => ({
  GainExplainer: () => <button type="button">How is this gain calculated?</button>,
}));

import { HouseholdTotalBox } from "../src/components/holdings/household-total-box";
import { RankedDepotsBox } from "../src/components/holdings/ranked-depots-box";
import { RankedPositionsBox } from "../src/components/holdings/ranked-positions";
import { MapSwitches } from "../src/components/holdings-map/switches";
import { HoldingsMapSkeleton } from "../src/components/holdings-map/map-skeleton";
import { MAP_BOX_FULL, MAP_BOX_SLIM, parseView } from "../src/components/holdings-map/logic";
import { MapLegend } from "../src/components/holdings-map/legend";
import { useMapText } from "../src/components/holdings-map/use-map-text";
import type { MapData } from "../src/components/holdings-map/model";

const wrap = (node: React.ReactNode, locale: "en" | "id" = "en") =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? messages : idMessages}>
      {node}
    </NextIntlClientProvider>,
  );

const holding = (
  id: string,
  symbol: string,
  value: string | null,
  extra: Record<string, unknown> = {},
): PositionRowData => ({
  kind: "holding",
  key: `p1:${id}`,
  share: value === null ? null : Number(value) / 10,
  holding: {
    instrumentId: id,
    quantity: "1",
    avgCost: "1",
    costBasis: "100",
    costBasisDisplay: "100",
    realizedPnL: "0",
    costCurrency: "EUR",
    price: "1",
    currency: "EUR",
    marketValue: value,
    marketValueDisplay: value,
    unrealizedPnL: null,
    unrealizedPnLDisplay: value === null ? null : String(Number(value) - 100),
    previousClose: null,
    dayChange: null,
    dayChangePct: null,
    ytdChangePct: null,
    instrument: { symbol, name: `${symbol} Corp`, assetClass: "equity" },
    ...extra,
  } as never,
});

const ROWS: PositionRowData[] = [
  holding("a", "AAA", "300"),
  holding("b", "BBB", "100", { valuedAtCost: true, unrealizedPnLDisplay: null }),
  holding("c", "CCC", "80"),
  { kind: "cash", key: "p1:cash:EUR", currency: "EUR", value: "20", share: 2 },
];

describe("RankedPositionsBox", () => {
  it("ranks the depot's positions with gain vs cost, an unmeasured row as '—', and cash", () => {
    wrap(<RankedPositionsBox rows={ROWS} currency="EUR" />);
    const box = screen.getByRole("region", { name: "Positions by value" });
    expect(box).toHaveTextContent("3 positions");
    expect(box).toHaveTextContent("Gain is vs cost of holdings.");
    const items = within(box).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent("1AAAAAA Corp+200.00%€300.0030.0%");
    // Valued at cost: a tag and a dash, never a green +0.
    expect(items[1]).toHaveTextContent("At cost");
    expect(items[1]).toHaveTextContent("—");
    expect(items[1]).not.toHaveTextContent("+0");
    expect(items[2]).toHaveTextContent("-20.00%");
    expect(items[3]).toHaveTextContent("CashEURCash balance€20.00");
    // Positions link to their instrument page; cash has nowhere to go.
    expect(within(items[0]!).getByRole("link")).toHaveAttribute("href", "/instruments/a");
    expect(within(items[3]!).queryByRole("link")).toBeNull();
  });

  it("marks a row without an exchange rate and prints no value for it", () => {
    wrap(
      <RankedPositionsBox
        rows={[
          holding("x", "XXX", null, {
            fxMissing: true,
            costBasisDisplay: null,
            unrealizedPnLDisplay: null,
          }),
        ]}
        currency="EUR"
      />,
    );
    const item = screen.getByRole("listitem");
    expect(item).toHaveTextContent("No FX rate");
    expect(item).toHaveTextContent("—");
  });

  it("speaks Indonesian", () => {
    wrap(<RankedPositionsBox rows={ROWS} currency="EUR" />, "id");
    expect(screen.getByRole("region", { name: "Posisi menurut nilai" })).toBeInTheDocument();
  });
});

const DEPOTS: DepotGroup[] = [
  {
    portfolioId: "p1",
    name: "Broker One",
    accountHolderId: "h1",
    accountHolder: "Holder",
    country: "DE",
    code: null,
    value: "500",
    share: 80,
    rows: ROWS,
    positionCount: 3,
  },
  {
    portfolioId: "p2",
    name: "Broker Two",
    accountHolderId: "h1",
    accountHolder: "Holder",
    country: "ID",
    code: null,
    value: "125",
    share: 20,
    rows: [{ ...holding("d", "DDD", "125"), key: "p2:d" }],
    positionCount: 1,
  },
];

describe("RankedDepotsBox nested", () => {
  it("lists each depot's positions under its row", () => {
    wrap(<RankedDepotsBox depots={DEPOTS} currency="EUR" nested />);
    const box = screen.getByRole("region", { name: "Depots by value" });
    expect(box).toHaveTextContent("Gain is vs cost of holdings.");
    const depots = within(box)
      .getAllByRole("listitem")
      .filter((li) => li.parentElement?.tagName === "OL");
    expect(depots).toHaveLength(2);
    expect(within(depots[0]!).getAllByRole("listitem")).toHaveLength(4);
    expect(within(depots[1]!).getAllByRole("listitem")).toHaveLength(1);
    expect(depots[1]).toHaveTextContent("DDD");
  });

  it("does not nest by default", () => {
    wrap(<RankedDepotsBox depots={DEPOTS} currency="EUR" />);
    expect(screen.queryByText("AAA")).toBeNull();
  });
});

const SUMMARY = {
  netWorth: "625",
  displayCurrency: "EUR",
  totalCost: "500",
  totalMarketValue: "625",
  totalUnrealizedPnL: "125",
  totalDayChange: "0",
  holdings: [],
} as unknown as NetWorth;

describe("HouseholdTotalBox scope variants", () => {
  it("one depot: names the depot, its owner line and the facts", () => {
    wrap(
      <HouseholdTotalBox
        summary={SUMMARY}
        title="Depot total"
        subject={<span>Broker One</span>}
        subjectLine="Holder"
        subline="Holder · Germany"
        action={<a href="#settings">Depot settings</a>}
        facts={[
          { label: "Positions", value: "3" },
          { label: "Cash", value: "€20.00" },
        ]}
        countries={[]}
      />,
    );
    const box = screen.getByRole("region", { name: "Depot total" });
    expect(box).toHaveTextContent("Broker One");
    expect(box).toHaveTextContent("Holder · Germany");
    expect(box).toHaveTextContent("vs cost of holdings");
    const facts = within(box).getAllByRole("definition");
    expect(facts.map((d) => d.textContent)).toEqual(["3", "€20.00"]);
    expect(facts[0]!.closest("dl")).toHaveClass("max-tab:grid-cols-[repeat(2,auto)]");
    expect(box).not.toHaveTextContent("people");
    // Phones: the name and "Depot settings" share the heading's row, the owner line under the name.
    const row = within(box).getByRole("heading", { name: "Depot total" }).parentElement!;
    expect(row).toContainElement(screen.getByText("Broker One"));
    expect(row).toContainElement(screen.getByRole("link", { name: "Depot settings" }));
    expect(within(row).getByText("Holder")).toHaveClass("tab:hidden");
    expect(screen.getByText("Holder · Germany")).toHaveClass("max-tab:hidden");
  });

  it("one depot: three facts are one row of three labelled figures on phones", () => {
    wrap(
      <HouseholdTotalBox
        summary={SUMMARY}
        title="Depot total"
        facts={[
          { label: "Positions", value: "3" },
          { label: "Cash", value: "€20.00" },
          { label: "Last update", value: "Mar 14, 2026" },
        ]}
        countries={[]}
      />,
    );
    const terms = screen.getAllByRole("term");
    expect(terms.map((d) => d.textContent)).toEqual(["Positions", "Cash", "Last update"]);
    expect(terms[0]!.closest("dl")).toHaveClass("max-tab:grid-cols-[repeat(3,auto)]");
  });

  it("one person: the counts stay under the figures on phones", () => {
    wrap(
      <HouseholdTotalBox
        summary={SUMMARY}
        title="Person total"
        subject={<span>Alex</span>}
        subline="2 depots · 5 positions"
        countries={[]}
      />,
    );
    expect(screen.getByText("2 depots · 5 positions")).not.toHaveClass("max-tab:hidden");
  });
});

describe("MapSwitches", () => {
  it("leaves out the Group switch when the scope offers one grouping", () => {
    wrap(
      <MapSwitches
        views={["type"]}
        view="type"
        basis="cost"
        onView={() => {}}
        onBasis={() => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: /^Group by: / })).toBeNull();
    expect(pickerTrigger("Colour by")).toBeInTheDocument();
  });

  it("offers only the scope's groupings", () => {
    const onView = vi.fn();
    wrap(
      <MapSwitches
        views={["depot", "type"]}
        view="depot"
        basis="cost"
        onView={onView}
        onBasis={() => {}}
      />,
    );
    openPicker("Group by");
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("menuitemradio")[1]!);
    expect(onView).toHaveBeenCalledWith("type");
  });
});

describe("parseView", () => {
  it("falls back to the scope's default grouping", () => {
    expect(parseView(null, "type")).toBe("type");
    expect(parseView("bogus", "type")).toBe("type");
    expect(parseView("depot", "type")).toBe("depot");
    expect(parseView(undefined)).toBe("depot");
  });
});

describe("HoldingsMapSkeleton", () => {
  it("uses the map's own box size, full or slim, and the Group switch only when offered", () => {
    const { container, rerender } = wrap(<HoldingsMapSkeleton />);
    const box = () =>
      container.querySelector<HTMLElement>("[data-testid=holdings-map-skeleton-box]");
    for (const c of MAP_BOX_FULL.split(" ")) expect(box()!.classList).toContain(c);
    expect(container.querySelectorAll(".h-hit")).toHaveLength(2);
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <HoldingsMapSkeleton slim grouped={false} />
      </NextIntlClientProvider>,
    );
    for (const c of MAP_BOX_SLIM.split(" ")) expect(box()!.classList).toContain(c);
    expect(container.querySelectorAll(".h-hit")).toHaveLength(1);
  });
});

describe("MapLegend depot code key", () => {
  const PORTFOLIOS = [
    { id: "a", accountHolderId: "h1", country: "DE", accountHolder: "Holder One" },
    { id: "b", accountHolderId: "h2", country: "ID", accountHolder: "Holder Two" },
  ];
  const DATA = {
    currency: "EUR",
    depots: [],
    positions: [],
    codePortfolios: PORTFOLIOS,
    omitted: 0,
  } as unknown as MapData;

  function Legend(props: { codes: boolean; shown?: string[] }) {
    const text = useMapText(DATA, "cost");
    return (
      <MapLegend
        basis="cost"
        codePortfolios={props.codes ? PORTFOLIOS : []}
        shown={props.shown}
        text={text}
      />
    );
  }

  it("names only the owners and countries of the depots on the map", () => {
    wrap(<Legend codes shown={["b"]} />);
    expect(screen.getByText("Holder Two")).toBeInTheDocument();
    expect(screen.queryByText("Holder One")).toBeNull();
  });

  it("leaves the key out with no depot codes (one depot)", () => {
    wrap(<Legend codes={false} />);
    expect(screen.queryByRole("list", { name: /depot code/i })).toBeNull();
    expect(screen.queryByText("Holder One")).toBeNull();
  });
});
