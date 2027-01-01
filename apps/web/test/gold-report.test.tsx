import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { ApiError, type GoldReport } from "@portfolio/api-client";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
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
const at = (search: string) =>
  act(() => window.history.replaceState(null, "", `/en/reports/gold${search}`));

describe("GoldReportView", () => {
  it("leads with the buyback value and its gain vs cost, then the supporting figures", () => {
    wrap(<GoldReportView data={report()} />);
    const strip = screen.getByRole("region", { name: "Gold at a glance" });
    expect(within(strip).getByText("Buyback value")).toBeInTheDocument();
    expect(within(strip).getByText(/12,200,000/)).toBeInTheDocument();
    expect(within(strip).getByText("vs cost of holdings")).toBeInTheDocument();
    expect(within(strip).getByText("2 holdings")).toBeInTheDocument();
    expect(within(strip).getByText("per gram, today")).toBeInTheDocument();
    expect(within(strip).getByText(/4,125,000/)).toBeInTheDocument();
    expect(
      within(strip).queryByText(/principal; future margin not included/),
    ).not.toBeInTheDocument();
    expect(within(strip).getByText(/next Mar 13, 2026/)).toBeInTheDocument();
    expect(within(strip).getByText(/latest payoff Feb 20, 2026/)).toBeInTheDocument();
    expect(screen.getByText(/updated at 09:00/)).toBeInTheDocument();
  });

  it("shows 'about …' in the display currency when a plan's currency differs and hides it when FX is missing", () => {
    const { rerender } = wrap(
      <GoldReportView
        data={report({
          displayCurrency: "EUR",
          totals: {
            grams: "10",
            value: "650",
            cost: "640",
            unrealized: "10",
            measuredCost: "640",
            outstandingByCurrency: { IDR: "3750000" },
            outstandingTotalByCurrency: { IDR: "4125000" },
            outstandingDisplay: "220.5",
          },
        })}
      />,
    );
    const strip = screen.getByRole("region", { name: "Gold at a glance" });
    expect(within(strip).getByText("about €220.50")).toBeInTheDocument();

    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <GoldReportView
          data={report({
            displayCurrency: "EUR",
            fxMissingCurrencies: ["IDR"],
            totals: {
              grams: "10",
              value: "650",
              cost: "640",
              unrealized: "10",
              measuredCost: "640",
              outstandingByCurrency: { IDR: "3750000" },
              outstandingTotalByCurrency: { IDR: "4125000" },
              outstandingDisplay: null,
            },
          })}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByText(/^about /)).not.toBeInTheDocument();
  });

  it("degrades safely when an older API payload omits the new still-owed fields", () => {
    const base = report({ displayCurrency: "EUR" });
    const legacy = {
      ...base,
      totals: {
        ...base.totals,
        outstandingTotalByCurrency: undefined,
        outstandingDisplay: undefined,
      },
    } as unknown as GoldReport;
    wrap(<GoldReportView data={legacy} />);
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^about /)).not.toBeInTheDocument();
  });

  it("leaves the plan figures out when there is no plan", () => {
    wrap(<GoldReportView data={report({ plans: [] })} />);
    const strip = screen.getByRole("region", { name: "Gold at a glance" });
    expect(within(strip).getByText("Total gold")).toBeInTheDocument();
    expect(within(strip).queryByText("Open plans")).not.toBeInTheDocument();
    expect(within(strip).queryByText("Still owed on plans")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Plans" })).not.toBeInTheDocument();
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
    expect(
      screen.getByText("1 open, 1 paid off · a plan's schedule opens beside the page"),
    ).toBeInTheDocument();
    const row = screen.getByTestId("gold-paid-off-row");
    expect(row).toHaveAttribute("href", "/en/reports/gold?plan=l2");
    expect(within(row).getByText("Margin paid")).toBeInTheDocument();
    // The status keeps its own (last) column from `tab:` on. With only its row pinned, grid
    // auto-placement put it in the first column and the title in the second (seen on the demo).
    const status = row.querySelector("[data-slot=paid-off-status]")!;
    expect(status).toBe(row.lastElementChild);
    expect(status.className).toMatch(/(^|\s)tab:col-start-4(\s|$)/);
    expect(status.className).not.toMatch(/tab:col-start-auto/);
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
      expect.arrayContaining(["Plan", "Cicilan emas · 5 g", "4125000", 1, 3, "IDR"]),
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
    expect(screen.getByText("Galeri 24 · 3 installments left")).toBeInTheDocument();
    expect(screen.getByText(/Galeri 24 · plan paid off Feb 2026/)).toBeInTheDocument();
    const total = screen.getByRole("row", { name: /Total/ });
    expect(within(total).getByText("10 g")).toBeInTheDocument();
    // The gain shows once per layout: under the value on phones, in its own column from sm.
    for (const gain of within(total).getAllByText(/\+.*200,000/)) {
      expect(gain).toHaveClass("text-success");
    }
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
    expect(screen.getByText(/Galeri 24 · contract ••••1234 · started/)).toBeInTheDocument();
    expect(screen.getByText("On track")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    expect(screen.getByText("Financed gold")).toBeInTheDocument();
    expect(screen.getByText(/4,125,000/)).toBeInTheDocument();
    expect(screen.getByText("Per month")).toBeInTheDocument();
    expect(screen.getByText(/#2 on Mar 13, 2026/)).toBeInTheDocument();
  });

  it("keeps a free-text provider name unchanged", () => {
    wrap(<GoldPlanCard plan={plan({ provider: "Pegadaian" })} displayCurrency="IDR" locale="en" />);
    expect(screen.getByText(/Pegadaian · contract ••••1234 · started/)).toBeInTheDocument();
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

// Radix opens its dropdown on keyboard events, not a synthetic click.
const openMenu = (n: number) =>
  fireEvent.keyDown(screen.getByRole("button", { name: `Actions for installment #${n}` }), {
    key: "Enter",
  });

describe("plan overlays", () => {
  it("opens a plan's schedule from the card and closes with Back", async () => {
    wrap(<GoldReportView data={report()} />);
    fireEvent.click(screen.getByRole("link", { name: "Schedule" }));
    const dialog = await screen.findByRole("dialog");
    expect(window.location.search).toBe("?plan=l1");
    expect(within(dialog).getByText("Installment schedule · 4")).toBeInTheDocument();
    expect(within(dialog).getByText(/4,125,000/)).toBeInTheDocument();
    // The paid installment folds into one row; the open ones are listed.
    expect(within(dialog).getByTestId("gold-run-paid")).toHaveTextContent("#1");
    expect(within(dialog).getAllByTestId("gold-schedule-row")).toHaveLength(3);
    expect(within(dialog).getByText("Next")).toBeInTheDocument();
    expect(
      within(dialog).getByText("3 of 4 installments left · next #2 on Mar 13, 2026"),
    ).toBeInTheDocument();
  });

  it("labels a paid run by count when it is not contiguous", async () => {
    const gappy = plan({
      paidCount: 2,
      schedule: plan().schedule.map((r) => ({ ...r, paid: r.n === 1 || r.n === 3 })),
    });
    at("?plan=l1");
    wrap(<GoldReportView data={report({ plans: [gappy] })} />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByTestId("gold-run-paid")).toHaveTextContent("2 installments");
    expect(within(dialog).getByTestId("gold-run-paid")).not.toHaveTextContent("#1–3");
  });

  it("ignores an unknown plan id", () => {
    at("?plan=nope");
    wrap(<GoldReportView data={report()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("skips an installment from its menu, with Undo restoring it", async () => {
    at("?plan=l1");
    wrap(<GoldReportView data={report()} />);
    openMenu(3);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Skip installment" }));
    await waitFor(() => expect(api.skipInstallment).toHaveBeenCalledWith("p1", "l1", 3));
    await waitFor(() => expect(showSaveToast).toHaveBeenCalled());
    const toast = showSaveToast.mock.calls[0][0];
    expect(toast.message).toBe("Installment skipped");
    expect(refresh).toHaveBeenCalled();
    toast.action.onAction();
    await waitFor(() => expect(api.unskipInstallment).toHaveBeenCalledWith("p1", "l1", 3));
  });

  it("restores a skipped installment and says when a skip fails", async () => {
    const skippedPlan = plan({
      schedule: plan().schedule.map((r) => (r.n === 4 ? { ...r, skipped: true } : r)),
    });
    at("?plan=l1");
    wrap(<GoldReportView data={report({ plans: [skippedPlan] })} />);
    expect(screen.getByText("Skipped")).toBeInTheDocument();
    expect(
      screen.getByText(/stays owed until you restore it or pay the plan off/),
    ).toBeInTheDocument();
    openMenu(4);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Restore installment" }));
    await waitFor(() => expect(api.unskipInstallment).toHaveBeenCalledWith("p1", "l1", 4));

    api.skipInstallment.mockRejectedValueOnce(
      new ApiError(400, '{"error":"installment_not_found"}'),
    );
    openMenu(3);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Skip installment" }));
    await waitFor(() =>
      expect(showSaveToast).toHaveBeenLastCalledWith(
        expect.objectContaining({ tone: "failure", message: "That installment no longer exists." }),
      ),
    );
  });

  it("pays a plan off early with the date and fees, with Undo reopening it", async () => {
    at("?payoff=l1");
    wrap(<GoldReportView data={report()} />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Galeri 24/)).toBeInTheDocument();
    expect(within(dialog).getByText("Principal still open")).toBeInTheDocument();
    // Margin not yet paid: the three open installments' margin, from the schedule.
    expect(within(dialog).getByText(/375,000/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Payoff date"), {
      target: { value: "2026-02-20" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Fees \(optional\)/), {
      target: { value: "50000.5" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Pay off" }));
    await waitFor(() =>
      expect(api.payoffLoan).toHaveBeenCalledWith("p1", "l1", {
        date: "2026-02-20",
        fees: "50000.5",
      }),
    );
    await waitFor(() => expect(showSaveToast).toHaveBeenCalled());
    const toast = showSaveToast.mock.calls[0][0];
    expect(toast.message).toBe("Plan paid off");
    expect(window.location.search).toBe("");
    toast.action.onAction();
    await waitFor(() => expect(api.reopenLoan).toHaveBeenCalledWith("p1", "l1"));
  });

  it.each([
    ["id", idMessages, "25.000", "25000"],
    ["en", messages, "25,000", "25000"],
    ["en", messages, "12.5", "12.5"],
    ["en", messages, "12.", "12"],
    ["en", messages, "-25", "25"],
  ] as const)("%s: a payoff fee typed %j is sent as %j", async (locale, msgs, typed, sent) => {
    at("?payoff=l1");
    render(
      <NextIntlClientProvider locale={locale} messages={msgs}>
        <GoldReportView data={report()} />
      </NextIntlClientProvider>,
    );
    const dialog = await screen.findByRole("dialog");
    const label = `${msgs.GoldReport.payoffFees} (IDR)`;
    fireEvent.change(within(dialog).getByLabelText(label), { target: { value: typed } });
    fireEvent.click(within(dialog).getByRole("button", { name: msgs.GoldReport.payoffConfirm }));
    await waitFor(() =>
      expect(api.payoffLoan).toHaveBeenCalledWith("p1", "l1", {
        date: expect.any(String),
        fees: sent,
      }),
    );
  });

  it("omits fees when none were entered and keeps the sheet open on failure", async () => {
    api.payoffLoan.mockRejectedValueOnce(new ApiError(400, '{"error":"payoff_in_future"}'));
    at("?payoff=l1");
    wrap(<GoldReportView data={report()} />);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Pay off" }));
    await waitFor(() =>
      expect(api.payoffLoan).toHaveBeenCalledWith("p1", "l1", { date: expect.any(String) }),
    );
    await waitFor(() =>
      expect(showSaveToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "The payoff date can't be in the future." }),
      ),
    );
    expect(window.location.search).toBe("?payoff=l1");
  });

  it("shows a paid-off plan with its payoff and undoes it after a confirm", async () => {
    at("?plan=l2");
    wrap(<GoldReportView data={report()} />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByTestId("gold-plan-lead")).toHaveTextContent(
      /early, at installment #2 of 4/,
    );
    expect(within(dialog).getByTestId("gold-run-closed")).toHaveTextContent("#2–4");
    expect(within(dialog).queryByRole("button", { name: /Actions for installment/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole("link", { name: "Undo payoff" }));
    await waitFor(() => expect(window.location.search).toBe("?plan=l2&undo=l2"));
    const confirm = screen
      .getAllByRole("dialog")
      .find((d) => within(d).queryByText("Undo this payoff?"))!;
    expect(
      within(confirm).getByText(/Installments #2 to #4 become open again/),
    ).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole("button", { name: "Undo payoff" }));
    await waitFor(() => expect(api.reopenLoan).toHaveBeenCalledWith("p1", "l2"));
    await waitFor(() => expect(showSaveToast).toHaveBeenCalledWith({ message: "Payoff undone" }));
  });

  it("starts a fresh form for each plan's payoff", async () => {
    const other = plan({ loanId: "l3", instrumentId: "i3", currency: "USD" });
    at("?payoff=l1");
    wrap(<GoldReportView data={report({ plans: [plan(), other] })} />);
    let dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Fees \(optional\)/), {
      target: { value: "50000" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(window.location.search).toBe(""));
    at("?payoff=l3");
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText(/Fees \(optional\) \(USD\)/)).toHaveValue("");
  });

  it("offers no payoff for a paid-off plan's id", () => {
    at("?payoff=l2");
    wrap(<GoldReportView data={report({ plans: [paidOffPlan()] })} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
