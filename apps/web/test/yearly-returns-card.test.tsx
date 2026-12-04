import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { YearlyReturnsCard } from "../src/components/insights/yearly-returns-card";
import type { BenchmarkSymbolEntry, YearlyReturnRow } from "@portfolio/api-client";
import messages from "../messages/en.json";

const symbols: BenchmarkSymbolEntry[] = [
  { symbol: "^GSPC", displayName: "S&P 500", displayOrder: 0 },
];

const rows: YearlyReturnRow[] = [
  {
    year: 2023,
    isCurrentYear: false,
    portfolioTwr: "0.12",
    portfolioXirr: "0.115",
    benchmarks: [
      {
        symbol: "^GSPC",
        displayName: "S&P 500",
        nativeCurrency: "USD",
        twr: "0.16",
        activeReturn: "-0.04",
      },
    ],
  },
  {
    year: 2024,
    isCurrentYear: true,
    portfolioTwr: "0.05",
    portfolioXirr: "0.048",
    benchmarks: [
      {
        symbol: "^GSPC",
        displayName: "S&P 500",
        nativeCurrency: "USD",
        twr: "0.02",
        activeReturn: "0.03",
      },
    ],
  },
];

function renderCard() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <YearlyReturnsCard rows={rows} symbols={symbols} currency="USD" locale="en" />
    </NextIntlClientProvider>,
  );
}

describe("YearlyReturnsCard", () => {
  it("draws the series in neutral greys only (colour means gain or loss)", () => {
    const { container } = renderCard();
    const fills = [...container.querySelectorAll("li i")].map(
      (i) => (i as HTMLElement).style.background,
    );
    expect(fills.length).toBeGreaterThan(0);
    for (const f of fills) expect(f).toMatch(/var\(--color-chart-[123]\)/);
  });

  it("renders a row per year with portfolio and benchmark columns", () => {
    renderCard();
    // Header row of the table (from 760px)
    const table = screen.getByRole("table");
    expect(within(table).getByText("Year")).toBeInTheDocument();
    expect(within(table).getByText("Portfolio TWR")).toBeInTheDocument();
    expect(within(table).getByText("Portfolio XIRR")).toBeInTheDocument();
    // Body rows, newest year first
    const years = within(table)
      .getAllByRole("rowheader")
      .map((c) => c.textContent);
    expect(years).toEqual(["2024YTD", "2023"]);
    // The phone list carries the same years.
    expect(screen.getAllByText("2023")).toHaveLength(2);
  });

  it("tags the current year with a YTD suffix", () => {
    renderCard();
    expect(screen.getAllByText("YTD").length).toBeGreaterThanOrEqual(2);
  });

  it("renders an em-dash for null benchmark cells (no crash, no NaN)", () => {
    const sparse: YearlyReturnRow[] = [
      {
        year: 2024,
        isCurrentYear: true,
        portfolioTwr: "0.05",
        portfolioXirr: null,
        benchmarks: [
          {
            symbol: "^GSPC",
            displayName: "S&P 500",
            nativeCurrency: "USD",
            twr: null,
            activeReturn: null,
          },
        ],
      },
    ];
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <YearlyReturnsCard rows={sparse} symbols={symbols} currency="USD" locale="en" />
      </NextIntlClientProvider>,
    );
    const dashes = screen.getAllByText("—");
    expect(dashes.length).toBeGreaterThanOrEqual(2);
  });

  it("renders nothing chart-related when the rows array is empty (insufficient-data state)", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <YearlyReturnsCard rows={[]} symbols={symbols} currency="USD" locale="en" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText(/Not enough data/i)).toBeInTheDocument();
  });
});
