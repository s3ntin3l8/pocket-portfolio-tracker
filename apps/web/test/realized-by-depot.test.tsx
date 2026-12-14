import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { RealizedByDepot } from "../src/components/reports/trades/realized-by-depot";

function draw(props: React.ComponentProps<typeof RealizedByDepot>) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <RealizedByDepot {...props} />
    </NextIntlClientProvider>,
  );
}

describe("RealizedByDepot", () => {
  it("renders depot names, DepotCode, closed count, and green/red bars by sign", () => {
    draw({
      rows: [
        { portfolioId: "pf-loss", amount: "-400", closed: 1, excluded: 0 },
        { portfolioId: "pf-gain", amount: "1200", closed: 3, excluded: 0 },
      ],
      depots: {
        "pf-gain": {
          name: "Trade Republic",
          code: { owner: "A", country: "DE", tone: "slate" } as never,
        },
        "pf-loss": {
          name: "IBKR",
          code: { owner: "B", country: "ID", tone: "warm" } as never,
        },
      },
      includedPortfolioIds: ["pf-gain", "pf-loss"],
      currency: "EUR",
    });

    const list = screen.getByTestId("trades-by-depot");
    const items = within(list).getAllByRole("listitem");
    // Sorted by realized amount descending: pf-gain first, pf-loss second.
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByText("Trade Republic")).toBeInTheDocument();
    expect(within(items[0]!).getByText("3 closed")).toBeInTheDocument();
    expect(within(items[0]!).getByText("+€1,200.00").className).toContain("text-success");
    expect(items[0]!.querySelector(".bg-success")).not.toBeNull();

    expect(within(items[1]!).getByText("IBKR")).toBeInTheDocument();
    expect(within(items[1]!).getByText("1 closed")).toBeInTheDocument();
    expect(within(items[1]!).getByText("-€400.00").className).toContain("text-destructive");
    expect(items[1]!.querySelector(".bg-destructive")).not.toBeNull();
  });

  it("shows — with a reason when a depot's trades are all excluded for a missing FX rate", () => {
    draw({
      rows: [
        { portfolioId: "pf-ok", amount: "500", closed: 2, excluded: 0 },
        { portfolioId: "pf-fx", amount: "0", closed: 0, excluded: 2 },
      ],
      depots: {
        "pf-ok": { name: "Main Depot" },
        "pf-fx": { name: "USD Depot" },
      },
      includedPortfolioIds: ["pf-ok"],
      currency: "EUR",
    });

    const items = within(screen.getByTestId("trades-by-depot")).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[1]!).getByText("USD Depot")).toBeInTheDocument();
    expect(within(items[1]!).getByText("—")).toBeInTheDocument();
    expect(
      within(items[1]!).getByText("Excluded — missing FX rate (2 trades)"),
    ).toBeInTheDocument();
    expect(items[1]!.querySelector(".bg-success, .bg-destructive")).toBeNull();
  });
});
