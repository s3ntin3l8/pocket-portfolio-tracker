import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { BestWorstCard, type BestWorstPeriod } from "../src/components/insights/best-worst-card";
import type { Mover } from "../src/lib/movers";
import messages from "../messages/en.json";

const best: Mover = {
  instrumentId: "a",
  symbol: "AAA",
  name: "Alpha Holdings",
  assetClass: "equity",
  pct: 0.032,
};
const worst: Mover = {
  instrumentId: "b",
  symbol: "BBB",
  name: "Beta Gold",
  assetClass: "gold",
  pct: -0.018,
};

function renderBox(periods: BestWorstPeriod[]) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BestWorstCard periods={periods} />
    </NextIntlClientProvider>,
  );
}

describe("BestWorstCard", () => {
  it("renders one row per period with both movers and signed, toned changes", () => {
    renderBox([
      { key: "day", label: "24h", best, worst },
      { key: "month", label: "This month", tag: "MTD", best, worst },
    ]);
    expect(screen.getByText("Best and worst")).toBeInTheDocument();
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(3); // header + two periods
    const day = rows[1]!;
    expect(within(day).getByText("24h")).toBeInTheDocument();
    expect(within(day).getByText("AAA")).toBeInTheDocument();
    expect(within(day).getByText("+3.20%")).toHaveClass("text-success");
    expect(within(day).getByText("-1.80%")).toHaveClass("text-destructive");
    expect(within(rows[2]!).getByText("MTD")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Best performer" })).toBeInTheDocument();
    // Phones hide the header row, so each cell carries its own label too.
    expect(within(day).getByText("Best performer")).toBeInTheDocument();
    expect(within(day).getByText("Worst performer")).toBeInTheDocument();
  });

  it("shows a period's stale-price message in place of its pair", () => {
    renderBox([
      { key: "day", label: "24h", best, worst },
      {
        key: "month",
        label: "This month",
        best: null,
        worst: null,
        staleMessage: "Some prices haven't updated recently — comparison unavailable.",
      },
    ]);
    expect(screen.getByText(/comparison unavailable/)).toBeInTheDocument();
    expect(screen.getAllByText("AAA")).toHaveLength(1);
  });

  it("leaves out a period with no pair, and the whole box when none has one", () => {
    const { container } = renderBox([
      { key: "day", label: "24h", best: null, worst: null },
      { key: "month", label: "This month", best: null, worst: null },
    ]);
    expect(container).toBeEmptyDOMElement();
  });
});
