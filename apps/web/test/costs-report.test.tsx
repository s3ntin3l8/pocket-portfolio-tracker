import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { choose, openPicker } from "./picker-helpers";
import { NextIntlClientProvider } from "next-intl";
import type { FeesReport, Transaction } from "@portfolio/api-client";
import messages from "../messages/en.json";
import { sampleReport, totals } from "./costs-fixtures";

// A search-params store that follows the real history, as Next's patched history does.
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
vi.mock("next/navigation", async (importOriginal) => {
  const React = await import("react");
  return {
    ...(await importOriginal<typeof import("next/navigation")>()),
    usePathname: () => window.location.pathname,
    useSearchParams: () => {
      const search = React.useSyncExternalStore(
        (cb: () => void) => {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
        () => window.location.search,
      );
      return new URLSearchParams(search);
    },
  };
});

const replace = vi.fn();
vi.mock("@/i18n/navigation", async () => {
  const React = await import("react");
  return {
    useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
    usePathname: () => "/reports/costs",
    Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
      React.createElement("a", { href, ...rest }, children),
  };
});

import { CostsReport, type CostsDepot } from "../src/components/reports/costs/costs-report";
import { CostsExport, CostsYearSelect } from "../src/components/reports/costs/costs-controls";

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);

beforeEach(() => {
  realReplace(null, "", "/en/reports/costs");
  vi.spyOn(window.history, "pushState").mockImplementation((...args) => {
    realPush(...args);
    notify();
  });
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    realReplace(...args);
    notify();
  });
  replace.mockClear();
});
afterEach(() => vi.restoreAllMocks());

const depots: CostsDepot[] = [
  { id: "p1", name: "Broker One", accountHolderId: "h1", country: "DE" },
  { id: "p2", name: "Gold Dealer", accountHolderId: "h1", country: "ID" },
  { id: "p3", name: "Savings Account", accountHolderId: "h1", country: "DE" },
];

const report = (): FeesReport => {
  const r = sampleReport();
  r.year = 2026;
  r.byPortfolio = [
    { portfolioId: "p3", ...totals({}) },
    { portfolioId: "p1", ...totals({ order: "4.05", total: "4.05" }) },
    { portfolioId: "p2", ...totals({ financing: "6", total: "6" }) },
  ];
  r.byCurrency = [
    { currency: "EUR", ...totals({ order: "4.05", total: "4.05" }), fxMissing: false },
    { currency: "CAD", ...totals({ order: "2", total: "2" }), fxMissing: true },
  ];
  r.fxMissingCurrencies = ["CAD"];
  r.byInstrument = [
    ...Array.from({ length: 12 }, (_, i) => ({
      instrumentId: `i${i}`,
      ...totals({ order: String(20 - i), total: String(20 - i) }),
    })),
    { instrumentId: null, ...totals({ account: "3", total: "3" }) },
  ];
  return r;
};

const instruments = Object.fromEntries(
  Array.from({ length: 12 }, (_, i) => [`i${i}`, { symbol: `SYM${i}`, name: `Instrument ${i}` }]),
);

const row = (i: number, o: Partial<Transaction> = {}): Transaction =>
  ({
    id: `t${i}`,
    portfolioId: "p1",
    instrumentId: "i0",
    type: "sell",
    quantity: "3",
    price: "104.2",
    fees: "1",
    tax: null,
    currency: "EUR",
    executedAt: `2026-${String(12 - (i % 12)).padStart(2, "0")}-01T10:00:00.000Z`,
    source: "ibkr",
    status: "normal",
    feeKind: "order",
    instrument: { symbol: "SYM0", name: "Instrument 0", displayName: null },
    sources: [],
    hasDocument: false,
    hasFullTaxDetail: false,
    ...o,
  }) as unknown as Transaction;

const rows = [
  row(0, {
    type: "fee",
    instrumentId: null,
    instrument: null,
    price: "3",
    fees: "0",
    feeKind: "account",
    currency: "USD",
  }),
  row(1, { currency: "CAD" }),
  ...Array.from({ length: 10 }, (_, i) => row(i + 2)),
];

function renderReport(props: Partial<React.ComponentProps<typeof CostsReport>> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <CostsReport
        report={report()}
        rows={rows}
        rowsTotal={rows.length}
        scopeDepots={depots}
        depots={depots}
        instruments={instruments}
        year={2026}
        currentYear={2026}
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

describe("CostsReport", () => {
  it("leads with this year's costs and names the lifetime figures", () => {
    renderReport();
    const strip = screen.getByRole("region", { name: "Costs at a glance" });
    expect(within(strip).getByText("€10.05")).toBeTruthy();
    expect(within(strip).getByText("€62.07")).toBeTruthy();
    expect(within(strip).getByText("since 2025")).toBeTruthy();
    expect(within(strip).getByText("3.75%")).toBeTruthy();
    expect(within(strip).getByText("Financing")).toBeTruthy();
    expect(within(strip).getByText("€30.00 lifetime, 48.33%")).toBeTruthy();
    expect(within(strip).getByText("€0.00 bought · €108.00 sold")).toBeTruthy();
  });

  it("draws the per-year chart in neutral steps with an accessible table", () => {
    renderReport();
    const chart = screen.getByTestId("costs-per-year-chart");
    // No gain/loss colours anywhere in the chart.
    expect(chart.innerHTML).not.toMatch(/bg-(success|danger|loss|gain)/);
    const table = screen.getByRole("table", { name: "Costs per year" });
    expect(within(table).getByRole("rowheader", { name: "2026*" })).toBeTruthy();
    // 2024 traded nothing: its share is "—".
    const r2024 = within(table).getByRole("rowheader", { name: "2024" }).closest("tr")!;
    expect(r2024.textContent).toContain("—");
  });

  it("lists every depot, a zero one as nothing paid, largest first", () => {
    renderReport();
    const list = screen.getByTestId("costs-by-depot");
    const items = within(list).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining("Gold Dealer"),
      expect.stringContaining("Broker One"),
      expect.stringContaining("nothing paid"),
    ]);
  });

  it("keeps currencies unconverted and flags one without a rate", () => {
    renderReport();
    const list = screen.getByTestId("costs-by-currency");
    expect(within(list).getByText("CA$2.00")).toBeTruthy();
    expect(within(list).getByText("no rate")).toBeTruthy();
    expect(screen.getByText("Not in the totals: no exchange rate for CAD.")).toBeTruthy();
    expect(screen.getAllByRole("status")[0]!.textContent).toContain("CAD");
  });

  it("shows the top 10 instruments and the rest in the overlay", () => {
    renderReport();
    const list = screen.getByTestId("costs-by-instrument");
    // The top 10, then the no-instrument row (account fees) pinned last.
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(11);
    expect(items.at(-1)!.textContent).toContain("No instrument");
    expect(screen.getByText(/top 10 of 12/)).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Show all 12" }));
    expect(window.location.search).toBe("?all=instruments");
    const all = screen.getByTestId("costs-all-instruments");
    expect(within(all).getAllByRole("listitem")).toHaveLength(13);
    expect(within(all).getByText("No instrument")).toBeTruthy();
    expect(screen.getByText("2026 · all 12 instruments, then account fees")).toBeTruthy();
  });

  it("lists the costs inside the side column", () => {
    renderReport();
    expect(
      screen.getByText("Fund ongoing charges (TER), taken out of the fund's price"),
    ).toBeTruthy();
    expect(screen.getByText("Tax is not a cost here: it is on Tax.")).toBeTruthy();
  });

  it("shows the latest 8 rows, then 20 more, each opening the transaction overlay", () => {
    renderReport();
    const ledger = screen.getByTestId("costs-ledger");
    expect(within(ledger).getAllByRole("listitem")).toHaveLength(8);
    expect(screen.getByTestId("costs-ledger-summary").textContent).toBe(
      "2026 · the latest 8 of 12 transactions that carried a fee",
    );
    fireEvent.click(screen.getByRole("button", { name: "Show 4 more" }));
    expect(within(ledger).getAllByRole("listitem")).toHaveLength(12);
    expect(screen.getByTestId("costs-ledger-summary").textContent).toBe(
      "2026 · 12 transactions that carried a fee",
    );
    // A fee row costs its price, in its own currency.
    const feeRow = ledger.querySelector('[data-cost-row="t0"]')!;
    expect(feeRow.textContent).toContain("$3.00");
    expect(feeRow.textContent).toContain("Account fees");

    fireEvent.click(ledger.querySelector('[data-cost-row="t1"]')!);
    expect(window.location.search).toBe("?tx=t1");
    const detail = screen.getByTestId("cost-detail");
    expect(detail.textContent).toContain("Counted as an order fee");
    expect(detail.textContent).toContain("CA$1.00");
    expect(detail.textContent).toContain("Interactive Brokers");
    expect(screen.getByRole("link", { name: "Open in Activity" }).getAttribute("href")).toBe(
      "/transactions?tx=t1",
    );
  });

  it("says when the rows could not be loaded, or there were none", () => {
    const { unmount } = renderReport({ rows: null });
    expect(screen.getByText(/The transactions could not be loaded/)).toBeTruthy();
    unmount();
    renderReport({ rows: [], rowsTotal: 0, year: null });
    expect(screen.getByText("No transaction has carried a fee yet.")).toBeTruthy();
  });
});

describe("Costs controls", () => {
  it("switches the year through the URL, this year being the default", () => {
    const ui = (value: number | null) => (
      <NextIntlClientProvider locale="en" messages={messages}>
        <CostsYearSelect value={value} years={[2024, 2025, 2026]} currentYear={2026} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(ui(2026));
    openPicker("Year");
    expect(screen.getAllByRole("menuitemradio").map((o) => o.textContent)).toEqual([
      "2026",
      "2025",
      "2024",
      "All years",
    ]);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "All years" }));
    expect(replace).toHaveBeenCalledWith("/reports/costs?year=all", { scroll: false });
    // The page re-renders with the new year; picking this year again is then a change.
    rerender(ui(null));
    choose("Year", "2026");
    expect(replace).toHaveBeenLastCalledWith("/reports/costs", { scroll: false });
  });

  it("exports the rows and the years as CSV", () => {
    const createObjectURL = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <CostsExport
          report={report()}
          rows={rows}
          rowsTotal={rows.length}
          depotNames={{ p1: "Broker One" }}
          year={2026}
        />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
