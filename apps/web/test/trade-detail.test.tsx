import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import type { Trade } from "@portfolio/api-client";
import { TradeDetail } from "../src/components/trade-detail";

/**
 * The trade details body of the Realized P&L overlay (`?trade=`). A closed trade leads with
 * its realized P&L and breaks it down from the disposed legs (proceeds − cost basis =
 * realized); each signed figure takes its own sign's colour, income stays ink.
 */

const instrument = {
  symbol: "BBNI",
  name: "Bank Negara Indonesia",
  displayName: null,
  assetClass: "equity",
  unit: "shares",
  market: "IDX",
  sector: null,
  sectorWeights: null,
  countryWeights: null,
  country: null,
  industry: null,
} as Trade["instrument"];

const leg = (over: Partial<Trade["legs"][number]>): Trade["legs"][number] => ({
  acqDate: "2025-06-24",
  sellDate: "2026-05-18",
  quantity: "150",
  cost: "615000",
  proceeds: "820000",
  gain: "205000",
  holdingDays: 328,
  longTerm: false,
  taxYear: 2026,
  ...over,
});

const CLOSED: Trade = {
  portfolioId: "pf-1",
  instrumentId: "i-bbni",
  currency: "IDR",
  status: "closed",
  entryDate: "2025-06-24",
  exitDate: "2026-05-18",
  holdingDays: 328,
  avgHoldingDays: 328,
  longTerm: false,
  quantity: "300",
  avgEntryPrice: "4100",
  avgExitPrice: "5466.67",
  invested: "1230000",
  realizedPnL: "410000",
  unrealizedPnL: "0",
  dividends: "84000",
  totalReturn: "494000",
  totalReturnPct: 0.4016,
  annualizedPct: 0.47,
  // Two disposed legs: the breakdown must sum them, not read one.
  legs: [leg({}), leg({ sellDate: "2026-05-18" })],
  instrument,
};

const LOSER: Trade = {
  ...CLOSED,
  instrumentId: "i-lose",
  realizedPnL: "-220000",
  dividends: "0",
  totalReturn: "-220000",
  totalReturnPct: -0.18,
  annualizedPct: -0.2,
  legs: [leg({ cost: "1230000", proceeds: "1010000", gain: "-220000", quantity: "300" })],
};

function draw(
  trade: Trade,
  depot?: {
    name: string;
    code?: { owner: string; country: string; tone: "neutral" | "slate" | "stone" | "zinc" };
  },
) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TradeDetail trade={trade} currency="IDR" depot={depot as never} />
    </NextIntlClientProvider>,
  );
}

const row = (label: string) => screen.getByText(label).parentElement!;

describe("TradeDetail, closed trade", () => {
  it("leads with the realized P&L, green, with its return and holding period", () => {
    draw(CLOSED);
    const lead = screen.getByTestId("trade-detail-lead");
    expect(within(lead).getByText("Realized P&L")).toBeInTheDocument();
    expect(within(lead).getByText("+IDR 410,000").className).toContain("text-success");
    expect(lead).toHaveTextContent("held 328d");
  });

  it("breaks the realized P&L down from the summed legs: proceeds − cost basis", () => {
    draw(CLOSED);
    expect(within(row("Proceeds")).getByText("IDR 1,640,000")).toBeInTheDocument();
    expect(within(row("Cost basis")).getByText("− IDR 1,230,000")).toBeInTheDocument();
    const realized = within(screen.getByText("Breakdown").parentElement!).getAllByText(
      "+IDR 410,000",
    );
    expect(realized.length).toBe(1);
  });

  it("lists the trade details: quantity, prices, dates, holding period, annualized", () => {
    draw(CLOSED);
    expect(within(row("Quantity")).getByText("300")).toBeInTheDocument();
    expect(within(row("Avg buy price")).getByText("IDR 4,100")).toBeInTheDocument();
    expect(within(row("Avg sell price")).getByText(/IDR 5,46/)).toBeInTheDocument();
    expect(within(row("Bought")).getByText("Jun 24, 2025")).toBeInTheDocument();
    expect(within(row("Sold")).getByText("May 18, 2026")).toBeInTheDocument();
    expect(within(row("Holding period")).getByText("328d")).toBeInTheDocument();
    expect(within(row("Annualized")).getByText(/\+47/).className).toContain("text-success");
  });

  it("shows the Portfolio row with depot name and code in Trade details", () => {
    draw(CLOSED, {
      name: "IBKR Margin",
      code: { owner: "B", country: "DE", tone: "slate" } as never,
    });
    const portfolioRow = row("Portfolio");
    expect(within(portfolioRow).getByText("IBKR Margin")).toBeInTheDocument();
    expect(portfolioRow.querySelector('[data-token="B"]')).not.toBeNull();
    expect(portfolioRow.querySelector('[data-token="DE"]')).not.toBeNull();
  });

  it("shows income while held, the income itself in ink", () => {
    draw(CLOSED);
    expect(screen.getByText("Income while held")).toBeInTheDocument();
    expect(within(row("Income collected")).getByText("IDR 84,000").className).not.toMatch(
      /success|destructive/,
    );
    expect(within(row("Total return incl. income")).getByText(/\+IDR 494,000/)).toBeInTheDocument();
  });

  it("draws a losing trade red, with no income section", () => {
    draw(LOSER);
    const lead = screen.getByTestId("trade-detail-lead");
    expect(within(lead).getByText("-IDR 220,000").className).toContain("text-destructive");
    expect(within(row("Proceeds")).getByText("IDR 1,010,000")).toBeInTheDocument();
    expect(screen.queryByText("Income while held")).toBeNull();
  });

  it("shows neutral dashes and the at-cost disclosure for an open trade valued at cost", () => {
    const atCost: Trade = {
      ...CLOSED,
      instrumentId: "i-sbr",
      status: "open",
      exitDate: null,
      avgExitPrice: null,
      realizedPnL: "0",
      unrealizedPnL: "0",
      valuedAtCost: true,
      dividends: "84000",
      totalReturn: "84000",
      totalReturnPct: 0.068,
      annualizedPct: -0.2,
      legs: [],
    };
    draw(atCost);
    const lead = screen.getByTestId("trade-detail-lead");
    expect(within(lead).getByText("Total return")).toBeInTheDocument();
    expect(within(lead).getByText("—").className).toContain("text-muted-foreground");
    expect(within(lead).getByText("—").className).not.toMatch(/success|destructive/);
    expect(lead).toHaveTextContent("valued at cost: no market price, so no measured gain");
    expect(within(lead).queryByText(/\+IDR 84,000/)).toBeNull();

    const breakdown = screen.getByText("Breakdown").parentElement!;
    expect(within(row("Unrealized P&L")).getByText("—")).toBeInTheDocument();
    expect(within(row("Unrealized P&L")).getByText("—").className).not.toMatch(
      /success|destructive/,
    );
    expect(within(row("Income collected")).getByText("IDR 84,000")).toBeInTheDocument();
    expect(
      within(within(breakdown).getByText("Total return").parentElement!).getByText("—"),
    ).toBeInTheDocument();
    expect(within(row("Annualized")).getByText("—")).toBeInTheDocument();
  });
});
