import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type {
  ContributionStats,
  DetectedPlan,
  GainSummary,
  PerformancePoint,
  SparplanStats,
} from "@portfolio/api-client";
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
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/savings",
}));
vi.mock("recharts", async () => {
  const actual = await vi.importActual<typeof import("recharts")>("recharts");
  const react = await import("react");
  return {
    ...actual,
    ResponsiveContainer: ({
      children,
    }: {
      children: React.ReactElement<{ width?: number; height?: number }>;
    }) => react.cloneElement(children, { width: 640, height: 320 }),
  };
});

import { SavingsChart, buildSavingsRows } from "../src/components/charts/savings-chart";
import { SavingsReport } from "../src/components/reports/savings/savings-report";
import { projectScenarios, Y_HEADROOM } from "../src/lib/reports/savings";

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);

beforeEach(() => {
  realReplace(null, "", "/en/savings");
  vi.spyOn(window.history, "pushState").mockImplementation((...args) => {
    realPush(...args);
    notify();
  });
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    realReplace(...args);
    notify();
  });
});
afterEach(() => vi.restoreAllMocks());

const wrap = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    {ui}
  </NextIntlClientProvider>
);

const dailySeries = [
  { date: "2021-01-04", contributed: "1000" },
  { date: "2023-01-02", contributed: "1000" },
  { date: "2025-01-02", contributed: "1000" },
];
const valueHistory: PerformancePoint[] = [
  { date: "2021-01-04", netWorth: "1000" },
  { date: "2022-01-03", netWorth: "1080" },
  { date: "2023-01-02", netWorth: "2150" },
  { date: "2024-01-02", netWorth: "2300" },
  { date: "2025-01-02", netWorth: "3500" },
  { date: "2026-12-01", netWorth: "3600" },
];

const contributions: ContributionStats = {
  displayCurrency: "EUR",
  totalContributed: "3000",
  totalWithdrawn: "0",
  netContributed: "3000",
  monthsElapsed: 72,
  monthsActive: 3,
  monthlyAverage: "41.67",
  series: [
    { month: "2021-01", contributed: "1000" },
    { month: "2023-01", contributed: "1000" },
    { month: "2025-01", contributed: "1000" },
  ],
  dailySeries,
  currentValue: "3600",
  simpleGainPct: 0.2,
  totalReturnPct: 0.25,
  xirr: 0.05,
  seedAnnualReturn: "0.07",
  birthYear: null,
  portfolioType: "standard",
  retirementAge: null,
  asOf: "2026-12-01",
};

const gain: GainSummary = {
  displayCurrency: "EUR",
  boundary: "outside",
  value: "3600",
  costOfOpen: "3000",
  netContributed: "3000",
  unrealized: "600",
  realized: "0",
  income: "0",
};

const plan = (id: string, over: Partial<DetectedPlan> = {}): DetectedPlan => ({
  instrumentId: id,
  symbol: id.toUpperCase(),
  name: `Fund ${id.toUpperCase()}`,
  currency: "EUR",
  cadenceMonths: 1,
  currentAmount: "100",
  currentAmountDisplay: "100",
  status: "active",
  firstExecution: "2023-01-02",
  lastExecution: "2026-11-28",
  executionCount: 47,
  source: "tagged",
  levels: [],
  ...over,
});

const sparplan = (plans: DetectedPlan[]): SparplanStats => ({
  displayCurrency: "EUR",
  plans,
  activeMonthlyTotalDisplay: String(
    plans
      .filter((p) => p.status === "active")
      .reduce((n, p) => n + Number(p.currentAmountDisplay), 0),
  ),
  activePlanCount: plans.filter((p) => p.status === "active").length,
});

function renderReport(overrides: Partial<Parameters<typeof SavingsReport>[0]> = {}) {
  return render(
    wrap(
      <SavingsReport
        contributions={contributions}
        valueHistory={valueHistory}
        gain={gain}
        perYear={[
          { year: 2025, ytd: false, netContributed: 1000 },
          { year: 2026, ytd: true, netContributed: 0 },
        ]}
        depots={[
          { id: "d1", name: "Broker One", netContributed: 2000, currency: "EUR" },
          { id: "d2", name: "Broker Two", netContributed: null, currency: null },
        ]}
        planGroups={[
          {
            depotId: "d1",
            name: "Broker One",
            data: sparplan([plan("vwce"), plan("tlkm", { status: "stopped" })]),
          },
          { depotId: "d2", name: "Broker Two", data: sparplan([plan("eunl")]) },
        ]}
        allDepots={[]}
        scopeMonthly="200"
        singleDepot={false}
        cash={{
          displayCurrency: "EUR",
          rows: [
            {
              depotId: "d1",
              name: "Broker One",
              currency: "EUR",
              amount: "250",
              cashCounted: false,
            },
          ],
        }}
        currentYear={2026}
        {...overrides}
      />,
    ),
  );
}

describe("buildSavingsRows", () => {
  const history = valueHistory.map((p, i) => ({
    date: p.date,
    value: Number(p.netWorth),
    contributed: [1000, 1000, 2000, 2000, 3000, 3000][i]!,
  }));
  const label = (d: Date) => d.toISOString().slice(0, 7);

  it("spans history over the whole width without a projection", () => {
    const { rows, share } = buildSavingsRows({
      history,
      projection: null,
      monthLabel: label,
      dayLabel: label,
    });
    expect(share).toBe(1);
    expect(rows).toHaveLength(history.length);
    expect(rows[0]!.x).toBe(0);
    expect(rows.at(-1)!.x).toBe(1);
  });

  it("keeps history at 40% and lays the projection out to the right of Today", () => {
    const projection = projectScenarios({
      presentValue: "3600",
      netContributed: "3000",
      monthly: 100,
      ratePct: 7,
      years: 25,
    });
    const { rows, share, ticks } = buildSavingsRows({
      history,
      projection,
      monthLabel: label,
      dayLabel: label,
    });
    expect(share).toBe(0.4);
    expect(rows).toHaveLength(history.length + 300);
    // The Today row joins history and projection.
    const today = rows[history.length - 1]!;
    expect(today.x).toBeCloseTo(0.4, 9);
    expect(today.value).toBe(3600);
    expect(today.expected).toBe(3600);
    expect(rows.at(-1)!.x).toBeCloseTo(1, 9);
    expect(rows.at(-1)!.projected).toBe(true);
    // History years, then projection years every 5 (25-year horizon).
    const years = ticks.map((t) => t.year);
    expect(years.slice(0, 6)).toEqual([2021, 2022, 2023, 2024, 2025, 2026]);
    expect(years.slice(6)).toEqual([2030, 2035, 2040, 2045, 2050]);
  });
});

describe("SavingsChart", () => {
  it("caps the scale at the expected end; the optimistic edge is clipped", () => {
    const projection = projectScenarios({
      presentValue: "3600",
      netContributed: "3000",
      monthly: 100,
      ratePct: 7,
      years: 25,
    });
    render(
      wrap(
        <SavingsChart
          dailySeries={dailySeries}
          valueHistory={valueHistory}
          projection={projection}
          currency="EUR"
        />,
      ),
    );
    const chart = screen.getByTestId("savings-chart");
    expect(chart).toHaveAttribute("data-projection", "on");
    const yMax = Number(chart.getAttribute("data-ymax"));
    expect(yMax).toBe(Math.round(projection.end.expected * Y_HEADROOM));
    expect(projection.end.optimistic).toBeGreaterThan(yMax);
    // The range stays readable in the end labels.
    const labels = screen.getByTestId("savings-end-labels");
    expect(labels.textContent).toContain("expected");
    expect(labels.textContent).toContain("contributed");
    expect(labels.textContent).toContain("–");
  });

  it("follows history without a projection", () => {
    render(
      wrap(
        <SavingsChart
          dailySeries={dailySeries}
          valueHistory={valueHistory}
          projection={null}
          currency="EUR"
        />,
      ),
    );
    const chart = screen.getByTestId("savings-chart");
    expect(chart).toHaveAttribute("data-projection", "off");
    expect(Number(chart.getAttribute("data-ymax"))).toBe(Math.round(3600 * Y_HEADROOM));
    expect(screen.queryByTestId("savings-end-labels")).toBeNull();
  });
});

describe("SavingsReport", () => {
  it("draws the strip with the gain on its basis", () => {
    renderReport();
    const strip = screen.getByRole("region", { name: "Savings at a glance" });
    expect(within(strip).getByText("Net contributed")).toBeInTheDocument();
    expect(within(strip).getAllByText("vs net contributed").length).toBeGreaterThan(0);
    expect(within(strip).getByText("+€600.00")).toBeInTheDocument();
  });

  it("gives a long gain its own phone row; a short one stays two across", () => {
    const gainFigure = () => {
      const strip = screen.getByRole("region", { name: "Savings at a glance" });
      return within(strip).getByText("Gain").closest("[data-slot=report-strip-figure]")!;
    };
    const first = renderReport();
    expect(gainFigure().className).not.toContain("max-tab:col-span-full");
    first.unmount();
    renderReport({
      contributions: { ...contributions, displayCurrency: "IDR" },
      gain: {
        ...gain,
        displayCurrency: "IDR",
        value: "200000000",
        netContributed: "37808581",
      },
    });
    expect(gainFigure().className).toContain("max-tab:col-span-full");
  });

  it("is off by default; the switch writes ?projection=1&years= with stripped history state", () => {
    renderReport();
    expect(screen.getByTestId("savings-chart")).toHaveAttribute("data-projection", "off");
    expect(screen.getByRole("button", { name: "Show in chart" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Show projection" }));
    expect(screen.getByTestId("savings-chart")).toHaveAttribute("data-projection", "on");
    expect(window.location.search).toBe("?projection=1&years=10");
    expect(window.history.replaceState).toHaveBeenLastCalledWith(
      {},
      "",
      "/en/savings?projection=1&years=10",
    );
    expect(window.history.pushState).not.toHaveBeenCalled();
    // "Show in chart" only while the switch is off.
    expect(screen.queryByRole("button", { name: "Show in chart" })).toBeNull();
    expect(screen.getByText("In 10 years (expected)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: "Show projection" }));
    expect(window.location.search).toBe("");
  });

  it("reads the horizon from a deep link and redraws on input", () => {
    realReplace(null, "", "/en/savings?projection=1&years=25");
    renderReport();
    expect(screen.getByTestId("savings-chart")).toHaveAttribute("data-projection", "on");
    const table = screen.getByTestId("projection-scenarios");
    expect(within(table).getByText("In 25 years")).toBeInTheDocument();
    const before = screen.getByTestId("projection-expected").textContent;
    fireEvent.change(screen.getByLabelText("Horizon"), { target: { value: "12" } });
    expect(within(table).getByText("In 12 years")).toBeInTheDocument();
    expect(window.location.search).toBe("?projection=1&years=12");
    expect(screen.getByTestId("projection-expected").textContent).not.toBe(before);
    fireEvent.change(screen.getByLabelText("Monthly amount"), { target: { value: "0" } });
    // Monthly amount and return never go into the URL.
    expect(window.location.search).toBe("?projection=1&years=12");
  });

  it("offers no projection without value history", () => {
    renderReport({ valueHistory: [] });
    expect(screen.queryByRole("switch", { name: "Show projection" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show in chart" })).toBeNull();
  });

  it("seeds the monthly amount from the scope's plan total, else the monthly average", () => {
    renderReport();
    expect(screen.getByLabelText("Monthly amount")).toHaveValue(200);
  });

  it("falls back to the monthly average without plans", () => {
    renderReport({ scopeMonthly: null });
    expect(screen.getByLabelText("Monthly amount")).toHaveValue(42);
  });

  it("says which currencies a depot's own figure leaves out", () => {
    renderReport({
      depots: [
        {
          id: "d1",
          name: "Broker One",
          netContributed: 2000,
          currency: "EUR",
          fxMissingCurrencies: ["USD"],
        },
      ],
    });
    expect(screen.getByTestId("depot-fx-missing")).toHaveTextContent("USD");
  });

  it("draws a stacked share bar in neutral steps with share % when depots share one currency", () => {
    renderReport({
      depots: [
        { id: "d1", name: "Broker One", netContributed: 2000, currency: "EUR" },
        { id: "d2", name: "Broker Two", netContributed: 1000, currency: "EUR" },
      ],
    });
    const bar = screen.getByTestId("savings-by-depot-bar");
    const segments = bar.querySelectorAll("span");
    expect(segments).toHaveLength(2);
    expect(segments[0]!.getAttribute("style")).toContain("var(--foreground)");
    expect(segments[1]!.getAttribute("style")).toContain("62%");
    expect(parseFloat(segments[1]!.style.width)).toBeCloseTo(100 / 3, 2);

    const box = screen.getByTestId("savings-by-depot");
    expect(within(box).getByText("€2,000.00")).toBeInTheDocument();
    expect(within(box).getByText("€1,000.00")).toBeInTheDocument();
    expect(within(box).getByText("66.7%")).toBeInTheDocument();
    expect(within(box).getByText("33.3%")).toBeInTheDocument();
  });

  it("keeps each depot in its own currency and draws no bar across currencies", () => {
    renderReport({
      depots: [
        { id: "d1", name: "Broker One", netContributed: 2000, currency: "EUR" },
        { id: "d2", name: "Broker Two", netContributed: 15000000, currency: "IDR" },
      ],
    });
    const box = screen.getByTestId("savings-by-depot");
    expect(within(box).getByText("€2,000.00")).toBeInTheDocument();
    expect(within(box).getByText(/IDR\s15,000,000/)).toBeInTheDocument();
    expect(screen.queryByTestId("savings-by-depot-bar")).toBeNull();
    expect(screen.getByText(/in the depot's own currency/)).toBeInTheDocument();
  });

  it("lists plans by depot and opens a plan in the overlay", async () => {
    renderReport();
    const groups = screen.getByTestId("savings-plan-groups");
    expect(within(groups).getByRole("region", { name: "Broker One" })).toBeInTheDocument();
    expect(within(groups).getByRole("region", { name: "Broker Two" })).toBeInTheDocument();
    expect(within(groups).getByText("1 stopped plan")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(within(groups).getAllByRole("link", { name: /Fund VWCE/ })[0]!);
    });
    expect(window.location.search).toBe("?plan=d1_vwce");
    expect(await screen.findByTestId("savings-plan-detail")).toBeInTheDocument();
    expect(screen.getByText("Running since")).toBeInTheDocument();
  });

  it("says when a depot's figures could not be read, never zero", () => {
    renderReport({
      planGroups: [
        { depotId: "d1", name: "Broker One", data: sparplan([plan("vwce")]) },
        { depotId: "d2", name: "Broker Two", data: null },
      ],
    });
    expect(screen.getByTestId("savings-plans-failed")).toHaveTextContent("Broker Two");
    expect(
      within(screen.getByTestId("savings-by-depot")).getByText("not available"),
    ).toBeInTheDocument();
  });

  it("opens the gain explainer from ?explain=1", async () => {
    realReplace(null, "", "/en/savings?explain=1");
    renderReport();
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getAllByText("How is this gain calculated?").length).toBeGreaterThan(0);
  });

  it("does not group a single depot and has no by-depot box", () => {
    renderReport({
      singleDepot: true,
      depots: [],
      planGroups: [{ depotId: "d1", name: "Broker One", data: sparplan([plan("vwce")]) }],
    });
    expect(screen.queryByTestId("savings-by-depot")).toBeNull();
    expect(screen.queryByRole("region", { name: "Broker One" })).toBeNull();
    expect(screen.getByRole("link", { name: "Set targets" })).toHaveAttribute(
      "href",
      "/en/savings?targets=d1",
    );
  });
});
