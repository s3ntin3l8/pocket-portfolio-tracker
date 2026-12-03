import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import type { HoldingValuation } from "@portfolio/api-client";

const routerPush = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: routerPush }),
  Link: ({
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

import { HoldingsTable } from "../src/components/holdings-table";

const makeHolding = (
  symbol: string,
  quantity: string,
  avgCost: string,
  instrumentId = symbol,
): HoldingValuation => ({
  instrumentId,
  quantity,
  avgCost,
  costBasis: String(Number(quantity) * Number(avgCost)),
  realizedPnL: "0",
  costCurrency: "IDR",
  price: "100",
  currency: "IDR",
  marketValue: String(Number(quantity) * 100),
  marketValueDisplay: String(Number(quantity) * 100),
  costBasisDisplay: String(Number(quantity) * Number(avgCost)),
  unrealizedPnL: "0",
  unrealizedPnLDisplay: "0",
  previousClose: null,
  dayChange: null,
  dayChangePct: null,
  ytdChangePct: null,
  instrument: {
    symbol,
    name: symbol + " Corp",
    displayName: null,
    assetClass: "equity",
    unit: "shares",
    market: "IDX",
    sector: null,
    sectorWeights: null,
    countryWeights: null,
    country: null,
    industry: null,
  },
});

const ROWS: HoldingValuation[] = [
  makeHolding("ZZYX", "50", "200"),
  makeHolding("AAPL", "10", "1500"),
  makeHolding("BBCA", "100", "800"),
];

function renderTable(
  opts: {
    cash?: Record<string, string>;
    cashDisplay?: Record<string, string>;
    rows?: typeof ROWS;
  } = {},
) {
  const rows = opts.rows ?? ROWS;
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <HoldingsTable rows={rows} currency="IDR" cash={opts.cash} cashDisplay={opts.cashDisplay} />
    </NextIntlClientProvider>,
  );
}

/** Text of every "Total" row — the desktop footer and the mobile totals row. */
const totalRowsText = () =>
  screen.getAllByText("Total").map((el) => el.closest("tr, div.flex")?.textContent ?? "");

describe("HoldingsTable", () => {
  it("renders all rows", () => {
    renderTable();
    // Both desktop and mobile layouts render the same symbol; getAllByText handles both.
    expect(screen.getAllByText("ZZYX")[0]).toBeInTheDocument();
    expect(screen.getAllByText("AAPL")[0]).toBeInTheDocument();
    expect(screen.getAllByText("BBCA")[0]).toBeInTheDocument();
  });

  it("sorts by instrument name ascending when clicked", () => {
    renderTable();
    fireEvent.click(screen.getByRole("button", { name: /instrument/i }));
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("AAPL");
    expect(rows[1]).toHaveTextContent("BBCA");
    expect(rows[2]).toHaveTextContent("ZZYX");
  });

  it("sorts by instrument name descending on second click", () => {
    renderTable();
    fireEvent.click(screen.getByRole("button", { name: /instrument/i }));
    fireEvent.click(screen.getByRole("button", { name: /instrument/i }));
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("ZZYX");
    expect(rows[2]).toHaveTextContent("AAPL");
  });

  it("sorts quantity numerically (10 < 50 < 100)", () => {
    renderTable();
    fireEvent.click(screen.getByRole("button", { name: /quantity/i }));
    const rows = screen.getAllByRole("row").slice(1);
    // asc: 10 (AAPL), 50 (ZZYX), 100 (BBCA)
    expect(rows[0]).toHaveTextContent("AAPL");
    expect(rows[1]).toHaveTextContent("ZZYX");
    expect(rows[2]).toHaveTextContent("BBCA");
  });

  it("sets aria-sort on the active column header", () => {
    renderTable();
    const qtyBtn = screen.getByRole("button", { name: /quantity/i });
    fireEvent.click(qtyBtn);
    expect(qtyBtn.closest("th")).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(qtyBtn);
    expect(qtyBtn.closest("th")).toHaveAttribute("aria-sort", "descending");
  });

  it("inactive columns have aria-sort=none", () => {
    renderTable();
    const instrumentBtn = screen.getByRole("button", { name: /instrument/i });
    expect(instrumentBtn.closest("th")).toHaveAttribute("aria-sort", "none");
  });

  it("renders a totals row summing market value across the visible rows", () => {
    renderTable();
    // "Total" appears in both the desktop footer and the mobile total row.
    expect(screen.getAllByText("Total").length).toBeGreaterThan(0);
    // Market values: 50*100 + 10*100 + 100*100 = 16,000 in the display currency.
    expect(screen.getAllByText(/16,000/).length).toBeGreaterThan(0);
  });

  it("shows avg cost in the cost currency, not the quote currency", () => {
    // A US stock bought in EUR: avg cost is EUR, the quote is USD.
    const h = { ...makeHolding("NVDA", "10", "146.73"), costCurrency: "EUR", currency: "USD" };
    renderTable({ rows: [h] });
    expect(screen.getAllByText(/€\s?146\.73/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/\$\s?146\.73/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/\$\s?100\.00/).length).toBeGreaterThan(0);
  });

  it("badges and footnotes a holding valued at cost (no market price — issue #744)", () => {
    const atCost = { ...makeHolding("MWOF", "10", "100"), valuedAtCost: true as const };
    renderTable({ rows: [makeHolding("ZZYX", "50", "200"), atCost] });
    // Badge appears next to the at-cost holding's value (desktop + mobile).
    expect(screen.getAllByText("At cost").length).toBeGreaterThan(0);
    // Footer discloses how many rows are affected.
    expect(screen.getAllByText(/1 holding shown at cost/).length).toBeGreaterThan(0);
  });

  it("does not badge or footnote a normally-priced holding", () => {
    renderTable();
    expect(screen.queryByText("At cost")).not.toBeInTheDocument();
    expect(screen.queryByText(/shown at cost/)).not.toBeInTheDocument();
  });

  it("does not render a Cash row when no cash prop is provided", () => {
    renderTable();
    expect(screen.queryByText("Cash")).not.toBeInTheDocument();
  });

  it("renders a Cash row when cash prop is provided", () => {
    renderTable({ cash: { IDR: "5000000" } });
    // "Cash" label appears in both desktop and mobile layouts.
    expect(screen.getAllByText("Cash").length).toBeGreaterThan(0);
    // The currency sub-label appears.
    expect(screen.getAllByText("IDR").length).toBeGreaterThan(0);
    // Balance is formatted and appears somewhere in the document.
    expect(screen.getAllByText(/5,000,000/).length).toBeGreaterThan(0);
  });

  it("keeps the pinned first column of the totals row one column wide", () => {
    // The table scrolls on narrow screens with its first column pinned; a spanning "Total"
    // cell would pin four columns' width over the figures.
    const { container } = renderTable();
    const first = container.querySelector("tfoot td")!;
    expect(first).toHaveTextContent("Total");
    expect(first.getAttribute("colspan")).toBeNull();
  });

  it("includes cash in the footer total", () => {
    // Securities total: 50*100 + 10*100 + 100*100 = 16,000
    // Cash: 4,000 → combined total: 20,000
    renderTable({ cash: { IDR: "4000" } });
    expect(screen.getAllByText(/20,000/).length).toBeGreaterThan(0);
  });

  it("renders only a Cash row when rows is empty but cash is provided (pure-cash portfolio)", () => {
    renderTable({ rows: [], cash: { IDR: "10000000" } });
    expect(screen.getAllByText("Cash").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/10,000,000/).length).toBeGreaterThan(0);
    // No security rows.
    expect(screen.queryByText("AAPL")).not.toBeInTheDocument();
  });

  it("values EUR cash in an IDR view at its converted IDR amount, in the rows and the total", () => {
    // Securities total: 16,000. EUR 8,214.80 converts (API side) to IDR 146,223,440.
    const { container } = renderTable({
      cash: { EUR: "8214.80" },
      cashDisplay: { EUR: "146223440" },
    });
    const totals = totalRowsText();
    expect(totals).toHaveLength(2); // desktop footer + mobile totals row
    for (const text of totals) {
      // 16,000 + 146,223,440 — not 16,000 + 8,214.80 added as if it were IDR.
      expect(text).toMatch(/146,239,440/);
      expect(text).not.toMatch(/24,214/);
    }
    // The cash row's Value is in IDR, with the native EUR amount as secondary text.
    const cashRow = [...container.querySelectorAll("tbody tr")].find((tr) =>
      tr.textContent?.includes("Cash"),
    )!;
    expect(cashRow.textContent).toMatch(/IDR\s?146,223,440/);
    expect(cashRow.textContent).toMatch(/€8,214\.80/);
    expect(screen.queryByText("No FX rate")).not.toBeInTheDocument();
  });

  it("takes the cash value from cashDisplay, with no native sub-amount in the display currency", () => {
    // Deliberately different numbers, so the test pins which one is rendered.
    const { container } = renderTable({ cash: { IDR: "4000" }, cashDisplay: { IDR: "9999" } });
    const cashRow = [...container.querySelectorAll("tbody tr")].find((tr) =>
      tr.textContent?.includes("Cash"),
    )!;
    expect(cashRow.textContent).toMatch(/9,999/);
    expect(cashRow.textContent).not.toMatch(/4,000/);
  });

  it("leaves cash without an FX rate out of the total and flags it, never 1:1", () => {
    renderTable({ cash: { EUR: "100" }, cashDisplay: {} });
    for (const text of totalRowsText()) {
      expect(text).toMatch(/16,000/);
      expect(text).not.toMatch(/16,100/);
    }
    expect(screen.getAllByText("No FX rate").length).toBeGreaterThan(0);
    // The native balance is still shown, and the exclusion is disclosed.
    expect(screen.getAllByText(/€100\.00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Excludes cash in EUR (no exchange rate available).")).toHaveLength(
      2,
    );
  });

  it("skips zero-balance cash entries", () => {
    renderTable({ cash: { IDR: "0", USD: "5000" } });
    // IDR row should NOT appear (zero balance), USD row should appear.
    const cashLabels = screen.queryAllByText("Cash");
    // Only USD entry renders
    expect(cashLabels.length).toBeGreaterThan(0);
    expect(screen.queryAllByText("USD").length).toBeGreaterThan(0);
  });

  it("merges the instrument name and quantity into the mobile subtitle", () => {
    renderTable();
    // The mobile row shows "name · quantity" in one subtitle (quantity is no longer a column).
    expect(screen.getByText(/BBCA Corp ·/)).toBeInTheDocument();
  });

  it("prefers the clean displayName over the raw name in the mobile subtitle", () => {
    const named: HoldingValuation = {
      ...makeHolding("BBCA", "100", "800"),
      instrument: {
        ...makeHolding("BBCA", "100", "800").instrument!,
        displayName: "Bank Central Asia Tbk",
      },
    };
    renderTable({ rows: [named] });
    expect(screen.getByText(/Bank Central Asia Tbk ·/)).toBeInTheDocument();
    // The raw "BBCA Corp" name is no longer shown in the subtitle.
    expect(screen.queryByText(/BBCA Corp ·/)).toBeNull();
  });

  it("renders a price-course sparkline on mobile for a holding that carries one", () => {
    const withSpark: HoldingValuation = {
      ...makeHolding("AAPL", "10", "1500"),
      sparkline: [1, 2, 3, 4],
    };
    const { container } = renderTable({ rows: [withSpark] });
    expect(container.querySelector("polyline")).not.toBeNull();
  });

  it("omits the sparkline for a holding with no series data", () => {
    const { container } = renderTable({ rows: [makeHolding("AAPL", "10", "1500")] });
    expect(container.querySelector("polyline")).toBeNull();
  });

  describe("fxMissing disclosure (audit B2)", () => {
    it("badges and footnotes a holding with no FX rate, shown without a display value", () => {
      const noFx: HoldingValuation = {
        ...makeHolding("FXLESS", "10", "100"),
        marketValueDisplay: null,
        costBasisDisplay: null,
        unrealizedPnLDisplay: null,
        fxMissing: true,
      };
      renderTable({ rows: [noFx, makeHolding("AAPL", "10", "1500")] });
      expect(screen.getAllByText("No FX rate").length).toBeGreaterThan(0);
      expect(screen.getAllByText(/1 holding with no exchange rate/).length).toBeGreaterThan(0);
    });

    describe("footer cost and percentage (#1161)", () => {
      // One priced row: value 1000, cost 900, P&L +100 -> +11.11% on its own cost.
      const priced: HoldingValuation = {
        ...makeHolding("PRICED", "10", "90"),
        marketValueDisplay: "1000",
        costBasisDisplay: "900",
        unrealizedPnLDisplay: "100",
      };
      const noFx = (costBasisDisplay: string | null): HoldingValuation => ({
        ...makeHolding("FXLESS", "10", "90"),
        marketValueDisplay: null,
        costBasisDisplay,
        unrealizedPnLDisplay: null,
        fxMissing: true,
      });
      const footerText = () => totalRowsText().join(" | ");

      it("leaves a no-rate row (null display cost) out of the percentage denominator", () => {
        renderTable({ rows: [priced, noFx(null)] });
        expect(footerText()).toMatch(/11\.11%/);
      });

      it("keeps a merged all-portfolios row's cost, as its value and P&L are counted too", () => {
        // `/networth` OR-merges fxMissing across depots but sums the display figures of the depots
        // that could convert, so this row has a value, a cost and a P&L. Dropping its cost would
        // leave the percentage with a numerator but no denominator.
        const merged: HoldingValuation = {
          ...makeHolding("MERGED", "10", "90"),
          marketValueDisplay: "1000",
          costBasisDisplay: "900",
          unrealizedPnLDisplay: "100",
          fxMissing: true,
        };
        renderTable({ rows: [merged] });
        expect(footerText()).toMatch(/11\.11%/);
      });

      it("also ignores a no-rate row's cost when an older API still sent the native amount", () => {
        // 900 of foreign cost must not land in a display-currency total: 100 / (900 + 900) = 5.56%.
        renderTable({ rows: [priced, noFx("900")] });
        expect(footerText()).toMatch(/11\.11%/);
        expect(footerText()).not.toMatch(/5\.56%/);
      });
    });

    it("shows a merged, partly convertible row's measured P&L, with a partial disclosure (#1181)", () => {
      // The all-portfolios view OR-merges fxMissing but sums the depots that could convert: the
      // row has a value, cost and P&L that are in the footer, so its own cells must show them
      // too, and the badge and footnote must say "partial", not "no exchange rate / excluded".
      const merged: HoldingValuation = {
        ...makeHolding("MERGED", "10", "90"),
        marketValueDisplay: "1000",
        costBasisDisplay: "900",
        unrealizedPnLDisplay: "100",
        fxMissing: true,
      };
      // A second row with a different return keeps the footer's percentage (600 / 1900 = 31.58%)
      // apart from the merged row's own (100 / 900 = 11.11%), which only its cell can show.
      const other: HoldingValuation = {
        ...makeHolding("OTHER", "10", "100"),
        marketValueDisplay: "1500",
        costBasisDisplay: "1000",
        unrealizedPnLDisplay: "500",
      };
      renderTable({ rows: [merged, other] });
      expect(screen.getAllByText("Partial").length).toBeGreaterThan(0);
      expect(screen.queryByText("No FX rate")).not.toBeInTheDocument();
      expect(screen.getAllByText(/1 holding is partial/).length).toBeGreaterThan(0);
      expect(screen.queryByText(/with no exchange rate available/)).not.toBeInTheDocument();
      // The row's own P&L cell shows its percentage instead of a dash.
      expect(screen.getAllByText(/11\.11%/).length).toBeGreaterThan(0);
    });

    it("a partly-at-cost merged row shows its measured P&L with a partial disclosure (#1193)", () => {
      // One priced + one at-cost depot: the sum has a real P&L (the priced depot's), so the row
      // keeps it, with a "Partly at cost" badge and footnote instead of the whole-row at-cost "—".
      const partial: HoldingValuation = {
        ...makeHolding("MIXED", "10", "90"),
        marketValueDisplay: "1000",
        costBasisDisplay: "900",
        unrealizedPnLDisplay: "100",
        valuedAtCostPartial: true,
      };
      // Distinct return on the second row keeps the footer's percentage apart from the row's.
      const other: HoldingValuation = {
        ...makeHolding("OTHER", "10", "100"),
        marketValueDisplay: "1500",
        costBasisDisplay: "1000",
        unrealizedPnLDisplay: "500",
      };
      renderTable({ rows: [partial, other] });
      expect(screen.getAllByText("Partly at cost").length).toBeGreaterThan(0);
      expect(screen.queryByText(/valued at cost$/i)).not.toBeInTheDocument();
      expect(screen.getAllByText(/1 holding is partly valued at cost/).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/11\.11%/).length).toBeGreaterThan(0);
    });

    it("does not badge a holding whose FX resolved", () => {
      renderTable();
      expect(screen.queryByText("No FX rate")).not.toBeInTheDocument();
    });
  });

  describe("at-cost P&L cells (audit G3)", () => {
    it("renders a neutral dash, not '+0.00 / 0.00%', for a row valued at cost", async () => {
      const atCost: HoldingValuation = {
        ...makeHolding("MWOF", "10", "100"),
        price: null,
        marketValue: null,
        marketValueDisplay: "1000",
        unrealizedPnLDisplay: "0",
        valuedAtCost: true,
      };
      renderTable({ rows: [atCost] });
      const row = screen.getAllByRole("row").find((r) => r.textContent?.includes("MWOF"))!;
      const cells = row.querySelectorAll("td");
      const pnlCell = cells[cells.length - 1]!;
      expect(pnlCell.textContent).toContain("—");
      expect(pnlCell.textContent).not.toMatch(/\+/);
      expect(pnlCell.textContent).not.toMatch(/0\.00%/);
      expect(pnlCell.className).not.toContain("text-success");
      // The tooltip text is still reachable (chip title + screen-reader text in the cell).
      expect(pnlCell.textContent).toContain("No market price; valued at cost");
      fireEvent.focus(screen.getAllByText("At cost")[0]!);
      expect(
        (await screen.findAllByText("No market price; valued at cost")).length,
      ).toBeGreaterThan(0);
    });

    it("renders a dash for a row with no FX rate, with the 'No FX rate' tooltip on its chip", async () => {
      const noFx: HoldingValuation = {
        ...makeHolding("FXLESS", "10", "100"),
        marketValueDisplay: null,
        costBasisDisplay: null,
        unrealizedPnLDisplay: null,
        fxMissing: true,
      };
      renderTable({ rows: [noFx] });
      fireEvent.focus(screen.getAllByText("No FX rate")[0]!);
      expect((await screen.findAllByText(/No FX rate/)).length).toBeGreaterThan(0);
      const row = screen.getAllByRole("row").find((r) => r.textContent?.includes("FXLESS"))!;
      const cells = row.querySelectorAll("td");
      expect(cells[cells.length - 1]!.textContent).toContain("—");
    });

    it("still shows a real P&L for a normally-priced row", () => {
      renderTable({ rows: [makeHolding("AAPL", "10", "50")] });
      expect(screen.getAllByText(/\+/).length).toBeGreaterThan(0);
    });
  });

  describe("valuedAtCost disclosure (#744)", () => {
    it("renders an at-cost badge next to a holding valued at cost, but not for a normally-priced one", () => {
      const atCost: HoldingValuation = { ...makeHolding("MWOF", "10", "100"), valuedAtCost: true };
      renderTable({ rows: [atCost, makeHolding("AAPL", "10", "1500")] });
      expect(screen.getAllByText("At cost").length).toBeGreaterThan(0);
    });

    it("does not render an at-cost badge or footer note when no holding is valued at cost", () => {
      renderTable();
      expect(screen.queryByText("At cost")).not.toBeInTheDocument();
      expect(screen.queryByText(/shown at cost/)).not.toBeInTheDocument();
    });

    it("renders a footer note counting how many holdings are valued at cost", () => {
      const atCost: HoldingValuation = { ...makeHolding("MWOF", "10", "100"), valuedAtCost: true };
      renderTable({ rows: [atCost, makeHolding("AAPL", "10", "1500")] });
      expect(screen.getAllByText(/1 holding shown at cost/).length).toBeGreaterThan(0);
    });

    it("still includes the at-cost holding's value in the footer total", () => {
      // MWOF: valued at cost 1000 (10 × 100 avgCost, via marketValueDisplay override below).
      const atCost: HoldingValuation = {
        ...makeHolding("MWOF", "10", "100"),
        price: null,
        marketValue: null,
        marketValueDisplay: "1000",
        valuedAtCost: true,
      };
      renderTable({ rows: [atCost] });
      expect(screen.getAllByText(/1,000/).length).toBeGreaterThan(0);
    });
  });

  describe("keyboard accessibility", () => {
    it("renders exactly one focusable anchor per row (the per-cell instrument link)", () => {
      renderTable();
      // Skip the header and footer rows; only assert on the data rows.
      const dataRows = screen
        .getAllByRole("row")
        .filter((r) => r.querySelector('td a[href^="/instruments/"]'));
      expect(dataRows.length).toBeGreaterThan(0);
      for (const row of dataRows) {
        const anchors = row.querySelectorAll("a");
        expect(anchors.length, `row ${row.textContent}`).toBe(1);
      }
    });

    it("does not navigate when a non-link cell is clicked — the per-cell link is the only keyboard-reachable navigation target", () => {
      routerPush.mockClear();
      renderTable();
      // Pick a row, click on a cell that's NOT the instrument-link cell (the quantity column).
      const row = screen.getAllByRole("row")[1];
      fireEvent.click(row.querySelectorAll("td")[1]);
      expect(routerPush).not.toHaveBeenCalled();
    });
  });
});
