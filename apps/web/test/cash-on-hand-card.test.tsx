import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
import { CashOnHandCard, type CashDepotRow } from "../src/components/savings/cash-on-hand-card";

const row = (over: Partial<CashDepotRow>): CashDepotRow => ({
  depotId: "d1",
  name: "Tagesgeld",
  currency: "EUR",
  amount: "1000",
  cashCounted: false,
  ...over,
});

function renderCard(
  rows: CashDepotRow[],
  locale: "en" | "id" = "en",
  fxMissingCurrencies?: string[],
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? messages : idMessages}>
      <CashOnHandCard
        rows={rows}
        displayCurrency="EUR"
        locale={locale}
        fxMissingCurrencies={fxMissingCurrencies}
      />
    </NextIntlClientProvider>,
  );
}

describe("CashOnHandCard", () => {
  it("renders nothing when no depot has positive cash", () => {
    const { container } = renderCard([row({ amount: "0" }), row({ depotId: "d2", amount: "-5" })]);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders one row per depot with cash: code, name and currency", () => {
    renderCard([
      row({ depotId: "a", name: "DKB Tagesgeld", cashCounted: true }),
      row({ depotId: "b", name: "Broker", currency: "USD", amount: "200" }),
      row({ depotId: "c", name: "Empty", amount: "0" }),
    ]);
    expect(screen.getByText("DKB Tagesgeld")).toBeInTheDocument();
    expect(screen.getByText("· EUR")).toBeInTheDocument();
    expect(screen.getByText("Broker")).toBeInTheDocument();
    expect(screen.getByText("· USD")).toBeInTheDocument();
    expect(screen.queryByText(/Empty/)).not.toBeInTheDocument();
  });

  it("keeps a single row for a one-depot scope", () => {
    renderCard([row({})]);
    expect(screen.getAllByText("Tagesgeld")).toHaveLength(1);
  });

  it("never calls savings-depot cash idle: no nudge when all cash is inside the boundary", () => {
    renderCard([row({ cashCounted: true })]);
    expect(screen.queryByText(/sitting idle/)).not.toBeInTheDocument();
    expect(screen.getByText("Counted in this depot's value")).toBeInTheDocument();
  });

  it("nudge counts only cash outside the boundary and says so", () => {
    renderCard([
      row({ depotId: "a", cashCounted: true, amount: "5000" }),
      row({ depotId: "b", name: "Broker", amount: "1000" }),
    ]);
    expect(
      screen.getByText(/€1,000\.00 outside your savings depots is sitting idle/),
    ).toBeInTheDocument();
    // 4% assumption of the idle cash only: €40.
    expect(screen.getByText(/€40\.00\/yr/)).toBeInTheDocument();
    expect(screen.getByText("Outside the depot's value")).toBeInTheDocument();
  });

  it("shows 'earns X% p.a.' only where a rate is reported, never an estimate", () => {
    renderCard([
      row({ depotId: "a", name: "With rate", cashCounted: true, ratePct: "2.25" }),
      row({ depotId: "b", name: "No rate", cashCounted: true }),
    ]);
    expect(screen.getAllByText(/earns/)).toHaveLength(1);
    expect(screen.getByText(/earns 2\.25% p\.a\./)).toBeInTheDocument();
  });

  it("names a cash currency left out for a missing rate, even with no row to show", () => {
    renderCard([], "en", ["USD"]);
    expect(screen.getByText("Cash on hand")).toBeInTheDocument();
    expect(screen.getByText(/USD/)).toBeInTheDocument();
  });

  it("renders Indonesian copy", () => {
    renderCard([row({ cashCounted: true })], "id");
    expect(screen.getByText("Kas per depo")).toBeInTheDocument();
    expect(screen.getByText("Dihitung dalam nilai depo ini")).toBeInTheDocument();
  });
});
