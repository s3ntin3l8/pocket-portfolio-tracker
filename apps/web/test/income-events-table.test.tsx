import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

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

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);
beforeEach(() => {
  realReplace(null, "", "/en/income");
  vi.spyOn(window.history, "pushState").mockImplementation((...args) => {
    realPush(...args);
    notify();
  });
});
afterEach(() => vi.restoreAllMocks());

import {
  IncomeEventsTable,
  type IncomeEventRow,
} from "../src/components/income/income-events-table";

const HISTORICAL: IncomeEventRow = {
  transactionId: "tx1",
  portfolioId: "p1",
  instrumentId: "i1",
  symbol: "BBCA",
  name: "Bank Central Asia",
  displayName: null,
  type: "dividend",
  date: "2025-07-15",
  amount: "500000",
  currency: "IDR",
};

const UPCOMING: IncomeEventRow = {
  instrumentId: "i2",
  symbol: "TLKM",
  name: "Telkom Indonesia",
  displayName: null,
  type: "dividend",
  date: "2026-08-20",
  amount: "300000",
  currency: "IDR",
  status: "projected",
};

function wrap(ui: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("IncomeEventsTable", () => {
  // The timeline renders both a desktop grid row and a mobile flex row (CSS hides one);
  // in jsdom both are in the DOM, so symbols appear more than once → use *AllByText.
  it("renders the instrument and its type for historical events", () => {
    wrap(<IncomeEventsTable rows={[HISTORICAL]} />);
    expect(screen.getAllByText("BBCA").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Dividend").length).toBeGreaterThan(0);
    // No forecast markers on a received row.
    expect(screen.queryByText("est.")).not.toBeInTheDocument();
  });

  it("marks forecast payments with an est. tag and a muted amount, not by dimming the row", () => {
    const { container } = wrap(<IncomeEventsTable rows={[UPCOMING]} />);
    expect(screen.getAllByText("TLKM").length).toBeGreaterThan(0);
    // Forecast is conveyed by the "est." micro-tag (no separate status pill).
    expect(screen.getAllByText("est.").length).toBeGreaterThan(0);
    // A dimmed row put its muted text under the contrast floor; nothing is dimmed.
    const dimmed = Array.from(container.querySelectorAll<HTMLElement>("[style]")).some(
      (el) => el.style.opacity !== "",
    );
    expect(dimmed).toBe(false);
  });

  it("renders mixed historical and upcoming rows", () => {
    wrap(<IncomeEventsTable rows={[HISTORICAL, UPCOMING]} />);
    expect(screen.getAllByText("BBCA").length).toBeGreaterThan(0);
    expect(screen.getAllByText("TLKM").length).toBeGreaterThan(0);
    expect(screen.getAllByText("est.").length).toBeGreaterThan(0);
  });

  it("does not dim historical rows", () => {
    const { container } = wrap(<IncomeEventsTable rows={[HISTORICAL]} />);
    const dimmed = Array.from(container.querySelectorAll<HTMLElement>("[style]")).some(
      (el) => el.style.opacity === "0.78",
    );
    expect(dimmed).toBe(false);
  });

  it("a received row opens its payment in the report overlay (?pay=<transaction id>)", () => {
    const { container } = wrap(<IncomeEventsTable rows={[HISTORICAL]} />);
    const row = container.querySelector('[role="button"]');
    expect(row).not.toBeNull();
    fireEvent.click(row!);
    expect(window.location.search).toBe("?pay=tx1");
  });

  it("a forecast row opens its upcoming payment (?pay=c-<instrument>-<date>) from the keyboard", () => {
    const { container } = wrap(<IncomeEventsTable rows={[UPCOMING]} />);
    const row = container.querySelector('[role="button"]');
    expect(row).not.toBeNull();
    fireEvent.keyDown(row!, { key: "Enter" });
    expect(window.location.search).toBe("?pay=c-i2-2026-08-20");
  });

  it("a received row without a transaction is not clickable", () => {
    const { container } = wrap(
      <IncomeEventsTable rows={[{ ...HISTORICAL, transactionId: null }]} />,
    );
    expect(container.querySelector('[role="button"]')).toBeNull();
  });
});

describe("IncomeEventsTable — groupByInstrument", () => {
  const rows: IncomeEventRow[] = [
    { ...HISTORICAL, instrumentId: "i1", symbol: "BBCA" },
    {
      instrumentId: "i1",
      symbol: "BBCA",
      name: "Bank Central Asia",
      displayName: null,
      type: "dividend",
      date: "2025-01-20",
      amount: "250000",
      currency: "IDR",
    },
    { ...UPCOMING, instrumentId: "i2", symbol: "TLKM" },
  ];

  it("renders one group header per instrument", () => {
    wrap(<IncomeEventsTable rows={rows} groupByInstrument />);
    const buttons = screen.getAllByRole("button");
    expect(buttons.length).toBe(2);
  });

  it("does not show child-row content when collapsed", () => {
    wrap(<IncomeEventsTable rows={rows} groupByInstrument />);
    // When collapsed, only group headers should be visible, not child-row content
    // like date text or type labels for individual rows
    expect(screen.queryByText("Jul 15")).not.toBeInTheDocument();
    expect(screen.queryByText("Jan 20")).not.toBeInTheDocument();
    expect(screen.queryByText("Aug 20")).not.toBeInTheDocument();
  });

  it("expands to show child rows on click", () => {
    wrap(<IncomeEventsTable rows={rows} groupByInstrument />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[0]);
    const allBbca = screen.getAllByText("BBCA");
    expect(allBbca.length).toBeGreaterThanOrEqual(3);
  });

  it("animates the group rows through the shared collapsible, instant under reduced motion", () => {
    wrap(<IncomeEventsTable rows={rows} groupByInstrument />);
    const button = screen.getByRole("button", { name: /BBCA/ });
    expect(button).toHaveAttribute("aria-expanded", "false");
    const root = document.getElementById(button.getAttribute("aria-controls")!)!;
    expect(root).toHaveClass("collapsible");
    expect(root).toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "false");
    expect(screen.queryByText("Jan 20")).toBeNull();

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(root).not.toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "true");
    expect(screen.getByText("Jan 20")).toBeInTheDocument();

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    document.documentElement.style.setProperty("--transition-collapsible", "none");
    try {
      fireEvent.click(button);
      expect(button).toHaveAttribute("aria-expanded", "false");
      expect(root).toHaveAttribute("hidden");
      expect(root).toHaveAttribute("data-open", "false");
      expect(screen.queryByText("Jan 20")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      document.documentElement.style.removeProperty("--transition-collapsible");
    }
  });

  it("shows total amount in the group header", () => {
    wrap(<IncomeEventsTable rows={rows} groupByInstrument />);
    expect(screen.getAllByText(/750,000/).length).toBeGreaterThan(0);
  });
});
