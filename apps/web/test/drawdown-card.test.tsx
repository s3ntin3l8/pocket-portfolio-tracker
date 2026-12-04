import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { InsightsDrawdown } from "@portfolio/api-client";
import { DrawdownCard } from "@/components/insights/drawdown-card";
import messages from "../messages/en.json";

function renderCard(drawdown: InsightsDrawdown, currency: string | null = "EUR") {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DrawdownCard drawdown={drawdown} locale="en" currency={currency ?? undefined} />
    </NextIntlClientProvider>,
  );
}

const base: InsightsDrawdown = {
  maxDrawdownPct: "-0.772",
  peakDate: "2021-11-08",
  troughDate: "2022-06-18",
  currentDrawdownPct: "-0.3535",
  currentPeakDate: "2021-11-08",
};

describe("DrawdownCard", () => {
  it("names the high the current drawdown is measured from instead of 'still underwater'", () => {
    renderCard(base);
    expect(screen.getByText(/measured from the 2021-11-08 high/)).toBeInTheDocument();
    expect(screen.queryByText(/underwater/i)).toBeNull();
  });

  it("says the deepest episode has not recovered, or how long it took", () => {
    const { unmount } = renderCard(base);
    expect(screen.getByText(/Not yet recovered/)).toBeInTheDocument();
    unmount();
    renderCard({ ...base, recoveryDate: "2024-07-02", recoveryDays: 552 });
    expect(screen.getByText(/Recovered in 552d/)).toBeInTheDocument();
    expect(screen.queryByText(/Not yet recovered/)).toBeNull();
  });

  it("puts a drawdown set on a tiny book into perspective", () => {
    renderCard({ ...base, peakValue: "466", currentPeakValue: "466", currentValue: "33130" });
    const note = screen.getByText(/The 2021-11-08 high was set when holdings were worth/);
    expect(note).toHaveTextContent("€466.00");
    expect(note).toHaveTextContent("€33,130.00");
    expect(screen.getByText(/time-weighted/)).toBeInTheDocument();
  });

  it("dates each size note with its own high when the current high differs from the deepest episode's", () => {
    renderCard({
      ...base,
      currentPeakDate: "2024-05-20",
      peakValue: "466",
      currentPeakValue: "28000",
      currentValue: "33130",
    });
    // The deepest drop started on a tiny book; the high the current drawdown is measured from did not.
    const notes = screen.getAllByText(/high was set when holdings were worth/);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveTextContent("The 2021-11-08 high");
    expect(notes[0]).toHaveTextContent("€466.00");
    expect(screen.queryByText(/2024-05-20 high was set/)).toBeNull();
  });

  it("also explains a small CURRENT high with that high's own value", () => {
    renderCard({
      ...base,
      currentPeakDate: "2024-05-20",
      peakValue: "466",
      currentPeakValue: "5000",
      currentValue: "33130",
    });
    expect(screen.getAllByText(/high was set when holdings were worth/)).toHaveLength(2);
    expect(
      screen.getByText(/The 2024-05-20 high was set when holdings were worth €5,000\.00/),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/time-weighted/)).toHaveLength(1);
    // Today's value is stated once, not repeated on the second note.
    expect(screen.getAllByText(/today they are worth/)).toHaveLength(1);
  });

  it("leaves the size note out when the high was set on a book of comparable size", () => {
    renderCard({ ...base, peakValue: "30000", currentPeakValue: "30000", currentValue: "33130" });
    expect(screen.queryByText(/high was set when holdings/)).toBeNull();
  });

  it("leaves the size note out without a currency or without values", () => {
    const { unmount } = renderCard({ ...base, peakValue: "466", currentValue: "33130" }, null);
    expect(screen.queryByText(/high was set when holdings/)).toBeNull();
    unmount();
    renderCard(base);
    expect(screen.queryByText(/high was set when holdings/)).toBeNull();
  });

  it("shows no 'measured from' or 'not recovered' text when there is no drawdown", () => {
    renderCard({
      maxDrawdownPct: "0",
      peakDate: "2026-01-01",
      troughDate: "2026-01-01",
      currentDrawdownPct: "0",
      currentPeakDate: "2026-01-01",
    });
    expect(screen.queryByText(/measured from the/)).toBeNull();
    expect(screen.queryByText(/Not yet recovered/)).toBeNull();
  });
});

describe("DrawdownCard risk half", () => {
  const vol = { annualizedVolatility: "0.371", sharpeRatio: "1.2", sortinoRatio: "1.6" };

  it("renders annualized volatility, Sharpe and Sortino with the defining note", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DrawdownCard drawdown={base} volatility={vol} locale="en" currency="EUR" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("Drawdown and risk")).toBeInTheDocument();
    expect(screen.getByText("37.1%")).toBeInTheDocument();
    expect(screen.getByText("Annualized volatility")).toBeInTheDocument();
    expect(screen.getByText("1.20")).toBeInTheDocument();
    expect(screen.getByText("1.60")).toBeInTheDocument();
    expect(screen.getByText(/√365/)).toBeInTheDocument();
  });

  it("renders dashes when there is not enough data for the ratios", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DrawdownCard
          drawdown={base}
          volatility={{ annualizedVolatility: null, sharpeRatio: null, sortinoRatio: null }}
          locale="en"
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getAllByText("—")).toHaveLength(3);
  });

  it("formats the ratios in the reader's locale", () => {
    render(
      <NextIntlClientProvider locale="id" messages={messages}>
        <DrawdownCard drawdown={base} volatility={vol} locale="id" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("1,20")).toBeInTheDocument();
  });
});

describe("DrawdownCard underwater chart", () => {
  const underwater = [
    { date: "2024-01-31", pct: "-0.01" },
    { date: "2024-02-29", pct: "0" },
    { date: "2024-03-14", pct: "-0.2" },
    { date: "2024-03-31", pct: "-0.12" },
    { date: "2025-06-30", pct: "-0.05" },
  ];

  it("draws the curve named by the max drawdown the API reports, with year labels", () => {
    const { container } = renderCard({ ...base, maxDrawdownPct: "-0.2", underwater });
    const chart = screen.getByRole("img", {
      name: "Drawdown from the running high over time, deepest -20.00%",
    });
    expect(chart).toHaveTextContent("2024");
    expect(chart).toHaveTextContent("2025");
    const line = container.querySelectorAll("path")[1]!.getAttribute("d")!;
    // Placed by date: the trough day sits between its month ends, and the deepest point is the
    // bottom edge.
    expect(line.startsWith("M0.0 5.00")).toBe(true);
    expect(line).toMatch(/L\d+\.\d 100\.00/);
    expect(line.endsWith("L1000.0 25.00")).toBe(true);
  });

  it("draws nothing without two points or without any fall below the high", () => {
    renderCard({ ...base, underwater: [{ date: "2024-01-31", pct: "-0.1" }] });
    expect(screen.queryByRole("img")).toBeNull();
    renderCard({
      ...base,
      underwater: [
        { date: "2024-01-31", pct: "0" },
        { date: "2024-02-29", pct: "0" },
      ],
    });
    expect(screen.queryByRole("img")).toBeNull();
    renderCard(base);
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("keeps labels spread across a long history instead of knocking each other out", () => {
    const long = Array.from({ length: 15 * 12 }, (_, i) => {
      const end = new Date(Date.UTC(2012, i + 1, 0));
      return { date: end.toISOString().slice(0, 10), pct: i === 40 ? "-0.3" : "-0.01" };
    });
    renderCard({ ...base, maxDrawdownPct: "-0.3", underwater: long });
    const labels = screen.getByRole("img").textContent!.match(/\d{4}/g)!;
    expect(labels.length).toBeGreaterThanOrEqual(5);
    expect(labels[0]).toBe("2012");
    // Every other year, evenly; the last year starts too close to the right edge for a label.
    expect(labels.slice(1)).toEqual(["2014", "2016", "2018", "2020", "2022", "2024"]);
  });
});
