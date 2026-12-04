import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { HoldingValuation } from "@portfolio/api-client";
import messages from "../messages/en.json";
import { ALLOCATION } from "./insights-fixtures";

vi.mock("@/components/allocation/target-dialog", () => ({
  TargetDialog: ({ trigger, dimension }: { trigger: React.ReactNode; dimension: string }) => (
    <span data-testid="target-dialog" data-dimension={dimension}>
      {trigger}
    </span>
  ),
}));

import { CompositionCard } from "../src/components/insights/composition-card";

const holdings = [
  {
    instrumentId: "i1",
    instrument: { id: "i1", name: "World ETF", symbol: "WLD", assetClass: "etf", currency: "EUR" },
    marketValueDisplay: "6000",
  },
] as unknown as HoldingValuation[];

function renderCard(withHoldings = true) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <CompositionCard
        allocation={ALLOCATION}
        currency="EUR"
        holdings={withHoldings ? holdings : undefined}
      />
    </NextIntlClientProvider>,
  );
}

describe("CompositionCard", () => {
  it("lists the asset classes with value and share, and the concentration label", () => {
    renderCard();
    expect(screen.getByText("Composition")).toBeInTheDocument();
    expect(screen.getByText("Moderate")).toBeInTheDocument();
    expect(screen.getByText("By Class · 3 groups")).toBeInTheDocument();
    expect(screen.getByText("€6,000.00")).toBeInTheDocument();
    expect(screen.getByText("60.0%")).toBeInTheDocument();
    expect(screen.getByTestId("share-bar")).toBeInTheDocument();
  });

  it("switches the dimension from the switch and from the phone picker", () => {
    renderCard();
    fireEvent.click(screen.getByRole("radio", { name: "Currency" }));
    expect(screen.getByText("By Currency · 2 groups")).toBeInTheDocument();
    expect(screen.getByTestId("target-dialog")).toHaveAttribute("data-dimension", "currency");
    fireEvent.change(screen.getByRole("combobox", { name: "Composition view" }), {
      target: { value: "region" },
    });
    // Zero-value regions are left out.
    expect(screen.getByText("By Region · 2 groups")).toBeInTheDocument();
  });

  it("opens a group's positions and returns with All", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /^Show the positions in ?ETFs/ }));
    expect(screen.getByText("WLD")).toBeInTheDocument();
    expect(screen.getByText("100.0%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /All/ }));
    expect(screen.getByText("By Class · 3 groups")).toBeInTheDocument();
  });

  it("without holdings the groups are not buttons", () => {
    renderCard(false);
    const list = screen.getByText("€6,000.00").closest("ul")!;
    expect(within(list).queryAllByRole("button")).toHaveLength(0);
  });
});
