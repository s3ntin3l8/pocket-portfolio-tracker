import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import type { HoldingValuation } from "@portfolio/api-client";
import { InstrumentPositionBody } from "../src/components/instrument/instrument-position-body";
import type { InstrumentDepot } from "../src/lib/instrument-position";

const holding = {
  instrumentId: "i1",
  quantity: "6",
  avgCost: "332.23",
  costBasis: "1993.40",
  costCurrency: "USD",
  currency: "USD",
  marketValueDisplay: "2271.40",
  costBasisDisplay: "1830.30",
  unrealizedPnLDisplay: "441.10",
} as unknown as HoldingValuation;

const depots: InstrumentDepot[] = [
  {
    portfolioId: "p1",
    name: "Broker A",
    accountHolder: "Sample Investor",
    country: "DE",
    code: { owner: "ink", country: "code-blue", depot: "code-yellow" },
    quantity: "6",
    costCurrency: "USD",
  },
];

function renderBody(props: Partial<Parameters<typeof InstrumentPositionBody>[0]> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <InstrumentPositionBody
        holding={holding}
        depots={depots}
        displayCurrency="EUR"
        instrumentCurrency="USD"
        portfolioWeight={0.076}
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

describe("InstrumentPositionBody", () => {
  it("shows the value, the gain with its basis, the figures, the depot and the cost basis", () => {
    renderBody();
    expect(screen.getByText(messages.Instrument.position)).toBeInTheDocument();
    expect(screen.getByText("€2,271.40")).toBeInTheDocument();
    const gain = screen.getByText("+€441.10");
    expect(gain.className).toMatch(/text-success/);
    expect(screen.getByText(messages.Gain.basisCost)).toBeInTheDocument();
    expect(screen.getByText("7.6%")).toBeInTheDocument();
    expect(screen.getByText("$332.23")).toBeInTheDocument();
    expect(screen.getByText("Broker A")).toBeInTheDocument();
    expect(screen.getByText(/Sample Investor/)).toBeInTheDocument();
    expect(screen.getByText("$1,993.40")).toBeInTheDocument();
    expect(screen.getByText("€1,830.30 at today's rate")).toBeInTheDocument();
  });

  it("has no measured gain at cost: a neutral dash with the reason, never a green zero", () => {
    renderBody({
      holding: { ...holding, valuedAtCost: true, unrealizedPnLDisplay: "0" } as HoldingValuation,
    });
    expect(screen.queryByText(/\+€0/)).toBeNull();
    expect(screen.queryByText(messages.Gain.basisCost)).toBeNull();
    expect(screen.getByText(new RegExp(messages.Holdings.valuedAtCostTooltip))).toBeInTheDocument();
  });

  it("says why there is no figure without an FX rate", () => {
    renderBody({
      holding: {
        ...holding,
        fxMissing: true,
        marketValueDisplay: null,
        costBasisDisplay: null,
        unrealizedPnLDisplay: null,
      } as HoldingValuation,
      portfolioWeight: null,
    });
    expect(screen.getByText(new RegExp(messages.Holdings.fxMissingTooltip))).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2);
  });

  it("discloses a gain that is only partly measured", () => {
    renderBody({ holding: { ...holding, valuedAtCostPartial: true } as HoldingValuation });
    expect(screen.getByText("+€441.10")).toBeInTheDocument();
    expect(screen.getByText(messages.Instrument.partlyAtCost)).toBeInTheDocument();
  });

  it("omits the rate note when the trade currency is the display currency, and lists depot quantities when split", () => {
    renderBody({
      displayCurrency: "USD",
      depots: [depots[0]!, { ...depots[0]!, portfolioId: "p2", name: "Broker B", quantity: "2" }],
    });
    expect(screen.queryByText(/at today's rate/)).toBeNull();
    expect(screen.getByText("Broker B")).toBeInTheDocument();
    expect(screen.getByText(/· 2$/)).toBeInTheDocument();
  });

  it("shows only the converted cost when depots bought in different currencies", () => {
    renderBody({
      depots: [
        depots[0]!,
        { ...depots[0]!, portfolioId: "p2", name: "Broker B", costCurrency: "EUR", quantity: "2" },
      ],
    });
    // The merged native sum adds USD and EUR: neither it nor the average cost is printed.
    expect(screen.queryByText("$1,993.40")).toBeNull();
    expect(screen.queryByText("$332.23")).toBeNull();
    expect(screen.getByText("€1,830.30")).toBeInTheDocument();
    expect(screen.queryByText(/at today's rate/)).toBeNull();
  });

  it("discloses a depot left out for a missing FX rate", () => {
    renderBody({ holding: { ...holding, fxMissing: true } as HoldingValuation });
    expect(screen.getByText("+€441.10")).toBeInTheDocument();
    expect(screen.getByText(messages.Instrument.partlyNoFx)).toBeInTheDocument();
  });

  it("says the scope does not hold it", () => {
    renderBody({ holding: null, depots: [] });
    expect(screen.getByText(messages.Instrument.noPosition)).toBeInTheDocument();
    expect(screen.queryByText(messages.Instrument.marketValueLabel)).toBeNull();
  });
});
