import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import type * as React from "react";
import type { InboxDocument, YearLedger } from "@portfolio/api-client";
import messages from "../messages/en.json";
import { row, sampleLedger } from "./overview-fixtures";

// A search-params store that follows the real history, as Next's patched history does.
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
vi.mock("next/navigation", async (importOriginal) => {
  const React = await import("react");
  return {
    ...(await importOriginal<typeof import("next/navigation")>()),
    usePathname: () => window.location.pathname,
    useRouter: () => ({ refresh: vi.fn() }),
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
vi.mock("@/components/scope-link", () => ({
  ScopeLink: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en", messages, namespace: namespace as never }),
}));

const data = vi.hoisted(() => ({
  incomeReport: vi.fn(),
  tradesReport: vi.fn(),
  contributionsReport: vi.fn(),
  goldReport: vi.fn(),
  taxReport: vi.fn(),
  taxRegimeOf: vi.fn(),
  taxIdDetailReport: vi.fn(),
  taxDocumentsReport: vi.fn(),
  documentsScopeReport: vi.fn(),
  yearsReport: vi.fn(),
  feesReport: vi.fn(),
}));
vi.mock("@/components/reports/reports-data", () => data);

import {
  CostsBox,
  DocumentsBox,
  GoldBox,
  IncomeBox,
  SavingsBox,
  TaxBox,
  TradesBox,
} from "../src/components/reports/overview/hub-boxes";
import { HubExport, HubLedger } from "../src/components/reports/overview/hub-ledger";
import { YearLedgerSection } from "../src/components/reports/overview/year-ledger";
import { YearSheet } from "../src/components/reports/overview/year-sheet";
import { sampleReport, totals } from "./costs-fixtures";

const realPush = window.history.pushState.bind(window.history);
const realReplace = window.history.replaceState.bind(window.history);

const docsOk = (data: InboxDocument[]) => ({ status: "ok" as const, data });

beforeEach(() => {
  realReplace(null, "", "/en/reports");
  vi.spyOn(window.history, "pushState").mockImplementation((...args) => {
    realPush(...args);
    notify();
  });
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    realReplace(...args);
    notify();
  });
  window.addEventListener("popstate", notify);
  for (const fn of Object.values(data)) fn.mockReset();
  data.taxRegimeOf.mockResolvedValue("DE");
  data.taxIdDetailReport.mockResolvedValue(null);
  data.taxDocumentsReport.mockResolvedValue(docsOk([]));
  data.documentsScopeReport.mockResolvedValue({ portfolios: [], portfolioIds: null });
  data.yearsReport.mockResolvedValue({ status: "ok", data: sampleLedger() });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.removeEventListener("popstate", notify);
});

const wrap = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );

const props = { locale: "en", currentYear: 2026 };

const doc = (id: string, portfolioId: string, taxYear: number, source = "upload") =>
  ({
    id,
    portfolioId,
    taxYear,
    source,
    kind: "annual_tax_report",
    storedAt: `${taxYear + 1}-02-01T00:00:00.000Z`,
    originalFilename: `${id}.pdf`,
  }) as unknown as InboxDocument;

const documentFailures = [
  {
    label: "rate_limited",
    result: { status: "rate_limited", retryAfter: 7 } as const,
    title: messages.DataState.rateLimitedTitle,
  },
  {
    label: "unavailable",
    result: { status: "unavailable" } as const,
    title: messages.DataState.unavailableTitle,
  },
  {
    label: "unauthorized",
    result: { status: "unauthorized" } as const,
    title: messages.DataState.unauthorizedTitle,
  },
];

describe("Reports overview boxes", () => {
  it("renders nothing for a box whose source failed or is empty", async () => {
    data.incomeReport.mockResolvedValue({ status: "unavailable" });
    data.tradesReport.mockResolvedValue({ status: "ok", data: { trades: [] } });
    data.contributionsReport.mockResolvedValue({ status: "empty" });
    data.feesReport.mockResolvedValue({ status: "unavailable" });
    data.goldReport.mockResolvedValue({ status: "ok", data: { holdings: [], plans: [] } });
    data.taxReport.mockResolvedValue({ status: "empty" });
    data.yearsReport.mockResolvedValue({ status: "unavailable" });
    expect(await IncomeBox(props)).toBeNull();
    expect(await TradesBox(props)).toBeNull();
    expect(await SavingsBox(props)).toBeNull();
    expect(await CostsBox(props)).toBeNull();
    expect(await GoldBox(props)).toBeNull();
    expect(await TaxBox(props)).toBeNull();
  });

  it("Income: received this year, the expected full year, the next payment and an open link", async () => {
    data.incomeReport.mockResolvedValue({
      status: "ok",
      data: {
        displayCurrency: "EUR",
        thisYear: "100",
        lastYear: "100",
        forecastFullYear: "150",
        forecastRestOfYear: "50",
        ttm: "120",
        upcoming: [
          {
            date: "2999-03-01",
            symbol: "LATER",
            amount: "1",
            currency: "USD",
            status: "projected",
          },
          {
            date: "2999-01-18",
            symbol: "MSFT",
            amount: "5.46",
            currency: "USD",
            status: "announced",
          },
        ],
      },
    });
    wrap(await IncomeBox(props));
    expect(screen.getByRole("link", { name: "Open Income" })).toHaveAttribute("href", "/income");
    expect(screen.getByText("€100.00")).toBeInTheDocument();
    expect(screen.getByText(/€150\.00 expected by 31 Dec/)).toBeInTheDocument();
    expect(screen.getByText(/MSFT/)).toBeInTheDocument();
    expect(screen.getByText("about $5.46")).toBeInTheDocument();
    // Full year (150) against last year's received (100).
    expect(screen.getByText("+50.00%")).toBeInTheDocument();
    // The bar: received green, the rest hatched green.
    const bar = document.querySelector("[data-slot=hub-bar]")!;
    expect(bar.querySelector("[data-segment=received]")!.className).toContain("bg-success");
    expect(bar.querySelector("[data-segment=expected]")!.className).toContain("var(--success)");
  });

  it("Realized P&L: nothing realized this year is a plain zero, the win rate unsigned", async () => {
    data.tradesReport.mockResolvedValue({
      status: "ok",
      data: {
        displayCurrency: "EUR",
        trades: [
          { status: "closed", totalReturn: "120" },
          { status: "closed", totalReturn: "-20" },
        ],
        realizedByYear: [{ year: 2025, amount: "100" }],
        totalRealized: "100",
        winRate: 0.5,
      },
    });
    wrap(await TradesBox(props));
    expect(screen.getByText("€0.00")).toBeInTheDocument();
    expect(screen.queryByText("+€0.00")).toBeNull();
    expect(screen.getByText("50.00%")).toBeInTheDocument();
    expect(screen.getByText("2 closed trades")).toBeInTheDocument();
    expect(screen.getByText("+€100.00")).toHaveClass("text-success");
  });

  it("Costs: this year's total by kind, the cost share and the largest kind", async () => {
    const report = sampleReport();
    report.byYear = [
      {
        year: 2026,
        ...totals({ order: "4", financing: "6", total: "10" }),
        traded: { buys: "0", sells: "100", total: "100" },
        tradingCostShare: "0.04",
      },
    ];
    report.total = totals({ order: "10", financing: "30", total: "40" });
    data.feesReport.mockResolvedValue({ status: "ok", data: report });
    wrap(await CostsBox(props));
    expect(screen.getByRole("link", { name: "Open Costs" })).toHaveAttribute(
      "href",
      "/reports/costs",
    );
    expect(screen.getByText("€10.00")).toBeInTheDocument();
    expect(screen.getByText("4.00%")).toBeInTheDocument();
    expect(screen.getByText(messages.CostsReport.kinds.financing)).toBeInTheDocument();
    expect(document.querySelector("[data-slot=kind-bar]")).not.toBeNull();
  });

  it("Savings: the gain names its basis", async () => {
    data.contributionsReport.mockResolvedValue({
      status: "ok",
      data: {
        displayCurrency: "EUR",
        netContributed: "100",
        currentValue: "120",
        monthlyAverage: "10",
        simpleGainPct: 0.2,
        xirr: 0.05,
        series: [{ month: "2021-01", contributed: "100" }],
        dailySeries: [{ date: "2021-01-05", contributed: "100" }],
      },
      valueHistory: [
        { date: "2021-01-05", netWorth: "100" },
        { date: "2021-06-01", netWorth: "120" },
      ],
    });
    wrap(await SavingsBox(props));
    expect(screen.getByText("+€20.00")).toHaveClass("text-success");
    expect(screen.getByText(messages.Gain.basisContributed)).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: messages.Reports.savings.chartLabel }),
    ).toBeInTheDocument();
  });

  it("Tax (DE): the year ledger's estimate leads, then each person's allowance", async () => {
    data.taxReport.mockResolvedValue({
      status: "ok",
      holders: [
        {
          holder: { id: "h1", name: "Person A" },
          currency: "EUR",
          allowanceUsage: {
            allowanceAnnual: "1000",
            usedYtd: "1000",
            taxableExcess: "200",
            estimatedTax: "52.75",
          },
        },
      ],
    });
    wrap(await TaxBox(props));
    expect(screen.getByRole("heading", { name: "Tax · 2026" })).toBeInTheDocument();
    // The lead is the ledger's own figure for 2026 (fixture: 0.00), never a sum in the browser.
    expect(screen.getByText("€0.00")).toBeInTheDocument();
    expect(screen.getByText("Person A")).toBeInTheDocument();
    expect(screen.getByText("€52.75")).toBeInTheDocument();
    expect(
      screen.getByText(/€1,000\.00 of €1,000\.00 allowance used · exceeded/),
    ).toBeInTheDocument();
  });

  it("Tax: no estimate says why", async () => {
    const ledger = sampleLedger();
    ledger.years[2] = row(2026, {
      ytd: true,
      tax: {
        estimated: null,
        allowanceUsed: null,
        unavailable: "no_tax_allowance",
        partial: false,
      },
    });
    data.yearsReport.mockResolvedValue({ status: "ok", data: ledger });
    data.taxReport.mockResolvedValue({ status: "ok", holders: [] });
    wrap(await TaxBox(props));
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText(messages.Reports.tax.leadUnavailable)).toBeInTheDocument();
  });

  it("Tax on one depot: no household estimate says tax is per person", async () => {
    const ledger = sampleLedger();
    ledger.years[2] = row(2026, {
      ytd: true,
      tax: { estimated: null, allowanceUsed: null, unavailable: "holder_level", partial: false },
    });
    data.yearsReport.mockResolvedValue({ status: "ok", data: ledger });
    data.taxReport.mockResolvedValue({ status: "ok", holders: [] });
    wrap(await TaxBox(props));
    expect(screen.getByText(messages.Reports.tax.leadHolderLevel)).toBeInTheDocument();
  });

  it("Tax (ID), all portfolios: the merged entry is not listed as a person", async () => {
    data.taxRegimeOf.mockResolvedValue("ID");
    data.taxReport.mockResolvedValue({
      status: "ok",
      holders: [{ holder: { id: "__id_all_portfolios__", name: "" }, currency: "IDR" }],
    });
    data.taxIdDetailReport.mockResolvedValue({ details: new Map(), failed: new Map() });
    wrap(await TaxBox(props));
    expect(document.querySelector("[data-slot=tax-people]")).toBeNull();
  });

  it("Tax (ID): withheld against what each person pays themselves", async () => {
    data.taxRegimeOf.mockResolvedValue("ID");
    data.taxReport.mockResolvedValue({
      status: "ok",
      holders: [{ holder: { id: "h1", name: "Person A" }, currency: "IDR" }],
    });
    data.taxIdDetailReport.mockResolvedValue({
      details: new Map([
        [
          "h1",
          {
            indonesianFinalTax: {
              estimatedTax: "1000",
              taxWithheldAtSource: "600",
              taxToSelfPay: "400",
            },
          },
        ],
      ]),
      failed: new Map(),
    });
    wrap(await TaxBox(props));
    expect(screen.getByText(messages.Reports.tax.leadId)).toBeInTheDocument();
    expect(screen.getByText(/withheld · .* to pay yourself/)).toBeInTheDocument();
  });

  it("Tax (ID): a person whose detail failed to load is not shown as owing nothing", async () => {
    data.taxRegimeOf.mockResolvedValue("ID");
    data.taxReport.mockResolvedValue({
      status: "ok",
      holders: [{ holder: { id: "h1", name: "Person A" }, currency: "IDR" }],
    });
    data.taxIdDetailReport.mockResolvedValue({
      details: new Map(),
      failed: new Map([["h1", { status: "unavailable" }]]),
    });
    wrap(await TaxBox(props));
    const people = document.querySelector("[data-slot=tax-people]")!;
    expect(people).toHaveTextContent("Person A—");
    expect(screen.queryByText(messages.Reports.tax.idNone)).toBeNull();
  });

  it("Gold: buyback value, gain against cost, what is still owed", async () => {
    data.goldReport.mockResolvedValue({
      status: "ok",
      data: {
        displayCurrency: "EUR",
        holdings: [{}],
        plans: [{ completed: false }],
        totals: {
          value: "3000",
          unrealized: "500",
          measuredCost: "2500",
          grams: "40",
          outstandingByCurrency: { IDR: "1000000" },
          outstandingTotalByCurrency: { IDR: "1100000" },
        },
      },
    });
    wrap(await GoldBox(props));
    expect(screen.getByText("€3,000.00")).toBeInTheDocument();
    expect(screen.getByText("+€500.00")).toHaveClass("text-success");
    expect(screen.getByText(messages.Gain.basisCost)).toBeInTheDocument();
    expect(screen.getByText(/1,100,000/)).toBeInTheDocument();
    expect(screen.getByText("1 open plan")).toBeInTheDocument();
  });

  it("Tax reports: the latest year's coverage, and Upload goes to the first missing depot", async () => {
    data.documentsScopeReport.mockResolvedValue({
      portfolios: [
        { id: "p1", name: "Broker One", firstTransactionDate: "2024-01-01" },
        { id: "p2", name: "Broker Two", firstTransactionDate: "2024-01-01" },
        // Gold only: no annual report, so no dot and nothing missing.
        { id: "p3", name: "Gold", annualTaxReportExpected: false },
        // Opened this year: nothing due yet.
        { id: "p4", name: "New", firstTransactionDate: "2026-01-02" },
      ],
      portfolioIds: null,
    });
    data.taxDocumentsReport.mockResolvedValue(
      docsOk([doc("d1", "p1", 2025, "pytr"), doc("d2", "p2", 2024)]),
    );
    wrap(await DocumentsBox(props));
    expect(screen.getByText("2025: 1 of 2 depots in")).toBeInTheDocument();
    expect(screen.getByText(/1 from TR, 1 uploaded/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Upload/ }).getAttribute("href")).toContain(
      "/reports/documents?upload=",
    );
    expect(screen.getByRole("link", { name: "Open Documents" })).toHaveAttribute(
      "href",
      "/reports/documents",
    );
  });

  it.each(documentFailures)(
    "Tax reports: a $label read shows the failure state, not a zero count or empty coverage",
    async ({ result, title }) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(() => new Promise(() => {})),
      );
      data.documentsScopeReport.mockResolvedValue({
        portfolios: [{ id: "p1", name: "Broker One", firstTransactionDate: "2024-01-01" }],
        portfolioIds: null,
      });
      data.taxDocumentsReport.mockResolvedValue(result);
      wrap(await DocumentsBox(props));
      expect(
        screen.getByRole("heading", { name: messages.Reports.documents.title }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Open Documents" })).toHaveAttribute(
        "href",
        "/reports/documents",
      );
      const failureTitle = screen.getByText(title);
      expect(failureTitle).toBeInTheDocument();
      // Compact inline state, raised above the box's stretched phone link so its controls work.
      expect(failureTitle.closest(".relative.z-10")).toHaveClass("font-normal");
      expect(screen.queryByRole("heading", { name: title })).toBeNull();
      if (result.status === "rate_limited") {
        expect(
          screen.getByText("The server asked us to slow down. You can retry in 7 seconds."),
        ).toBeInTheDocument();
      }
      expect(screen.queryByText("0")).toBeNull();
      expect(screen.queryByText(/0 from TR/)).toBeNull();
      expect(screen.queryByText(/2025: 0 of 1 depots in/)).toBeNull();
    },
  );
});

describe("Reports overview header", () => {
  it("exports the ledger", async () => {
    wrap(await HubExport());
    expect(screen.getByRole("button", { name: /Export CSV/ })).toBeInTheDocument();
  });

  it("exports it from an icon button with the same name, for the pill row", async () => {
    wrap(await HubExport({ iconOnly: true }));
    const button = screen.getByRole("button", { name: "Export CSV" });
    expect(button).toHaveClass("size-hit");
    expect(button).toHaveTextContent("");
  });

  it("says nothing when the ledger did not load", async () => {
    data.yearsReport.mockResolvedValue({ status: "unavailable" });
    expect(await HubExport()).toBeNull();
    expect(await HubLedger({ currentYear: 2026 })).toBeNull();
  });

  it("shows the empty state for a ledger with no years", async () => {
    data.yearsReport.mockResolvedValue({
      status: "ok",
      data: { ...sampleLedger(), years: [] },
    });
    wrap(await HubLedger({ currentYear: 2026 }));
    expect(screen.getByText(messages.Reports.ledger.empty)).toBeInTheDocument();
  });
});

function Ledger({ documents = [] as InboxDocument[] }) {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      <YearLedgerSection
        ledger={sampleLedger()}
        documents={docsOk(documents)}
        depots={[
          {
            id: "p1",
            name: "Broker One",
            firstTransactionDate: "2024-01-01",
            annualTaxReportExpected: true,
          },
          {
            id: "p2",
            name: "Broker Two",
            firstTransactionDate: "2024-01-01",
            annualTaxReportExpected: true,
          },
        ]}
        currentYear={2026}
      />
    </NextIntlClientProvider>
  );
}

describe("Money by year", () => {
  it("lists the years newest first, the current one marked YTD, then a total row", () => {
    render(<Ledger />);
    const rows = [...document.querySelectorAll("[data-year-row]")].map((r) =>
      r.getAttribute("data-year-row"),
    );
    expect(rows).toEqual(["2026", "2025", "2024"]);
    const ytd = document.querySelector("[data-year-row='2026']") as HTMLElement;
    expect(within(ytd).getByText("YTD")).toBeInTheDocument();
    const total = document.querySelector("[data-slot=year-ledger-total]") as HTMLElement;
    expect(within(total).getByText("€600.00")).toBeInTheDocument();
    expect(within(total).getByText("+€230.00")).toHaveClass("text-success");
    expect(within(total).getByText("€950.00")).toBeInTheDocument();
  });

  it("hatches the ytd row's expected income after the received segment, and nowhere else", () => {
    const ledger = sampleLedger();
    const years = ledger.years.map((y) =>
      y.ytd ? { ...y, income: { ...y.income, net: "20", expectedRestOfYear: "60" } } : y,
    );
    const view = (expectedRestOfYear: string | null) => (
      <NextIntlClientProvider locale="en" messages={messages}>
        <YearLedgerSection
          ledger={{
            ...ledger,
            years: years.map((y) =>
              y.ytd ? { ...y, income: { ...y.income, expectedRestOfYear } } : y,
            ),
          }}
          documents={docsOk([])}
          depots={[]}
          currentYear={2026}
        />
      </NextIntlClientProvider>
    );
    const { container, rerender } = render(view("60"));
    const segments = (year: number, kind: string) =>
      [
        ...container.querySelectorAll<HTMLElement>(
          `[data-year-row="${year}"] [data-segment="${kind}"]`,
        ),
      ].map((e) => e.style.width);
    // Scale: the largest of 40, 47 and 20 + 60 = 80.
    expect(segments(2026, "expected")).toEqual(["75%"]);
    expect(segments(2026, "actual")).toContain("25%");
    expect(segments(2025, "expected")).toEqual([]);
    expect(segments(2024, "expected")).toEqual([]);
    expect(screen.getByText("Expected")).toBeInTheDocument();

    rerender(view(null));
    expect(segments(2026, "expected")).toEqual([]);
  });

  it("tones realized gains and losses, marks a partial estimate and says the basis", () => {
    render(<Ledger />);
    const y2025 = document.querySelector("[data-year-row='2025']") as HTMLElement;
    expect(within(y2025).getByText("+€250.00")).toHaveClass("text-success");
    expect(within(y2025).getByTitle(messages.Reports.ledger.partialMark)).toBeInTheDocument();
    const y2026 = document.querySelector("[data-year-row='2026']") as HTMLElement;
    expect(within(y2026).getByText(/€20\.00/)).toHaveClass("text-destructive");
    const note = document.querySelector("[data-slot=year-ledger-note]")!.textContent!;
    expect(note).toContain("German tax module");
    expect(note).toContain(messages.Reports.ledger.notePartial);
  });

  it("writes nothing realized as a plain zero, in a row and in the total", () => {
    const ledger = sampleLedger();
    for (const y of ledger.years) y.realizedGains = "0";
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <YearLedgerSection ledger={ledger} documents={docsOk([])} depots={[]} currentYear={2026} />
      </NextIntlClientProvider>,
    );
    const total = document.querySelector("[data-slot=year-ledger-total]") as HTMLElement;
    expect(within(total).queryByText("+€0.00")).toBeNull();
    const y2024 = document.querySelector("[data-year-row='2024']") as HTMLElement;
    expect(within(y2024).getAllByText("€0.00").length).toBeGreaterThan(0);
  });

  it("opens a year in the sheet: each line links into its report for that year", async () => {
    // A re-upload for the same depot and year lists once (its newest), like the count.
    const older = {
      ...doc("d0", "p1", 2025),
      storedAt: "2026-01-01T00:00:00.000Z",
    } as InboxDocument;
    render(<Ledger documents={[older, doc("d1", "p1", 2025, "pytr")]} />);
    fireEvent.click(document.querySelector("[data-year-row='2025']")!);
    expect(window.location.search).toBe("?year=2025");
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("2025")).toBeInTheDocument();
    // The start is the row's netWorthYearStart.
    expect(within(sheet).getByText(/from €1,100\.00 at the start of 2025/)).toBeInTheDocument();
    const href = (key: string) =>
      sheet.querySelector(`[data-sheet-line=${key}]`)!.getAttribute("href");
    expect(href("income")).toBe("/income?year=2025");
    expect(href("realized")).toBe("/trades?year=2025");
    expect(href("costs")).toBe("/reports/costs?year=2025");
    expect(href("tax")).toBe("/tax?year=2025");
    expect(href("taxReturn")).toBe("/tax/return?year=2025");
    expect(within(sheet).getByText("Anlage KAP")).toBeInTheDocument();
    expect(within(sheet).getByText(/€30\.00 of it cash interest/)).toBeInTheDocument();
    expect(within(sheet).getByText(/€1,000\.00 of the allowance used/)).toBeInTheDocument();
    expect(within(sheet).getByText(/Order fees €2\.50 · Account fees €5\.00/)).toBeInTheDocument();
    expect(within(sheet).getByText(/5\.00%/)).toHaveClass("text-destructive");
    // The year's tax reports: the one in, and the depot still missing one.
    expect(within(sheet).getByText("1 of 2 depots")).toBeInTheDocument();
    expect(within(sheet).getAllByText("Broker One")).toHaveLength(1);
    expect(within(sheet).getByText(messages.Reports.sheet.fromTr)).toBeInTheDocument();
    expect(within(sheet).getByText("Broker Two").closest("a")!.getAttribute("href")).toContain(
      "upload=",
    );
    expect(within(sheet).getByRole("button", { name: /Export 2025/ })).toBeInTheDocument();
  });

  it("lists and marks a year's other documents beside the annual report", async () => {
    realReplace(null, "", "/en/reports?year=2025");
    const statement = {
      ...doc("d9", "p1", 2025),
      kind: "other",
      originalFilename: "statement.pdf",
    } as InboxDocument;
    render(<Ledger documents={[statement, doc("d1", "p1", 2025, "pytr")]} />);
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getAllByText("Broker One")).toHaveLength(2);
    expect(within(sheet).getByText(/Other document/)).toBeInTheDocument();
    expect(within(sheet).getByText("1 of 2 depots")).toBeInTheDocument();
  });

  const openYear = async (o: Parameters<typeof row>[1]) => {
    window.history.replaceState(null, "", "/en/reports?year=2025");
    const ledger = sampleLedger();
    ledger.years[1] = { ...ledger.years[1]!, ...o };
    wrap(<YearSheet ledger={ledger} documents={docsOk([])} depots={[]} currentYear={2026} />);
    return screen.findByRole("dialog");
  };

  it.each([
    ["120", "+€120.00", "text-success", "bg-success"],
    ["-50", "-€50.00", "text-destructive", "bg-destructive"],
  ])("draws the gain bar and tones a gain of %s", async (gain, text, tone, fill) => {
    const sheet = await openYear({ gain });
    const line = sheet.querySelector<HTMLElement>("[data-year-gain]")!;
    expect(within(line).getByText(messages.Reports.sheet.gain)).toBeInTheDocument();
    expect(within(line).getByText(messages.Gain.basisContributed)).toBeInTheDocument();
    expect(within(line).getByText(text)).toHaveClass(tone);
    const bar = sheet.querySelector("[data-gain-bar]")!;
    expect(bar.querySelectorAll("[data-segment]")).toHaveLength(3);
    expect(bar.querySelector("[data-segment=gain]")).toHaveClass(fill);
  });

  const barWidths = (sheet: HTMLElement) =>
    [...sheet.querySelectorAll<HTMLElement>("[data-gain-bar] [data-segment]")].map((e) =>
      parseFloat(e.style.width),
    );

  it("makes each bar segment as wide as its share of the three sizes", async () => {
    const sheet = await openYear({
      netWorthYearStart: { value: "1100", date: "2024-12-31" },
      netContributed: "-500",
      gain: "120",
    });
    const widths = barWidths(sheet);
    expect(widths).toHaveLength(3);
    [1100, 500, 120].forEach((size, i) => expect(widths[i]).toBeCloseTo((size / 1720) * 100, 3));
  });

  it("writes a measured zero gain unsigned and untoned", async () => {
    const sheet = await openYear({ gain: "0" });
    const line = sheet.querySelector<HTMLElement>("[data-year-gain]")!;
    const figure = within(line).getByText("€0.00");
    expect(figure).not.toHaveClass("text-success");
    expect(figure).not.toHaveClass("text-destructive");
  });

  it("keeps an empty bar for a year measured at zero throughout", async () => {
    const sheet = await openYear({
      netWorthYearStart: { value: "0", date: "2024-12-31" },
      netContributed: "0",
      gain: "0",
    });
    expect(barWidths(sheet)).toEqual([0, 0, 0]);
  });

  it("takes the start from the start snapshot, not the year before's end", async () => {
    const sheet = await openYear({ netWorthYearStart: { value: "990", date: "2024-12-30" } });
    expect(within(sheet).getByText(/from €990\.00 at the start of 2025/)).toBeInTheDocument();
  });

  it("says a gain is not measured, with no bar and no figure", async () => {
    const sheet = await openYear({ gain: null, netWorthYearStart: null });
    expect(within(sheet).getByText(messages.Reports.sheet.gainNone)).toBeInTheDocument();
    expect(sheet.querySelector("[data-gain-bar]")).toBeNull();
    expect(sheet.querySelector("[data-year-gain]")).toBeNull();
    expect(within(sheet).queryByText(/at the start of/)).toBeNull();
  });

  it.each([
    [{}, ["1100", "EUR", "2024-12-31"], ["200", "EUR", messages.Gain.basisContributed]],
    [
      { gain: null, netWorthYearStart: null },
      ["", "", ""],
      ["", "", messages.Reports.sheet.gainNone],
    ],
  ])("puts the start value and gain in the year's CSV (%o)", async (o, start, gain) => {
    let blob: Blob | undefined;
    const create = vi.spyOn(URL, "createObjectURL").mockImplementation((b) => {
      blob = b as Blob;
      return "blob:x";
    });
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      const sheet = await openYear(o);
      fireEvent.click(within(sheet).getByRole("button", { name: /Export 2025/ }));
      const lines = (await blob!.text()).split(/\r?\n/);
      const cells = (figure: string) =>
        lines
          .map((l) => l.replaceAll('"', ""))
          .find((l) => l.startsWith(`${figure},`))!
          .split(",")
          .slice(1);
      expect(cells(messages.Reports.sheet.valueStart)).toEqual(start);
      expect(cells(messages.Reports.sheet.gain)).toEqual(gain);
    } finally {
      create.mockRestore();
      revoke.mockRestore();
      click.mockRestore();
    }
  });

  it("says this year's reports come after the year ends", async () => {
    realReplace(null, "", "/en/reports?year=2026");
    render(<Ledger />);
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("2026 · year to date")).toBeInTheDocument();
    expect(within(sheet).getByText(/after the year ends/)).toBeInTheDocument();
    expect(within(sheet).getByText(messages.Reports.sheet.valueToday)).toBeInTheDocument();
  });

  it("puts the tax-return line in the year's CSV", async () => {
    let blob: Blob | undefined;
    const create = URL.createObjectURL;
    const revoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((b: Blob) => {
      blob = b;
      return "blob:x";
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    try {
      realReplace(null, "", "/en/reports?year=2025");
      render(<Ledger />);
      const sheet = await screen.findByRole("dialog");
      fireEvent.click(within(sheet).getByRole("button", { name: /Export 2025/ }));
      const csv = await blob!.text();
      expect(csv).toContain(messages.Reports.sheet.taxReturn);
      expect(csv).toContain(`Anlage KAP · ${messages.Reports.sheet.taxReturnSub}`);
    } finally {
      URL.createObjectURL = create;
      URL.revokeObjectURL = revoke;
    }
  });

  it.each([
    ["the current year", 2026, (l: YearLedger) => l],
    ["the Indonesian regime", 2025, (l: YearLedger) => ({ ...l, regime: "ID" as const })],
    [
      "a year without an estimate",
      2025,
      (l: YearLedger) => ({
        ...l,
        years: l.years.map((r) =>
          r.year === 2025
            ? { ...r, tax: { ...r.tax, estimated: null, unavailable: "holder_level" as const } }
            : r,
        ),
      }),
    ],
  ])("leaves the tax-return line out for %s", async (_, year, edit) => {
    realReplace(null, "", `/en/reports?year=${year}`);
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <YearLedgerSection
          ledger={edit(sampleLedger())}
          documents={docsOk([])}
          depots={[]}
          currentYear={2026}
        />
      </NextIntlClientProvider>,
    );
    const sheet = await screen.findByRole("dialog");
    expect(sheet.querySelector("[data-sheet-line=tax]")).not.toBeNull();
    expect(sheet.querySelector("[data-sheet-line=taxReturn]")).toBeNull();
  });

  it("leaves the sheet closed for a year the ledger does not hold", () => {
    realReplace(null, "", "/en/reports?year=1999");
    render(<Ledger />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Done closes the sheet", async () => {
    realReplace(null, "", "/en/reports?year=2024");
    render(<Ledger />);
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
    expect(window.location.search).toBe("");
  });

  it.each(documentFailures)(
    "keeps the ledger visible and shows the failure state for a $label documents read",
    async ({ result, title }) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(() => new Promise(() => {})),
      );
      data.taxDocumentsReport.mockResolvedValue(result);
      data.documentsScopeReport.mockResolvedValue({
        portfolios: [
          { id: "p1", name: "Broker One", firstTransactionDate: "2024-01-01" },
          { id: "p2", name: "Broker Two", firstTransactionDate: "2024-01-01" },
        ],
        portfolioIds: null,
      });
      wrap(await HubLedger({ currentYear: 2026 }));
      expect(document.querySelector('[data-year-row="2025"]')).not.toBeNull();
      fireEvent.click(document.querySelector('[data-year-row="2025"]')!);
      const sheet = await screen.findByRole("dialog");
      expect(sheet.querySelector("[data-sheet-line=income]")).not.toBeNull();
      expect(within(sheet).getByText(title)).toBeInTheDocument();
      expect(within(sheet).queryByRole("heading", { name: title })).toBeNull();
      if (result.status === "rate_limited") {
        expect(
          within(sheet).getByText("The server asked us to slow down. You can retry in 7 seconds."),
        ).toBeInTheDocument();
      }
      expect(within(sheet).queryByText(/of 2 depots/)).toBeNull();
      expect(within(sheet).queryByText(messages.Reports.sheet.docMissing)).toBeNull();
      expect(within(sheet).queryByText(/No tax reports for 2025/)).toBeNull();
      expect(sheet.querySelector('a[href*="upload="]')).toBeNull();
    },
  );
});
