import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import type { Trade, TradeLog } from "@portfolio/api-client";

/**
 * Reports › Realized P&L page (`/trades`): the strip draws the trade log's own totals, the
 * lead box pairs realized and income per year, wins and losses read the closed rows, and the
 * ledger gets the API totals. Client pieces (table, toggle, commands) are stubbed.
 */

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async (ns: string) => {
    const { createTranslator } = await import("next-intl");
    return createTranslator({ locale: "en", messages, namespace: ns as "Trades" });
  },
}));

const trade = (over: Partial<Trade>): Trade =>
  ({
    portfolioId: "pf-1",
    instrumentId: "i-a",
    currency: "EUR",
    status: "closed",
    entryDate: "2022-01-01",
    exitDate: "2023-01-01",
    holdingDays: 365,
    avgHoldingDays: 365,
    longTerm: false,
    quantity: "1",
    avgEntryPrice: "100",
    avgExitPrice: "150",
    invested: "100",
    realizedPnL: "50",
    unrealizedPnL: "0",
    dividends: "0",
    totalReturn: "50",
    totalReturnPct: 0.5,
    annualizedPct: 0.5,
    legs: [],
    instrument: null,
    ...over,
  }) as Trade;

const tradeLog: { status: string; data: TradeLog } = {
  status: "ok",
  data: {
    displayCurrency: "EUR",
    method: "average",
    trades: [],
    totalRealized: "30",
    totalDividends: "12",
    totalReturn: "142",
    winRate: 0.5,
    realizedByYear: [],
    dividendsByYear: [],
    bonusesByYear: [],
    realizedByPortfolio: [],
  } as unknown as TradeLog,
};

vi.mock("@/lib/server-api", () => ({
  loadPreferences: async () => ({ costBasisMode: "purchase_price" }),
  loadTrades: async () => tradeLog,
  loadPortfolioList: async () => [
    {
      id: "pf-1",
      name: "Trade Republic",
      brokerage: "Trade Republic",
      baseCurrency: "EUR",
      accountHolder: "Alex",
      accountHolderId: "ah-1",
      country: "DE",
    },
  ],
}));

const tableProps = vi.fn();
vi.mock("@/components/trades-table", () => ({
  TradesTable: (props: unknown) => {
    tableProps(props);
    return <div data-testid="trades" />;
  },
}));
vi.mock("@/components/trade-method-toggle", () => ({ TradeMethodToggle: () => null }));
vi.mock("@/components/trades-page-commands", () => ({ TradesPageCommands: () => null }));
vi.mock("@/components/reports/frame/report-frame", () => ({
  ReportFrame: ({
    children,
    actions,
  }: {
    children: React.ReactNode;
    actions?: React.ReactNode;
  }) => (
    <div>
      <div data-testid="actions">{actions}</div>
      {children}
    </div>
  ),
}));

import TradesPage from "../src/app/[locale]/(app)/trades/page";

async function renderPage(method?: string) {
  const ui = await TradesPage({
    params: Promise.resolve({ locale: "en" }),
    searchParams: Promise.resolve(method ? { method } : {}),
  });
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  tableProps.mockClear();
  tradeLog.data.trades = [
    trade({ instrumentId: "i-win", totalReturn: "100", instrument: { symbol: "WIN" } as never }),
    trade({ instrumentId: "i-lose", totalReturn: "-60", instrument: { symbol: "LOSE" } as never }),
    trade({ instrumentId: "i-open", status: "open", exitDate: null, totalReturn: "102" }),
  ];
  tradeLog.data.realizedByYear = [
    { year: 2023, amount: "80" },
    { year: 2024, amount: "-50" },
  ];
  tradeLog.data.dividendsByYear = [{ year: 2023, amount: "12", tax: "0" }];
  tradeLog.data.bonusesByYear = [];
  tradeLog.data.realizedByPortfolio = [
    { portfolioId: "pf-1", amount: "30", closed: 2, excluded: 0 },
  ];
  tradeLog.data.fxMissingCurrencies = undefined;
});

describe("Realized P&L page", () => {
  it("leads the strip with the API's total return and its own totals", async () => {
    await renderPage();
    const strip = screen.getByRole("region", { name: "Realized P&L at a glance" });
    expect(within(strip).getByText("+€142.00").className).toContain("text-success");
    expect(within(strip).getByText("+€30.00")).toBeInTheDocument();
    expect(within(strip).getByText("€12.00").className).not.toMatch(/success|destructive/);
    expect(within(strip).getByText("50.00%")).toBeInTheDocument();
    expect(within(strip).getByText("1 of 2 closed")).toBeInTheDocument();
    expect(within(strip).getByText(/all trades · Average cost/)).toBeInTheDocument();
  });

  it("names FIFO in the strip when the method is FIFO", async () => {
    await renderPage("fifo");
    expect(screen.getByText(/all trades · FIFO/)).toBeInTheDocument();
  });

  it("pairs realized and income per year in one chart", async () => {
    await renderPage();
    expect(screen.getByRole("heading", { name: "Realized and income per year" })).toBeTruthy();
    expect(document.querySelector('[data-testid="realized-bar"][data-year="2024"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="income-bar"][data-year="2023"]')).not.toBeNull();
    expect(screen.getByText("No broker bonuses received.")).toBeInTheDocument();
  });

  it("lists broker bonuses as a note when there are any", async () => {
    tradeLog.data.bonusesByYear = [{ year: 2024, amount: "25" }];
    await renderPage();
    expect(screen.getByTestId("bonuses")).toHaveTextContent("€25.00");
  });

  it("splits closed trades into wins and losses, green and red, with the best and worst", async () => {
    await renderPage();
    expect(screen.getByText("Wins (1)")).toBeInTheDocument();
    expect(screen.getByText("Losses (1)")).toBeInTheDocument();
    const bar = screen.getByTestId("win-loss-bar");
    expect(bar.children[0]!.className).toContain("bg-success");
    expect(bar.children[1]!.className).toContain("bg-destructive");
    expect(screen.getByText("WIN · held 1.0y")).toBeInTheDocument();
    expect(screen.getByText("LOSE · held 1.0y")).toBeInTheDocument();
  });

  it("hands the API totals to the ledger and shows the FX-missing banner", async () => {
    tradeLog.data.fxMissingCurrencies = ["CAD"];
    await renderPage();
    expect(tableProps).toHaveBeenCalledWith(
      expect.objectContaining({ totals: { realized: "30", income: "12", totalReturn: "142" } }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("CAD");
    expect(screen.getByText("2 closed, 1 open · open one for its details")).toBeInTheDocument();
  });

  it("offers a CSV export in the header", async () => {
    await renderPage();
    const exports = within(screen.getByTestId("actions")).getAllByRole("button", {
      name: /Export CSV/,
    });
    // An icon on phones, the labelled button from 760px.
    expect(exports).toHaveLength(2);
    for (const b of exports) expect(b).toBeEnabled();
  });

  it("shows By depot breakdown beside Wins and losses", async () => {
    await renderPage();
    expect(screen.getByRole("heading", { name: "By depot" })).toBeInTheDocument();
    const list = screen.getByTestId("trades-by-depot");
    expect(within(list).getByText("Trade Republic")).toBeInTheDocument();
    expect(within(list).getByText("2 closed")).toBeInTheDocument();
  });

  it("shows the empty state when there are no trades", async () => {
    tradeLog.data.trades = [];
    await renderPage();
    expect(screen.getByText("No trades yet")).toBeInTheDocument();
  });
});
