import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { IncomeStats } from "@portfolio/api-client";
import messages from "../messages/en.json";

vi.stubEnv("NEXT_PUBLIC_LOGODEV_TOKEN", "");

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
    listNetworthTransactionsByIds: vi.fn(async (_ids: string[]) => [] as unknown[]),
    deleteTransaction: vi.fn(async (..._a: unknown[]) => undefined),
    getIncomeEventsByYear: vi.fn(async (..._a: unknown[]) => ({
      displayCurrency: "EUR",
      events: [] as unknown[],
    })),
  },
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
  usePathname: () => "/income",
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/lib/api", () => ({ useApiClient: () => api }));
vi.mock("@/components/ui/save-toast", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/components/ui/save-toast")>()),
  showSaveToast,
}));
// The lazy chart is a next/dynamic import: a stub keeps the test about the page.
vi.mock("@/components/charts/lazy", () => ({
  LazyIncomeBarChart: ({ data }: { data: unknown[] }) => (
    <div data-testid="income-bar-chart" data-count={data.length} />
  ),
}));

import {
  IncomeReportView,
  timelineRows,
  useIncomeCsv,
} from "../src/components/reports/income/income-report";
import type { IncomeScope } from "../src/lib/reports/income";

const NOW = new Date("2026-10-15T10:00:00Z");

const stats = (over: Partial<IncomeStats> = {}): IncomeStats => ({
  displayCurrency: "EUR",
  byYear: [
    { year: "2025", total: "200", paymentCount: 10, taxWithheld: "20", cashInterest: "50" },
    { year: "2026", total: "150", paymentCount: 8, taxWithheld: "15", cashInterest: "40" },
  ],
  monthly: [
    { month: "2025-03", total: "40" },
    { month: "2026-03", total: "60" },
  ],
  ttm: "190",
  thisYear: "150",
  lastYear: "200",
  deltaAbs: "-50",
  deltaPct: -0.25,
  forecastNextYear: "260",
  forecastNextYearCashInterest: "0",
  forecastRestOfYear: "50",
  forecastRestOfYearCashInterest: "0",
  forecastFullYear: "200",
  lifetimeTotal: "500",
  byInstrument: [
    {
      instrumentId: "i-msft",
      symbol: "MSFT",
      name: "Microsoft",
      displayName: null,
      total: "300",
      pct: 0.6,
      paymentCount: 3,
    },
    {
      instrumentId: "i-vwce",
      symbol: "VWCE",
      name: "Vanguard FTSE All-World",
      displayName: null,
      total: "200",
      pct: 0.4,
      paymentCount: 2,
    },
  ],
  byAssetClass: [
    { assetClass: "equity", total: "300", pct: 0.6 },
    { assetClass: "cash", total: "200", pct: 0.4 },
  ],
  byAssetClassTtm: [
    { assetClass: "equity", total: "145", pct: 145 / 190 },
    { assetClass: "cash", total: "45", pct: 45 / 190 },
  ],
  byCurrency: [
    { currency: "EUR", totalNative: "400", totalNormalized: "400" },
    { currency: "USD", totalNative: "110", totalNormalized: "100" },
  ],
  byCurrencyTtm: [
    { currency: "EUR", totalNative: "152", totalNormalized: "152" },
    { currency: "USD", totalNative: "42", totalNormalized: "38" },
  ],
  paymentCount: 18,
  averagePerPayment: "27.78",
  yields: [],
  upcoming: [
    {
      instrumentId: "i-msft",
      symbol: "MSFT",
      name: "Microsoft",
      displayName: null,
      date: "2026-11-18",
      amount: "5.46",
      currency: "USD",
      kind: "dividend",
      status: "projected",
      perShare: "0.91",
      quantity: "6",
      market: "US",
      assetClass: "equity",
      portfolioIds: ["p1"],
    },
    {
      instrumentId: "i-vwce",
      symbol: "VWCE",
      name: "Vanguard FTSE All-World",
      displayName: null,
      date: "2026-12-23",
      amount: "10.50",
      currency: "EUR",
      kind: "dividend",
      status: "announced",
      market: "XETRA",
      assetClass: "etf",
      portfolioIds: ["p1"],
    },
  ],
  events: [
    {
      transactionId: "tx-1",
      portfolioId: "p1",
      instrumentId: "i-msft",
      symbol: "MSFT",
      name: "Microsoft",
      displayName: null,
      type: "dividend",
      date: "2026-08-25",
      amount: "4.23",
      currency: "USD",
    },
  ],
  interest: { ytd: "40", ttm: "45", lifetime: "90", currency: "EUR" },
  ...over,
});

const depots = [{ id: "p1", name: "Broker depot", accountHolderId: null, country: null }];

const wrap = (ui: React.ReactElement) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  realReplace(null, "", "/en/income");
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
  api.listNetworthTransactionsByIds.mockClear();
  api.deleteTransaction.mockClear();
  api.getIncomeEventsByYear.mockClear();
});
afterEach(() => {
  window.removeEventListener("popstate", notify);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Navigate to `?…` as a deep link would. */
function deepLink(search: string) {
  act(() => {
    realReplace(null, "", `/en/income${search}`);
    notify();
  });
}

describe("IncomeReportView", () => {
  it("leads the strip with this year's outlook and carries the API's figures", () => {
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    const strip = screen.getByRole("region", { name: "Income at a glance" });
    expect(within(strip).getByText("€200.00")).toBeInTheDocument();
    expect(within(strip).getByText(/€150.00 received · €50.00 projected/)).toBeInTheDocument();
    // Tax on income this year is `/income`'s own year row: gross = net + tax.
    expect(within(strip).getByText("Tax on income this year")).toBeInTheDocument();
    expect(within(strip).getByText("€15.00")).toBeInTheDocument();
    expect(within(strip).getByText("€165.00 gross · €150.00 net")).toBeInTheDocument();
    // The next payment is the first one still to come.
    expect(within(strip).getByText("Nov 18")).toBeInTheDocument();
    expect(within(strip).getByText(/MSFT · about \$5.46/)).toBeInTheDocument();
  });

  it("says the tax on income is not available from an API without it", () => {
    wrap(
      <IncomeReportView
        stats={stats({ byYear: [{ year: "2026", total: "150", paymentCount: 8 }] })}
        depots={depots}
        olderYears={[]}
        scope={{ kind: "all" }}
      />,
    );
    const strip = screen.getByRole("region", { name: "Income at a glance" });
    expect(within(strip).getByText("Not available right now")).toBeInTheDocument();
  });

  it("names the cash-interest part of the Next year figure only when there is one", () => {
    const { unmount } = wrap(
      <IncomeReportView
        stats={stats({ forecastNextYearCashInterest: "40" })}
        depots={depots}
        olderYears={[]}
        scope={{ kind: "all" }}
      />,
    );
    const strip = screen.getByRole("region", { name: "Income at a glance" });
    expect(
      within(strip).getByText(/cash interest, at the last 12 months' level/),
    ).toBeInTheDocument();
    unmount();
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    expect(screen.queryByText(/cash interest, at the last 12 months' level/)).toBeNull();
  });

  it("renders no NaN when an older API omits the cash-interest fields", () => {
    const {
      forecastNextYearCashInterest: _a,
      forecastRestOfYearCashInterest: _b,
      ...older
    } = stats();
    wrap(
      <IncomeReportView stats={older} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    expect(document.body.textContent).not.toMatch(/NaN/);
    expect(screen.queryByText(/cash interest, at the last 12 months' level/)).toBeNull();
  });

  it("draws the per-year chart with next year's forecast and the calendar in the lead box", () => {
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    // Two years plus next year's forecast.
    expect(screen.getByTestId("income-bar-chart")).toHaveAttribute("data-count", "3");
    expect(document.getElementById("income-calendar")).not.toBeNull();
    expect(
      screen.getByText("Forward-looking dividends & coupons · Oct 2026 to Sep 2027"),
    ).toBeInTheDocument();
  });

  it("draws Coming up once per breakpoint, one shown below 1200px and one in the side column", () => {
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    const boxes = screen.getAllByRole("heading", { name: "Coming up" });
    expect(boxes).toHaveLength(2);
    const main = document.querySelector("[data-slot=settings-main]")!;
    const side = document.querySelector("[data-slot=settings-side]")!;
    expect(main.querySelector(".desk\\:hidden")).not.toBeNull();
    expect(side.firstElementChild).toHaveClass("hidden", "desk:grid");
  });

  it("puts by class, by currency, cash interest and what counts here in the side column", () => {
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    const side = document.querySelector("[data-slot=settings-side]") as HTMLElement;
    for (const name of [
      "Income by asset class",
      "Income by currency",
      "Cash interest",
      "What counts here",
    ]) {
      expect(within(side).getByRole("heading", { name })).toBeInTheDocument();
    }
    // Trailing-12-month figures and shares against `ttm`, with TTM captions.
    expect(within(side).getByText("€145.00")).toBeInTheDocument();
    expect(within(side).getByText("€152.00")).toBeInTheDocument();
    expect(within(side).getByText("80.0%")).toBeInTheDocument();
    expect(within(side).getByText("20.0%")).toBeInTheDocument();
    // Both ByClassBox's caption and CashInterestBox's TTM row read "Trailing 12 months".
    expect(within(side).getAllByText("Trailing 12 months")).toHaveLength(2);
    expect(within(side).getByText("Trailing 12 months, in EUR")).toBeInTheDocument();
  });

  it("hides cash interest without any, and by currency with only one lifetime currency", () => {
    wrap(
      <IncomeReportView
        stats={stats({
          interest: { ytd: "0", ttm: "0", lifetime: "0", currency: "EUR" },
          byCurrency: [{ currency: "EUR", totalNative: "500", totalNormalized: "500" }],
          byCurrencyTtm: [{ currency: "EUR", totalNative: "190", totalNormalized: "190" }],
        })}
        depots={depots}
        olderYears={[]}
        scope={{ kind: "all" }}
      />,
    );
    expect(screen.queryByRole("heading", { name: "Cash interest" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Income by currency" })).toBeNull();
  });

  it("keeps by currency visible when lifetime has multiple currencies but TTM has one", () => {
    wrap(
      <IncomeReportView
        stats={stats({
          byCurrencyTtm: [{ currency: "EUR", totalNative: "190", totalNormalized: "190" }],
        })}
        depots={depots}
        olderYears={[]}
        scope={{ kind: "all" }}
      />,
    );
    const side = document.querySelector("[data-slot=settings-side]") as HTMLElement;
    expect(within(side).getByRole("heading", { name: "Income by currency" })).toBeInTheDocument();
    expect(within(side).getByText("100.0%")).toBeInTheDocument();
  });

  it("remounts the timeline on a scope switch so loaded older years do not survive", async () => {
    api.getIncomeEventsByYear.mockResolvedValueOnce({
      displayCurrency: "EUR",
      events: [
        {
          transactionId: "tx-old",
          portfolioId: "p1",
          instrumentId: "i-old",
          symbol: "OLDSCOPE",
          name: "Old scope depot",
          displayName: null,
          type: "dividend",
          date: "2024-05-01",
          amount: "100",
          currency: "EUR",
        },
      ],
    });
    const view = (scope: IncomeScope) => (
      <NextIntlClientProvider locale="en" messages={messages}>
        <IncomeReportView stats={stats()} depots={depots} olderYears={["2024"]} scope={scope} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(view({ kind: "portfolio", portfolioId: "p1" }));
    fireEvent.click(screen.getByRole("button", { name: /Load 2024/ }));
    expect((await screen.findAllByText("OLDSCOPE")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /^2024/ })).toHaveTextContent("€100.00");

    rerender(view({ kind: "portfolio", portfolioId: "p2" }));
    expect(screen.queryByText("OLDSCOPE")).toBeNull();
    expect(screen.queryByRole("button", { name: /^2024/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Load 2024/ })).toBeInTheDocument();
  });

  it("shows top contributors with unsigned shares", () => {
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    const main = document.querySelector("[data-slot=settings-main]") as HTMLElement;
    expect(within(main).getByRole("heading", { name: "Top contributors" })).toBeInTheDocument();
    expect(within(main).getByText(/^60(\.0+)?%$/)).toBeInTheDocument();
    expect(within(main).queryByText(/^\+60/)).toBeNull();
  });
});

describe("Coming up and the payment overlay", () => {
  it("opens an upcoming payment from Coming up, and Back closes it", async () => {
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    const link = screen.getAllByRole("link", { name: /Nov 18.*MSFT.*\$5\.46/ })[0]!;
    expect(link).toHaveAttribute("href", "/en/income?pay=c-i-msft-2026-11-18");
    fireEvent.click(link);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Dividend · MSFT")).toBeInTheDocument();
    expect(within(dialog).getByText("$5.46")).toBeInTheDocument();
    expect(within(dialog).getByText(/Projected from last year's payment/)).toBeInTheDocument();
    expect(within(dialog).getByText("not received yet")).toBeInTheDocument();
    expect(within(dialog).getByText("Paid into")).toBeInTheDocument();
    expect(within(dialog).getByText("Broker depot")).toBeInTheDocument();
    expect(within(dialog).getByText("6 shares")).toBeInTheDocument();
    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("says an announced payment was announced by the issuer", async () => {
    deepLink("?pay=c-i-vwce-2026-12-23");
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Announced by the issuer")).toBeInTheDocument();
  });

  it("names every depot an upcoming payment is paid into when held in several", async () => {
    const twoDepots = [
      ...depots,
      { id: "p2", name: "Savings depot", accountHolderId: null, country: null },
    ];
    const base = stats();
    const multiStats = stats({
      upcoming: base.upcoming.map((u) =>
        u.instrumentId === "i-msft" ? { ...u, portfolioIds: ["p1", "p2"] } : u,
      ),
    });
    deepLink("?pay=c-i-msft-2026-11-18");
    wrap(
      <IncomeReportView
        stats={multiStats}
        depots={twoDepots}
        olderYears={[]}
        scope={{ kind: "all" }}
      />,
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Paid into")).toBeInTheDocument();
    expect(within(dialog).getByText("Broker depot")).toBeInTheDocument();
    expect(within(dialog).getByText("Savings depot")).toBeInTheDocument();
  });

  it("leaves the overlay closed for an upcoming key the page does not know", () => {
    deepLink("?pay=c-i-nope-2026-01-01");
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens a received payment with its breakdown, depot and source", async () => {
    api.listNetworthTransactionsByIds.mockResolvedValueOnce([
      {
        id: "tx-1",
        portfolioId: "p1",
        type: "dividend",
        quantity: "0",
        price: "4.23",
        fees: "0",
        tax: "0.75",
        currency: "USD",
        executedAt: "2026-08-25T00:00:00.000Z",
        source: "ibkr",
        instrument: { symbol: "MSFT", name: "Microsoft" },
      },
    ]);
    deepLink("?pay=tx-1");
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    const dialog = await screen.findByRole("dialog");
    expect(api.listNetworthTransactionsByIds).toHaveBeenCalledWith(["tx-1"]);
    expect(within(dialog).getByText("Net received")).toBeInTheDocument();
    await within(dialog).findByText("Withholding tax");
    expect(within(dialog).getByText("-$0.75")).toBeInTheDocument();
    // Importers book a dividend at quantity 0 with the net as price: gross adds the tax back.
    expect(within(dialog).getByText("$4.98")).toBeInTheDocument();
    expect(within(dialog).getAllByText("$4.23").length).toBeGreaterThanOrEqual(2);
    expect(within(dialog).getByText("Broker depot")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Edit" })).toHaveAttribute(
      "href",
      "/transactions/tx-1/edit",
    );
  });

  it("deletes a received payment only after the confirm, then closes and says so", async () => {
    api.listNetworthTransactionsByIds.mockResolvedValueOnce([
      {
        id: "tx-1",
        portfolioId: "p1",
        type: "dividend",
        quantity: "0",
        price: "4.23",
        fees: "0",
        tax: null,
        currency: "USD",
        executedAt: "2026-08-25T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "MSFT", name: "Microsoft" },
      },
    ]);
    deepLink("?pay=tx-1");
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Delete" }));
    expect(api.deleteTransaction).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete payment" }));
    await waitFor(() => expect(api.deleteTransaction).toHaveBeenCalledWith("p1", "tx-1"));
    await waitFor(() => expect(showSaveToast).toHaveBeenCalledWith({ message: "Payment deleted" }));
    expect(refresh).toHaveBeenCalled();
    expect(window.location.search).toBe("");
  });

  it("stays closed for a transaction that is not an income payment", async () => {
    api.listNetworthTransactionsByIds.mockResolvedValueOnce([
      {
        id: "tx-buy",
        portfolioId: "p1",
        type: "buy",
        quantity: "1",
        price: "100",
        fees: "1",
        tax: null,
        currency: "EUR",
        executedAt: "2026-08-25T00:00:00.000Z",
        source: "manual",
        instrument: { symbol: "VWCE", name: "Vanguard FTSE All-World" },
      },
    ]);
    deepLink("?pay=tx-buy");
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    await waitFor(() => expect(api.listNetworthTransactionsByIds).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("opens with a skeleton while a deep-linked payment the page does not hold loads", async () => {
    let resolve: (rows: unknown[]) => void = () => {};
    api.listNetworthTransactionsByIds.mockImplementationOnce(
      () => new Promise<unknown[]>((r) => (resolve = r)),
    );
    deepLink("?pay=tx-older");
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Payment" });
    expect(within(dialog).getByTestId("received-payment-loading")).toBeInTheDocument();
    await act(async () =>
      resolve([
        {
          id: "tx-older",
          portfolioId: "p1",
          type: "coupon",
          quantity: "0",
          price: "60",
          fees: "0",
          tax: "6",
          currency: "EUR",
          executedAt: "2023-03-15T00:00:00.000Z",
          source: "manual",
          instrument: { symbol: "BOND", name: "A bond" },
        },
      ]),
    );
    expect(await within(dialog).findByText("Coupon · BOND")).toBeInTheDocument();
    expect(within(dialog).getByText("€66.00")).toBeInTheDocument();
  });

  it("stays closed when a deep-linked transaction cannot be found", async () => {
    api.listNetworthTransactionsByIds.mockResolvedValueOnce([]);
    deepLink("?pay=tx-unknown");
    wrap(
      <IncomeReportView stats={stats()} depots={depots} olderYears={[]} scope={{ kind: "all" }} />,
    );
    await waitFor(() => expect(api.listNetworthTransactionsByIds).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("Income export", () => {
  it("writes one line per received and forecast payment, newest first", () => {
    const { result } = renderHook(() => useIncomeCsv(stats()), {
      wrapper: ({ children }) => (
        <NextIntlClientProvider locale="en" messages={messages}>
          {children}
        </NextIntlClientProvider>
      ),
    });
    expect(result.current.filename).toBe("income.csv");
    expect(result.current.rows).toEqual([
      ["2026-12-23", "VWCE", "Vanguard FTSE All-World", "Dividend", "Expected", "10.50", "EUR"],
      ["2026-11-18", "MSFT", "Microsoft", "Dividend", "Expected", "5.46", "USD"],
      ["2026-08-25", "MSFT", "Microsoft", "Dividend", "Received", "4.23", "USD"],
    ]);
  });

  it("merges events and upcoming payments into timeline rows", () => {
    const rows = timelineRows(stats());
    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.status)).toHaveLength(2);
  });
});
