import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import type { DepotGroup, PositionRowData, PositionRowHolding } from "../src/lib/holdings-bento";

vi.mock("@/components/scope-link", () => ({
  ScopeLink: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import { PositionsList } from "../src/components/holdings/positions-list";

const pos = (
  depot: string,
  id: string,
  symbol: string,
  assetClass: string,
  over: Partial<PositionRowHolding> = {},
): PositionRowData => ({
  kind: "holding",
  key: `${depot}:${id}`,
  share: 10,
  holding: {
    instrumentId: id,
    quantity: "1",
    avgCost: "1",
    price: "1",
    currency: "EUR",
    marketValueDisplay: "100",
    costBasisDisplay: "90",
    unrealizedPnLDisplay: "10",
    valuedAtCost: false,
    fxMissing: false,
    instrument: { symbol, name: `${symbol} Inc`, assetClass },
    ...over,
  } as PositionRowHolding,
});

const group = (id: string, name: string, rows: PositionRowData[]): DepotGroup => ({
  portfolioId: id,
  name,
  accountHolderId: "h1",
  accountHolder: "Alex",
  country: "DE",
  code: { owner: "code-yellow", country: "ink", depot: "code-green" },
  value: "500",
  share: 50,
  rows,
  positionCount: rows.filter((r) => r.kind === "holding").length,
});

const DEPOTS = [
  group("tr", "Trade Republic", [
    pos("tr", "a", "VWCE", "etf"),
    pos("tr", "b", "MSFT", "equity"),
    { kind: "cash", key: "tr:cash:EUR", currency: "EUR", value: "50", share: 5 },
  ]),
  group("sb", "Stockbit", [
    pos("sb", "c", "BBRI", "equity"),
    pos("sb", "d", "SBR015", "bond", { valuedAtCost: true }),
  ]),
];

function renderList(props: Partial<React.ComponentProps<typeof PositionsList>> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <PositionsList
        depots={DEPOTS}
        currency="EUR"
        classTabs={["all", "etf", "equity", "bond", "cash"]}
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

const symbols = () =>
  screen
    .queryAllByTestId("position-row")
    .map((r) => within(r).queryByRole("link")?.textContent ?? "cash");

describe("PositionsList", () => {
  it("groups positions under their depot, with the summary line", () => {
    renderList();
    expect(screen.getByRole("heading", { name: "Positions" })).toBeInTheDocument();
    expect(screen.getByText("4 positions in 2 depots, largest first")).toBeInTheDocument();
    const tr = screen.getByRole("group", { name: "Trade Republic" });
    expect(within(tr).getAllByTestId("position-row")).toHaveLength(3);
    expect(symbols()).toEqual(["VWCE", "MSFT", "cash", "BBRI", "SBR015"]);
  });

  it("filters by asset class and hides a depot left without rows", () => {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "Bonds" }));
    expect(symbols()).toEqual(["SBR015"]);
    expect(screen.queryByRole("group", { name: "Trade Republic" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cash" }));
    expect(symbols()).toEqual(["cash"]);
  });

  it("searches symbol and name, and the cash row by its currency or label", () => {
    renderList();
    fireEvent.change(screen.getByPlaceholderText("Search holdings…"), {
      target: { value: "bbri inc" },
    });
    expect(symbols()).toEqual(["BBRI"]);
    fireEvent.change(screen.getByPlaceholderText("Search holdings…"), { target: { value: "eur" } });
    expect(symbols()).toEqual(["cash"]);
    fireEvent.change(screen.getByPlaceholderText("Search holdings…"), {
      target: { value: "nothing" },
    });
    expect(screen.getByText("No holdings match your search.")).toBeInTheDocument();
  });

  it("opens narrowed to rows with no measured gain and toggles the chip", () => {
    renderList({ initialAtCostOnly: true });
    expect(symbols()).toEqual(["SBR015"]);
    const chip = screen.getByRole("button", { name: "Show all holdings" });
    expect(chip).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(chip);
    expect(symbols()).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Needs price or FX rate (1)" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("has no at-cost chip when every gain is measured", () => {
    renderList({ depots: [DEPOTS[0]!] });
    expect(screen.queryByRole("button", { name: /Needs price/ })).toBeNull();
  });

  it("names what is left out under the list, and renders the actions and the legend", () => {
    renderList({
      fxMissingCash: ["CAD"],
      actions: <button type="button">Export</button>,
      legend: [
        { id: "tr", accountHolderId: "h1", accountHolder: "Alex", country: "DE" },
        { id: "sb", accountHolderId: "h1", accountHolder: "Alex", country: "ID" },
      ],
    });
    expect(screen.getByText(/1 holding shown at cost/)).toBeInTheDocument();
    expect(
      screen.getByText("Excludes cash in CAD (no exchange rate available)."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Depot code" })).toBeInTheDocument();
  });

  it("marks the depot whose broker login expired", () => {
    renderList({ needsRenewPortfolioId: "sb" });
    expect(screen.getByRole("group", { name: "Stockbit" })).toHaveTextContent("login expired");
    expect(screen.getByRole("group", { name: "Trade Republic" })).not.toHaveTextContent(
      "login expired",
    );
  });

  it("drops the depot header for a scope's single anonymous group", () => {
    renderList({
      depots: [{ ...DEPOTS[0]!, portfolioId: null, name: null, code: null }],
    });
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
    expect(symbols()).toHaveLength(3);
  });
});
