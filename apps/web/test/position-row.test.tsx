import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
import type { DepotGroup, PositionRowData, PositionRowHolding } from "../src/lib/holdings-bento";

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

import {
  DepotHeaderRow,
  PositionRow,
  PositionsHeader,
} from "../src/components/holdings/position-row";

const wrap = (node: React.ReactNode, locale: "en" | "id" = "en") =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? messages : idMessages}>
      {node}
    </NextIntlClientProvider>,
  );

const holding = (over: Partial<PositionRowHolding> = {}): PositionRowHolding =>
  ({
    instrumentId: "i1",
    quantity: "6",
    avgCost: "300",
    price: "412.3",
    currency: "USD",
    costCurrency: "EUR",
    marketValueDisplay: "2271.40",
    costBasisDisplay: "1830.00",
    unrealizedPnLDisplay: "441.40",
    valuedAtCost: false,
    fxMissing: false,
    dayChangePct: "-1.2",
    ytdChangePct: "14.6",
    instrument: {
      symbol: "MSFT",
      name: "Microsoft Corporation",
      displayName: "Microsoft",
      assetClass: "equity",
    },
    ...over,
  }) as PositionRowHolding;

const holdingRow = (
  over: Partial<PositionRowHolding> = {},
  share: number | null = 7.6,
): PositionRowData => ({
  kind: "holding",
  key: "p1:i1",
  holding: holding(over),
  share,
});

describe("PositionRow", () => {
  it("prints ticker, name, quantity × price, value, gain vs cost and share", () => {
    wrap(<PositionRow row={holdingRow()} currency="EUR" />);
    const row = screen.getByTestId("position-row");
    expect(screen.getByRole("link", { name: "MSFT" })).toHaveAttribute("href", "/instruments/i1");
    expect(row).toHaveTextContent("Microsoft");
    expect(row).toHaveTextContent("6 × $412.30");
    expect(row).toHaveTextContent("avg cost €300.00");
    expect(row).toHaveTextContent("€2,271.40");
    // 441.40 / 1830 = 24.12%
    expect(row).toHaveTextContent("+24.12%");
    expect(row).toHaveTextContent("+€441.40");
    expect(row).toHaveTextContent("7.6%");
  });

  it("shades the heat tab from the same gain it prints, and greys the logo", () => {
    const { container } = wrap(<PositionRow row={holdingRow()} currency="EUR" />);
    const logo = container.querySelector("[data-shade]")!;
    // +24.12% vs cost is gain step 4 (15..25).
    expect(logo.getAttribute("data-shade")).toBe("gain-4");
    expect(logo.className).toContain("[&>span:first-child]:grayscale");
    expect(screen.getByTestId("heat-tab").className).toContain("bg-heat-gain-4");
  });

  it("colours a loss with the loss tone", () => {
    wrap(<PositionRow row={holdingRow({ unrealizedPnLDisplay: "-183" })} currency="EUR" />);
    const pct = screen.getByText("-10.00%");
    expect(pct.parentElement!.className).toMatch(/text-(loss|destructive|down)/);
  });

  it("shows a neutral dash with an at-cost tag for a row valued at cost, never a green zero", () => {
    const { container } = wrap(
      <PositionRow
        row={holdingRow({
          valuedAtCost: true,
          unrealizedPnLDisplay: "0",
          marketValueDisplay: "1830",
        })}
        currency="EUR"
      />,
    );
    const row = screen.getByTestId("position-row");
    expect(row).not.toHaveTextContent("+0");
    expect(row).not.toHaveTextContent("0.00%");
    expect(within(row).getByText("At cost")).toBeInTheDocument();
    expect(within(row).getByText("No market price; valued at cost")).toHaveClass("sr-only");
    expect(container.querySelector("[data-shade]")!.getAttribute("data-shade")).toBe("unmeasured");
  });

  it("shows a dash instead of an avg cost for a row with mixed cost currencies (#1302)", () => {
    wrap(
      <PositionRow
        row={holdingRow({ costCurrency: null, costCurrencyMixed: true, avgCost: "123.4567" })}
        currency="EUR"
      />,
    );
    const row = screen.getByTestId("position-row");
    expect(row).not.toHaveTextContent("123");
    expect(row).toHaveTextContent("—");
  });

  it("shows a dash and the no-FX tag for a row without an exchange rate", () => {
    wrap(
      <PositionRow
        row={holdingRow(
          {
            fxMissing: true,
            marketValueDisplay: null,
            costBasisDisplay: null,
            unrealizedPnLDisplay: null,
          },
          null,
        )}
        currency="EUR"
      />,
    );
    const row = screen.getByTestId("position-row");
    expect(within(row).getByText("No FX rate")).toBeInTheDocument();
    expect(within(row).getByText("No FX rate; excluded from totals")).toHaveClass("sr-only");
  });

  it("falls back to the quantity alone without a price, and to the id without an instrument", () => {
    wrap(<PositionRow row={holdingRow({ price: null, instrument: null })} currency="EUR" />);
    const row = screen.getByTestId("position-row");
    expect(row).toHaveTextContent("—");
    expect(row).toHaveTextContent("i1");
    expect(row).not.toHaveTextContent("×");
  });

  it("renders a cash row with the currency sign, its value and no gain", () => {
    wrap(
      <PositionRow
        row={{ kind: "cash", key: "p1:cash:EUR", currency: "EUR", value: "412.30", share: 1.4 }}
        currency="EUR"
      />,
    );
    const row = screen.getByTestId("position-row");
    expect(row).toHaveTextContent("€");
    expect(row).toHaveTextContent("Cash");
    expect(row).toHaveTextContent("Cash balance");
    expect(row).toHaveTextContent("€412.30");
    expect(row).toHaveTextContent("1.4%");
  });
});

const DEPOT: DepotGroup = {
  portfolioId: "p1",
  name: "Trade Republic",
  accountHolderId: "h1",
  accountHolder: "Alex",
  country: "DE",
  code: { owner: "code-yellow", country: "ink", depot: "code-green" },
  value: "8464.02",
  share: 28.3,
  rows: [],
  positionCount: 3,
};

describe("DepotHeaderRow", () => {
  it("prints the depot code, name, owner and country, value and share, with an anchor", () => {
    const { container } = wrap(<DepotHeaderRow depot={DEPOT} currency="EUR" />);
    expect(container.querySelector("#depot-p1")).not.toBeNull();
    expect(screen.getByRole("heading", { name: "Trade Republic" })).toBeInTheDocument();
    expect(container).toHaveTextContent("Alex · Germany");
    expect(container).toHaveTextContent("€8,464.02");
    expect(container).toHaveTextContent("28.3%");
    expect(container.querySelectorAll("[data-token]")).toHaveLength(3);
  });

  it("notes an expired broker login and names a missing owner and country", () => {
    const { container } = wrap(
      <DepotHeaderRow
        depot={{ ...DEPOT, accountHolder: null, country: null }}
        currency="EUR"
        needsRenew
      />,
    );
    expect(container).toHaveTextContent("No owner · No country · login expired");
  });

  it("has no owner line or code for the scope's anonymous group", () => {
    const { container } = wrap(
      <DepotHeaderRow
        depot={{ ...DEPOT, portfolioId: null, name: null, code: null, value: null, share: null }}
        currency="EUR"
      />,
    );
    expect(screen.getByRole("heading", { name: "All depots" })).toBeInTheDocument();
    expect(container).not.toHaveTextContent("€");
    expect(container.querySelector("[data-token]")).toBeNull();
    expect(container).not.toHaveTextContent("·");
  });
});

describe("PositionsHeader", () => {
  it("names the gain's basis in its column heading, in both languages", () => {
    const { unmount } = wrap(<PositionsHeader />);
    expect(screen.getByText("Gain vs cost")).toBeInTheDocument();
    unmount();
    wrap(<PositionsHeader />, "id");
    expect(screen.getByText("Untung vs biaya")).toBeInTheDocument();
  });
});
