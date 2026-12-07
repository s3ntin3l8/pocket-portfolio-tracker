import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { ApiError } from "@portfolio/api-client";
import messages from "../messages/en.json";
import { holding, paidOffPlan, plan, report } from "./gold-fixtures";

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

const { refresh, showSaveToast, api } = vi.hoisted(() => ({
  refresh: vi.fn(),
  showSaveToast: vi.fn(),
  api: {
    skipInstallment: vi.fn(async (..._a: unknown[]) => undefined),
    unskipInstallment: vi.fn(async (..._a: unknown[]) => undefined),
    payoffLoan: vi.fn(async (..._a: unknown[]) => ({ principal: "3750000" })),
    reopenLoan: vi.fn(async (..._a: unknown[]) => undefined),
  },
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ useApiClient: () => api }));
vi.mock("@/components/ui/save-toast", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/components/ui/save-toast")>()),
  showSaveToast,
}));

import { GoldReportView, useGoldCsv } from "../src/components/reports/gold/gold-report";
import { GoldHoldingsTable } from "../src/components/reports/gold/gold-holdings-table";
import { GoldPlanCard } from "../src/components/reports/gold/gold-plan-card";

const wrap = (ui: React.ReactElement) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);

beforeEach(() => {
  realReplace(null, "", "/en/reports/gold");
  vi.spyOn(window.history, "pushState").mockImplementation((...args) => {
    realPush(...args);
    notify();
  });
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    realReplace(...args);
    notify();
  });
  window.addEventListener("popstate", notify);
  refresh.mockClear();
  showSaveToast.mockClear();
  for (const fn of Object.values(api)) fn.mockClear();
});
afterEach(() => {
  window.removeEventListener("popstate", notify);
  vi.restoreAllMocks();
});

/** Navigate to `?…` as a deep link would. */
const at = (search: string) => act(() => window.history.replaceState(null, "", `/en/reports/gold${search}`));

describe("GoldReportView", () => {
  it("leads with the buyback value and its gain vs cost, then the supporting figures", () => {
    wrap(<GoldReportView data={report()} />);
    const strip = screen.getByRole("region", { name: "Gold at a glance" });
    expect(within(strip).getByText("Buyback value")).toBeInTheDocument();
    expect(within(strip).getByText(/12,200,000/)).toBeInTheDocument();
    expect(within(strip).getByText("vs cost of holdings")).toBeInTheDocument();
    expect(within(strip).getByText("2 holdings")).toBeInTheDocument();
    expect(within(strip).getByText("per gram, today")).toBeInTheDocument();
    expect(within(strip).getByText("principal; future margin not included")).toBeInTheDocument();
    expect(within(strip).getByText(/next Mar 13, 2026/)).toBeInTheDocument();
    expect(within(strip).getByText(/latest Feb 20, 2026/)).toBeInTheDocument();
  });

  it("says when dealers' prices differ instead of naming one", () => {
    const data = report({
      holdings: [holding(), holding({ instrumentId: "i2", pricePerGram: "1300000" })],
    });
    wrap(<GoldReportView data={data} />);
    expect(screen.getByText("differs by dealer, see Holdings")).toBeInTheDocument();
  });

  it("lists open plans as cards and folds a paid-off plan to one row", () => {
    wrap(<GoldReportView data={report()} />);
    expect(screen.getByText("1 open, 1 paid off · a plan's schedule opens beside the page")).toBeInTheDocument();
    const row = screen.getByTestId("gold-paid-off-row");
    expect(row).toHaveAttribute("href", "/en/reports/gold?plan=l2");
    expect(within(row).getByText("Margin paid")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Schedule" })).toHaveAttribute(
      "href",
      "/en/reports/gold?plan=l1",
    );
    expect(screen.getByRole("link", { name: "Pay off early" })).toHaveAttribute(
      "href",
      "/en/reports/gold?payoff=l1",
    );
  });

  it("builds the CSV from the loaded holdings and plans", () => {
    let csv: ReturnType<typeof useGoldCsv> | null = null;
    function Probe() {
      csv = useGoldCsv(report());
      return null;
    }
    wrap(<Probe />);
    expect(csv!.rows).toHaveLength(4);
    expect(csv!.rows[0][0]).toBe("Holding");
    expect(csv!.rows[2]).toEqual(
      expect.arrayContaining(["Plan", "Cicilan emas · 5 g", "3750000", 1, 3, "IDR"]),
    );
  });
});

describe("GoldHoldingsTable", () => {
  it("names the plan behind a holding and adds a total row", () => {
    const data = report();
    wrap(
      <GoldHoldingsTable
        holdings={data.holdings}
        plans={data.plans}
        totals={data.totals}
        displayCurrency="IDR"
        locale="en"
      />,
    );
    expect(screen.getByText("GALERI24 · 3 installments left")).toBeInTheDocument();
    expect(screen.getByText(/GALERI24 · plan paid off Feb 2026/)).toBeInTheDocument();
    const total = screen.getByRole("row", { name: /Total/ });
    expect(within(total).getByText("10 g")).toBeInTheDocument();
    expect(within(total).getByText(/\+.*200,000/)).toHaveClass("text-success");
  });

  it("shows — instead of a made-up zero gain for at-cost and no-FX rows", () => {
    wrap(
      <GoldHoldingsTable
        holdings={[
          holding({ valuedAtCost: true, unrealized: "0" }),
          holding({ instrumentId: "x", fxMissing: true, value: null, unrealized: null }),
        ]}
        displayCurrency="IDR"
        locale="en"
      />,
    );
    expect(screen.getByText("valued at cost")).toBeInTheDocument();
    expect(screen.getByText("no FX rate")).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(3);
  });
});

describe("GoldPlanCard", () => {
  it("shows status, progress, the four facts and the next installment", () => {
    wrap(<GoldPlanCard plan={plan()} displayCurrency="IDR" locale="en" />);
    expect(screen.getByRole("heading", { name: "Cicilan emas · 5 g" })).toBeInTheDocument();
    expect(screen.getByText(/GALERI24 · contract ••••1234 · started/)).toBeInTheDocument();
    expect(screen.getByText("On track")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    expect(screen.getByText("Financed gold")).toBeInTheDocument();
    expect(screen.getByText("Per month")).toBeInTheDocument();
    expect(screen.getByText(/#2 on Mar 13, 2026/)).toBeInTheDocument();
  });

  it("marks an overdue plan and drops Pay off early when nothing is owed", () => {
    wrap(
      <GoldPlanCard
        plan={plan({
          outstandingPrincipal: "0",
          nextDue: { n: 2, dueDate: "2026-03-13", amount: "1375000", overdue: true },
        })}
        displayCurrency="IDR"
        locale="en"
      />,
    );
    expect(screen.getByText("Overdue")).toBeInTheDocument();
    expect(screen.getByText("Overdue installment:")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Pay off early" })).not.toBeInTheDocument();
  });
});

export { at, waitFor, fireEvent, ApiError, paidOffPlan };
