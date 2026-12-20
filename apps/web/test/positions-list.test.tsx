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
    const tr = screen.getByRole("rowgroup", { name: "Trade Republic" });
    expect(within(tr).getAllByTestId("position-row")).toHaveLength(3);
    expect(symbols()).toEqual(["VWCE", "MSFT", "cash", "BBRI", "SBR015"]);
  });

  it("filters by asset class and hides a depot left without rows", () => {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "Bonds" }));
    expect(symbols()).toEqual(["SBR015"]);
    expect(screen.queryByRole("rowgroup", { name: "Trade Republic" })).toBeNull();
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
    expect(screen.getByRole("rowgroup", { name: "Stockbit" })).toHaveTextContent("login expired");
    expect(screen.getByRole("rowgroup", { name: "Trade Republic" })).not.toHaveTextContent(
      "login expired",
    );
  });

  it("is a table: named, with column headers, a rowgroup per depot and a cell per figure", () => {
    renderList();
    const table = screen.getByRole("table", { name: "Positions" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Position", "Quantity × price", "Value", "Gain vs cost", "Share"]);
    const tr = within(table).getByRole("rowgroup", { name: "Trade Republic" });
    const [depotRow, vwce] = within(tr).getAllByRole("row");
    // The depot header spans the columns it covers, so its cells line up with the headings.
    const depotCells = [
      within(depotRow!).getByRole("rowheader"),
      ...within(depotRow!).getAllByRole("cell"),
    ];
    expect(depotCells.map((c) => Number(c.getAttribute("aria-colspan") ?? 1))).toEqual([2, 2, 1]);
    expect(depotCells[2]).toHaveTextContent("50.0%");
    // A position row: its name heads the row, then quantity × price, value, gain and share,
    // under the matching column headers (the decorative logo is out of the table).
    expect(within(vwce!).getByRole("rowheader")).toHaveTextContent("VWCE");
    const cells = within(vwce!).getAllByRole("cell");
    expect(cells).toHaveLength(4);
    expect(cells[0]).toHaveTextContent("1 × €1.00");
    expect(cells[1]).toHaveTextContent("€100.00");
    expect(cells[2]).toHaveTextContent("+11.11%");
    expect(cells[3]).toHaveTextContent("10.0%");
    // Share is visually left out of narrow rows, never out of the table.
    expect(cells[3]!.className).toContain("@max-[60rem]:sr-only");
  });

  it("drops the depot header for a scope's single anonymous group", () => {
    renderList({
      depots: [{ ...DEPOTS[0]!, portfolioId: null, name: null, code: null }],
    });
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
    expect(symbols()).toHaveLength(3);
  });

  describe("sort", () => {
    const SORT_DEPOTS = [
      group("tr", "Trade Republic", [
        pos("tr", "a", "VWCE", "etf", { marketValueDisplay: "300", unrealizedPnLDisplay: "0" }),
        pos("tr", "b", "MSFT", "equity", { marketValueDisplay: "200", unrealizedPnLDisplay: "60" }),
        pos("tr", "e", "AAPL", "equity", { marketValueDisplay: "100", valuedAtCost: true }),
        { kind: "cash", key: "tr:cash:EUR", currency: "EUR", value: "50", share: 5 },
      ]),
      group("sb", "Stockbit", [
        pos("sb", "c", "BBRI", "equity", { unrealizedPnLDisplay: "20" }),
        pos("sb", "d", "ANTM", "equity", { unrealizedPnLDisplay: "-5" }),
      ]),
    ];
    const sortSelect = () => screen.getByRole("combobox", { name: "Sort positions by" });

    it("opens by value and offers value, gain, name and share", () => {
      renderList({ depots: SORT_DEPOTS });
      expect(sortSelect()).toHaveValue("value");
      expect(
        within(sortSelect())
          .getAllByRole("option")
          .map((o) => o.getAttribute("value")),
      ).toEqual(["value", "gain", "name", "share"]);
      expect(screen.getByRole("radiogroup", { name: "Sort positions by" })).toBeInTheDocument();
      expect(symbols()).toEqual(["VWCE", "MSFT", "AAPL", "cash", "BBRI", "ANTM"]);
    });

    it("reorders inside each depot only: depots stay put and cash stays last", () => {
      renderList({ depots: SORT_DEPOTS });
      fireEvent.change(sortSelect(), { target: { value: "gain" } });
      // MSFT +60/90? gain = pnl / cost: MSFT 60/90, VWCE 0, AAPL (at cost) after measured.
      expect(symbols()).toEqual(["MSFT", "VWCE", "AAPL", "cash", "BBRI", "ANTM"]);
      expect(
        screen
          .getAllByRole("rowgroup", { name: /Trade Republic|Stockbit/ })
          .map((g) => g.getAttribute("aria-label")),
      ).toEqual(["Trade Republic", "Stockbit"]);
      fireEvent.change(sortSelect(), { target: { value: "name" } });
      expect(symbols()).toEqual(["AAPL", "MSFT", "VWCE", "cash", "ANTM", "BBRI"]);
      expect(screen.getByText("5 positions in 2 depots")).toBeInTheDocument();
      fireEvent.change(sortSelect(), { target: { value: "value" } });
      expect(symbols()).toEqual(["VWCE", "MSFT", "AAPL", "cash", "BBRI", "ANTM"]);
      expect(screen.getByText("5 positions in 2 depots, largest first")).toBeInTheDocument();
    });

    it("keeps search, asset-class chips and the at-cost chip working under a sort", () => {
      renderList({ depots: SORT_DEPOTS });
      fireEvent.change(sortSelect(), { target: { value: "name" } });
      fireEvent.click(screen.getByRole("button", { name: "Stocks" }));
      expect(symbols()).toEqual(["AAPL", "MSFT", "ANTM", "BBRI"]);
      fireEvent.change(screen.getByPlaceholderText("Search holdings…"), {
        target: { value: "bb" },
      });
      expect(symbols()).toEqual(["BBRI"]);
      fireEvent.change(screen.getByPlaceholderText("Search holdings…"), { target: { value: "" } });
      fireEvent.click(screen.getByRole("button", { name: "Needs price or FX rate (1)" }));
      expect(symbols()).toEqual(["AAPL"]);
    });

    it("writes ?sort= without a history entry and omits the default", () => {
      const replace = vi.spyOn(window.history, "replaceState");
      const push = vi.spyOn(window.history, "pushState");
      renderList({ depots: SORT_DEPOTS });
      fireEvent.change(sortSelect(), { target: { value: "share" } });
      expect(window.location.search).toBe("?sort=share");
      fireEvent.change(sortSelect(), { target: { value: "value" } });
      expect(window.location.search).toBe("");
      expect(replace).toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
      replace.mockRestore();
      push.mockRestore();
    });
  });
});
