import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import {
  ActivitySummary,
  activitySummaryModel,
  mixShares,
  type SummaryBreakdown,
  type SummarySources,
} from "../src/components/transactions-table/summary";

const t = (key: string) => `t:${key}`;

const row = (label: string, amount: number, pct = 100) => ({
  label,
  value: `€${amount}`,
  amount,
  pct,
});

const SOURCES: SummarySources = {
  allBanner: {
    currency: "EUR",
    tiles: [
      { label: "Invested", value: "€600.00", sub: "All time", tone: "neutral" },
      { label: "Proceeds", value: "€300.00", sub: "All time", tone: "neutral" },
      { label: "Income", value: "€100.00", sub: "", tone: "neutral", basis: "net of tax" },
    ],
    mix: [row("Buys", 600), row("Sells", 300), row("Income", 100)],
  },
  incomeBanner: {
    currency: "EUR",
    ytd: "€100.00",
    trendLabel: "+10.00% vs last year",
    trendTone: "up",
    projected: "€120.00",
    projectedNote: "≈ €10.00/mo",
    bySource: [row("Dividends", 80), row("Coupons", 20, 25)],
  },
  tradeBanner: {
    currency: "EUR",
    total: "€600.00",
    count: 3,
    avg: "€200.00",
    bySymbol: [row("VWCE", 400), row("BBCA", 200, 50)],
  },
};

describe("mixShares", () => {
  it("is each row's share of the positive total", () => {
    expect(mixShares([{ amount: 600 }, { amount: 300 }, { amount: 100 }])).toEqual([0.6, 0.3, 0.1]);
  });

  it("gives a negative or non-finite amount (net tax refunds) no share", () => {
    expect(mixShares([{ amount: 100 }, { amount: -50 }, { amount: Number.NaN }])).toEqual([
      1, 0, 0,
    ]);
  });

  it("is all zero when nothing is positive", () => {
    expect(mixShares([{ amount: 0 }, { amount: -1 }])).toEqual([0, 0]);
  });
});

describe("activitySummaryModel", () => {
  it("shows the three totals and the cash-flow mix without a type filter", () => {
    const m = activitySummaryModel("all", SOURCES, t);
    expect(m.figures.map((f) => f.label)).toEqual(["Invested", "Proceeds", "Income"]);
    // An empty note is dropped, the basis is kept.
    expect(m.figures[2]).toMatchObject({ sub: undefined, basis: "net of tax" });
    expect(m.breakdown).toMatchObject({ kind: "mix", label: "t:cashFlowMix" });
    expect(m.breakdown!.rows.map((r) => r.amount)).toEqual([600, 300, 100]);
  });

  it("shows only the income figures and the by-source list under ?type=income", () => {
    const m = activitySummaryModel("income", SOURCES, t);
    expect(m.figures.map((f) => f.label)).toEqual(["t:incomeYtd", "t:projected12mo"]);
    expect(m.figures[0]).toMatchObject({ value: "€100.00", tone: "up" });
    expect(m.breakdown).toMatchObject({ kind: "list", label: "t:bySource" });
  });

  it("heads income mode with the server total, its period and basis, when there is one", () => {
    const m = activitySummaryModel(
      "income",
      {
        ...SOURCES,
        incomeBanner: {
          ...SOURCES.incomeBanner!,
          headline: { label: "All time", value: "€900.00", basis: "net of tax" },
        },
      },
      t,
    );
    expect(m.figures[0]).toEqual({
      label: "t:income",
      value: "€900.00",
      sub: "All time",
      basis: "net of tax",
    });
  });

  it("names buys and sells by their own totals, never the other filter's zero", () => {
    const buy = activitySummaryModel("buy", SOURCES, t);
    expect(buy.figures.map((f) => f.label)).toEqual(["t:invested", "t:averageOrder"]);
    expect(buy.figures[1].sub).toBe("t:capitalDeployed");
    expect(buy.breakdown!.label).toBe("t:mostBought");

    const sell = activitySummaryModel("sell", SOURCES, t);
    expect(sell.figures.map((f) => f.label)).toEqual(["t:proceeds", "t:averageOrder"]);
    expect(sell.figures[1].sub).toBe("t:capitalReturned");
    expect(sell.breakdown!.label).toBe("t:mostSold");
  });

  it("is empty when the mode has no data, and drops an empty breakdown", () => {
    const none: SummarySources = { allBanner: null, incomeBanner: null, tradeBanner: null };
    for (const mode of ["all", "income", "buy", "sell"] as const) {
      expect(activitySummaryModel(mode, none, t)).toEqual({ figures: [], breakdown: null });
    }
    const noMix = activitySummaryModel(
      "all",
      { ...SOURCES, allBanner: { ...SOURCES.allBanner!, mix: [] } },
      t,
    );
    expect(noMix.breakdown).toBeNull();
    const noSymbols = activitySummaryModel(
      "buy",
      { ...SOURCES, tradeBanner: { ...SOURCES.tradeBanner!, bySymbol: [] } },
      t,
    );
    expect(noSymbols.breakdown).toBeNull();
  });
});

describe("ActivitySummary", () => {
  const model = activitySummaryModel("all", SOURCES, t);

  it("renders nothing without figures or a breakdown", () => {
    const { container } = render(
      <ActivitySummary figures={[]} breakdown={null} locale="en" toggleLabel="Summary" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders the boxes with exact amounts and the mix as unsigned shares", () => {
    render(
      <ActivitySummary
        figures={model.figures}
        breakdown={model.breakdown}
        locale="en"
        toggleLabel="Summary"
      />,
    );
    const region = screen.getByRole("region", { name: "Summary" });
    expect(within(region).getAllByText("€600.00").length).toBeGreaterThan(0);
    // Shares of the total, never signed like a gain.
    expect(within(region).getAllByText("60.00%").length).toBeGreaterThan(0);
    expect(region.textContent).not.toContain("+60.00%");
    expect(within(region).getAllByText("net of tax").length).toBeGreaterThan(0);
  });

  it("collapses the phone strip by default and expands it on demand", () => {
    render(
      <ActivitySummary
        figures={model.figures}
        breakdown={model.breakdown}
        locale="en"
        toggleLabel="Summary"
      />,
    );
    const toggle = screen.getByRole("button", { expanded: false });
    const details = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(details).toHaveClass("collapsible");
    expect(details).toHaveAttribute("data-open", "false");
    expect(details.hidden).toBe(true);
    expect(within(details).queryByText("t:cashFlowMix")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(details.hidden).toBe(false);
    expect(details).toHaveAttribute("data-open", "true");
    expect(within(details).getByText("t:cashFlowMix")).toBeInTheDocument();

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    document.documentElement.style.setProperty("--transition-collapsible", "none");
    try {
      fireEvent.click(toggle);
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(details.hidden).toBe(true);
      expect(details).toHaveAttribute("data-open", "false");
      expect(within(details).queryByText("t:cashFlowMix")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      document.documentElement.style.removeProperty("--transition-collapsible");
    }
  });

  it("is one box on desktop: the figures in a row, the breakdown beside them", () => {
    render(
      <ActivitySummary
        figures={model.figures}
        breakdown={model.breakdown}
        locale="en"
        toggleLabel="Summary"
      />,
    );
    const box = screen.getByTestId("activity-summary-box");
    // Not a row of identical stat cards: a single box holds every figure and the mix.
    expect(box.className).toContain("rounded-box");
    expect(box.querySelectorAll(".rounded-box")).toHaveLength(0);
    const figures = box.firstElementChild!;
    expect(figures.className).toContain("grid-cols-3");
    expect(figures.children).toHaveLength(3);
    // Below the figures, beside them from 1152px.
    expect(box.className).toContain("@6xl:flex-row");
    const breakdown = within(box).getByTestId("activity-summary-breakdown");
    expect(breakdown.className).toContain("@6xl:w-[22rem]");
  });

  it("fills the box with three figures when there is no breakdown (no empty track)", () => {
    render(
      <ActivitySummary
        figures={model.figures}
        breakdown={null}
        locale="en"
        toggleLabel="Summary"
      />,
    );
    const box = screen.getByTestId("activity-summary-box");
    expect(within(box).queryByTestId("activity-summary-breakdown")).toBeNull();
    expect(box.children).toHaveLength(1);
    const figures = box.firstElementChild!;
    expect(figures.className).toContain("grid-cols-3");
    expect(figures.className).toContain("flex-1");
  });

  it("lays out two and one figures in as many columns", () => {
    const { rerender } = render(
      <ActivitySummary
        figures={model.figures.slice(0, 2)}
        breakdown={null}
        locale="en"
        toggleLabel="Summary"
      />,
    );
    expect(screen.getByTestId("activity-summary-box").firstElementChild!.className).toContain(
      "grid-cols-2",
    );
    rerender(
      <ActivitySummary
        figures={model.figures.slice(0, 1)}
        breakdown={null}
        locale="en"
        toggleLabel="Summary"
      />,
    );
    expect(screen.getByTestId("activity-summary-box").firstElementChild!.className).toContain(
      "grid-cols-1",
    );
  });

  it("draws a list breakdown with a bar per row instead of shares", () => {
    const breakdown: SummaryBreakdown = {
      kind: "list",
      label: "Most bought",
      rows: [row("VWCE", 400), row("BBCA", 200, 50)],
    };
    const { container } = render(
      <ActivitySummary
        figures={[{ label: "Invested", value: "€600.00" }]}
        breakdown={breakdown}
        locale="en"
        toggleLabel="Summary"
      />,
    );
    expect(container.textContent).not.toContain("%");
    const bars = [...container.querySelectorAll<HTMLElement>("[style*='width']")];
    expect(bars.map((b) => b.style.width)).toContain("50%");
  });
});
