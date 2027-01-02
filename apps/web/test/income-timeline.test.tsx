import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => "/income",
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
// A search-params store that follows the real history, as Next's patched history does: the
// group-by switch writes `?group=` with `replaceState` and reads it back from here.
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
vi.mock("next/navigation", async () => {
  const React = await import("react");
  return {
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
const realReplace = window.history.replaceState.bind(window.history);
/** Move the URL to `?search` as back/forward would, and tell the store. */
function setUrl(search: string) {
  realReplace(null, "", `/en/income${search}`);
  notify();
}
// The fixtures are dated 2026 and the timeline expands the current + next year, so pin the
// clock to a 2026 date the cases are written against (the next-year forecast case sets its own).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T12:00:00Z"));
  getIncomeEventsByYear.mockReset();
  setUrl("");
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    realReplace(...args);
    notify();
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const { getIncomeEventsByYear } = vi.hoisted(() => ({ getIncomeEventsByYear: vi.fn() }));
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({ getIncomeEventsByYear }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { IncomeTimeline } from "../src/components/income/income-timeline";
import type { IncomeEventRow } from "../src/components/income/income-events-table";
import type { IncomeScope } from "../src/lib/reports/income";

const bbca2026: IncomeEventRow = {
  instrumentId: "i-bbca",
  symbol: "BBCA",
  name: "Bank Central Asia",
  displayName: null,
  type: "dividend",
  date: "2026-07-15",
  amount: "500000",
  currency: "IDR",
};

const tlkm2026Forecast: IncomeEventRow = {
  instrumentId: "i-tlkm",
  symbol: "TLKM",
  name: "Telkom Indonesia",
  displayName: null,
  type: "dividend",
  date: "2026-08-20",
  amount: "300000",
  currency: "IDR",
  status: "projected",
};

const sap2025: IncomeEventRow = {
  instrumentId: "i-sap",
  symbol: "SAP",
  name: "SAP SE",
  displayName: null,
  type: "dividend",
  date: "2025-03-01",
  amount: "168",
  currency: "EUR",
};

function tree(
  rows: IncomeEventRow[],
  scope: IncomeScope = { kind: "all" },
  olderYears: string[] = [],
) {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      <IncomeTimeline rows={rows} locale="en" olderYears={olderYears} scope={scope} />
    </NextIntlClientProvider>
  );
}
function wrap(
  rows: IncomeEventRow[],
  scope: IncomeScope = { kind: "all" },
  olderYears: string[] = [],
) {
  return render(tree(rows, scope, olderYears));
}

describe("IncomeTimeline year as URL state", () => {
  it("opens on ?year= and follows back/forward URL changes", () => {
    const rows = [bbca2026, sap2025];
    setUrl("?year=2025");
    const { rerender } = wrap(rows);
    // Older years start collapsed — expand the (only) 2025 group header.
    fireEvent.click(screen.getByRole("button", { name: /^2025/ }));
    expect(screen.getAllByText("SAP").length).toBeGreaterThan(0);
    expect(screen.queryByText("BBCA")).toBeNull();

    // Back/forward to a URL with a different year: no remount, URL differs from state.
    act(() => setUrl("?year=2026"));
    rerender(tree(rows));
    expect(screen.getAllByText("BBCA").length).toBeGreaterThan(0);
    expect(screen.queryByText("SAP")).toBeNull();

    // And back to no param => All years.
    act(() => setUrl(""));
    rerender(tree(rows));
    expect(screen.getAllByText("BBCA").length).toBeGreaterThan(0);
    expect(screen.getAllByText("2025").length).toBeGreaterThan(0);
  });
});

describe("IncomeTimeline", () => {
  it("groups rows by year, newest first, under the 'All' chip by default", () => {
    wrap([bbca2026, tlkm2026Forecast, sap2025]);
    // 2025 is collapsed by default — expand it to see its rows
    fireEvent.click(screen.getByText("2025"));
    expect(screen.getAllByText("BBCA").length).toBeGreaterThan(0);
    expect(screen.getAllByText("TLKM").length).toBeGreaterThan(0);
    expect(screen.getAllByText("SAP").length).toBeGreaterThan(0);
    expect(screen.getByText("2026")).toBeInTheDocument();
    expect(screen.getByText("2025")).toBeInTheDocument();
  });

  it("starts next year's forecast group expanded and older years collapsed", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
    try {
      wrap([{ ...tlkm2026Forecast, date: "2027-08-20" }, sap2025]);
      expect(screen.getByRole("button", { name: /^2027/ })).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      expect(screen.getAllByText("TLKM").length).toBeGreaterThan(0);
      expect(screen.getByText(messages.Income.assumptionsBase)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^2025/ })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
      expect(screen.queryByText("SAP")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("animates a year group through the shared collapsible, instant under reduced motion", () => {
    wrap([bbca2026, sap2025]);
    const header = screen.getByRole("button", { name: /^2025/ });
    const root = header.parentElement!.querySelector(".collapsible")!;
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(root).toHaveClass("collapsible");
    expect(root).toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "false");
    expect(screen.queryByText("SAP")).toBeNull();

    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(root).not.toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "true");
    expect(screen.getAllByText("SAP").length).toBeGreaterThan(0);

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    document.documentElement.style.setProperty("--transition-collapsible", "none");
    try {
      fireEvent.click(header);
      expect(header).toHaveAttribute("aria-expanded", "false");
      expect(root).toHaveAttribute("hidden");
      expect(root).toHaveAttribute("data-open", "false");
      expect(screen.queryByText("SAP")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      document.documentElement.style.removeProperty("--transition-collapsible");
    }
  });

  it("filters to received rows only", () => {
    wrap([bbca2026, tlkm2026Forecast]);
    fireEvent.click(screen.getByRole("radio", { name: "Received" }));
    expect(screen.getAllByText("BBCA").length).toBeGreaterThan(0);
    expect(screen.queryByText("TLKM")).toBeNull();
  });

  it("filters to forecast rows only", () => {
    wrap([bbca2026, tlkm2026Forecast]);
    fireEvent.click(screen.getByRole("radio", { name: "Forecast" }));
    expect(screen.getAllByText("TLKM").length).toBeGreaterThan(0);
    expect(screen.queryByText("BBCA")).toBeNull();
  });

  it("narrows rows by search text (symbol match)", () => {
    wrap([bbca2026, sap2025]);
    // 2025 is collapsed — expand it so its rows can be found
    fireEvent.click(screen.getByText("2025"));
    fireEvent.change(screen.getByPlaceholderText("Search income…"), {
      target: { value: "sap" },
    });
    expect(screen.getAllByText("SAP").length).toBeGreaterThan(0);
    expect(screen.queryByText("BBCA")).toBeNull();
  });

  it("narrows rows by search text matching the clean displayName (#480)", () => {
    // MSFT-shaped fixture: raw broker name is unsearchable ("MICROSOFT DL-…"),
    // but the displayName "Microsoft" should make the row findable by plain search.
    const msft: IncomeEventRow = {
      instrumentId: "i-msft",
      symbol: "MSFT",
      name: "MICROSOFT DL- 00000625",
      displayName: "Microsoft",
      type: "dividend",
      date: "2026-05-01",
      amount: "13",
      currency: "USD",
    };
    wrap([bbca2026, msft]);
    fireEvent.change(screen.getByPlaceholderText("Search income…"), {
      target: { value: "microsoft" },
    });
    expect(screen.getAllByText("MSFT").length).toBeGreaterThan(0);
    expect(screen.queryByText("BBCA")).toBeNull();
  });

  it("filters to a single year via the year dropdown", () => {
    wrap([bbca2026, sap2025]);
    // Radix dropdown — opens on keyboard/pointer, not a plain click+query.
    fireEvent.keyDown(screen.getByRole("button", { name: "Year" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "2025" }));
    expect(screen.getAllByText("SAP").length).toBeGreaterThan(0);
    expect(screen.queryByText("BBCA")).toBeNull();
    expect(screen.queryByText("2026")).toBeNull();
  });

  it("does not show a year dropdown when every row falls in the same year", () => {
    wrap([bbca2026, tlkm2026Forecast]);
    expect(screen.queryByRole("button", { name: "Year" })).toBeNull();
  });

  it("shows an empty-filters message when nothing matches", () => {
    wrap([bbca2026]);
    fireEvent.change(screen.getByPlaceholderText("Search income…"), {
      target: { value: "nonexistent" },
    });
    expect(screen.getByText("No payments match your filters.")).toBeInTheDocument();
  });

  it("clears the search query via the clear button", () => {
    wrap([bbca2026, sap2025]);
    // 2025 is collapsed — expand it so its rows are visible after search
    fireEvent.click(screen.getByText("2025"));
    fireEvent.change(screen.getByPlaceholderText("Search income…"), {
      target: { value: "sap" },
    });
    expect(screen.queryByText("BBCA")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getAllByText("BBCA").length).toBeGreaterThan(0);
  });

  it("toggles between date and instrument grouping", () => {
    wrap([bbca2026, tlkm2026Forecast, sap2025]);
    expect(screen.getAllByText("BBCA").length).toBeGreaterThan(0);

    // In date mode, the date column header and per-event date text should be present
    // ("Jul 15", "Aug 20", "Mar 1") — these only appear in non-grouped rows
    expect(screen.getByText("Jul 15")).toBeInTheDocument();

    // Click the "Instrument" toggle button (not the column header)
    const instrumentBtns = screen.getAllByText("Instrument");
    const instrumentBtn = instrumentBtns.find((el) => el.tagName === "BUTTON")!;
    fireEvent.click(instrumentBtn);
    // Group by is URL state, written without a new history entry.
    expect(window.location.search).toBe("?group=instrument");

    // In instrument mode, per-event date text should NOT be visible
    // (child rows are collapsed into group headers)
    expect(screen.queryByText("Jul 15")).not.toBeInTheDocument();

    // Click "Date" toggle to switch back
    const dateBtns = screen.getAllByText("Date");
    const dateBtn = dateBtns.find((el) => el.tagName === "BUTTON")!;
    fireEvent.click(dateBtn);
    expect(window.location.search).toBe("");

    // In date mode, per-event date text is visible again
    expect(screen.getByText("Jul 15")).toBeInTheDocument();
    expect(screen.getAllByText("BBCA").length).toBeGreaterThan(0);
  });
});

describe("IncomeTimeline sticky year headers on resume (#451)", () => {
  it("repaints every blurred header when the page becomes visible again", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb));
    wrap([bbca2026, sap2025]);
    const headers = [/^2026/, /^2025/].map((name) => screen.getByRole("button", { name }));

    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    for (const header of headers) {
      expect(header.className).toContain("backdrop-blur");
      expect(header.style.backdropFilter).toBe("none");
    }

    act(() => frames.forEach((cb) => cb(0)));
    for (const header of headers) expect(header.style.backdropFilter).toBe("");
  });
});

describe("IncomeTimeline older years follow the scope", () => {
  const yearEvent = (
    portfolioId: string | null,
    symbol: string,
    amount: string,
  ): IncomeEventRow => ({
    transactionId: `tx-${symbol}`,
    portfolioId,
    instrumentId: `i-${symbol}`,
    symbol,
    name: symbol,
    displayName: null,
    type: "dividend",
    date: "2024-05-01",
    amount,
    currency: "EUR",
  });

  it("loads a portfolio scope without a holder and drops every other depot's row", async () => {
    getIncomeEventsByYear.mockResolvedValue({
      displayCurrency: "EUR",
      events: [
        yearEvent("p1", "OWN", "100"),
        yearEvent("p2", "OTHER", "900"),
        yearEvent(null, "UNLINKED", "50"),
      ],
    });
    wrap([bbca2026], { kind: "portfolio", portfolioId: "p1" }, ["2024"]);

    fireEvent.click(screen.getByRole("button", { name: /Load 2024/ }));

    expect((await screen.findAllByText("OWN")).length).toBeGreaterThan(0);
    expect(getIncomeEventsByYear).toHaveBeenCalledWith(2024, undefined);
    expect(screen.queryByText("OTHER")).toBeNull();
    expect(screen.queryByText("UNLINKED")).toBeNull();
    // The subtotal sums only the scoped depot's rows.
    const header = screen.getByRole("button", { name: /^2024/ });
    expect(header).toHaveTextContent("€100.00");
    expect(header).not.toHaveTextContent("€1,050.00");
  });

  it("passes the holderId for a holder scope", async () => {
    getIncomeEventsByYear.mockResolvedValue({
      displayCurrency: "EUR",
      events: [yearEvent("p2", "HELD", "40")],
    });
    wrap([bbca2026], { kind: "holder", holderId: "h1" }, ["2024"]);

    fireEvent.click(screen.getByRole("button", { name: /Load 2024/ }));

    expect((await screen.findAllByText("HELD")).length).toBeGreaterThan(0);
    expect(getIncomeEventsByYear).toHaveBeenCalledWith(2024, "h1");
  });

  it("shows an error line after a rejected load and retry loads the year", async () => {
    getIncomeEventsByYear.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({
      displayCurrency: "EUR",
      events: [yearEvent("p1", "RETRIED", "25")],
    });
    wrap([bbca2026], { kind: "all" }, ["2024"]);

    fireEvent.click(screen.getByRole("button", { name: /Load 2024/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load 2024 payments.");
    expect(screen.queryByText("RETRIED")).toBeNull();
    // The bottom "Load {year}" button is not stuck after the failure.
    expect(screen.getByRole("button", { name: /Load 2024/ })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect((await screen.findAllByText("RETRIED")).length).toBeGreaterThan(0);
    expect(getIncomeEventsByYear).toHaveBeenCalledTimes(2);
  });

  it("keeps a failed older year in year order with an earlier loaded year", async () => {
    getIncomeEventsByYear.mockImplementation((year: number) =>
      year === 2023
        ? Promise.resolve({
            displayCurrency: "EUR",
            events: [{ ...yearEvent("p1", "LOADED23", "10"), date: "2023-05-01" }],
          })
        : Promise.reject(new Error("boom")),
    );
    // Open on ?year=2023, load it, then clear the filter and let 2024 fail.
    setUrl("?year=2023");
    wrap([bbca2026], { kind: "all" }, ["2024", "2023"]);
    fireEvent.click(screen.getByRole("button", { name: /^2023/ }));
    expect((await screen.findAllByText("LOADED23")).length).toBeGreaterThan(0);

    act(() => setUrl(""));
    fireEvent.click(screen.getByRole("button", { name: /Load 2024/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load 2024 payments.");

    const yearOrder = screen
      .getAllByRole("button")
      .map((b) => b.textContent?.match(/^(20\d\d)/)?.[1])
      .filter(Boolean);
    expect(yearOrder).toEqual(["2026", "2024", "2023"]);
  });
});
