import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { ConcentrationTrendCard } from "../src/components/insights/concentration-trend-card";
import type { ConcentrationPoint } from "@portfolio/api-client";
import messages from "../messages/en.json";
import { ALLOCATION } from "./insights-fixtures";

function renderCard(trend: ConcentrationPoint[]) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ConcentrationTrendCard
        allocation={ALLOCATION}
        topClass={{ label: "ETFs", pct: 60 }}
        trend={trend}
        locale="en"
      />
    </NextIntlClientProvider>,
  );
}

describe("ConcentrationTrendCard", () => {
  it("shows the top class with the concentration label and the diversification counts", () => {
    renderCard([]);
    expect(screen.getByText("Concentration and diversification")).toBeInTheDocument();
    expect(screen.getByText("60.0%")).toBeInTheDocument();
    expect(screen.getByText("ETFs · moderate")).toBeInTheDocument();
    expect(screen.getByText("3 classes")).toBeInTheDocument();
    // Only non-zero regions and currencies count.
    expect(screen.getByText("2 regions · 2 currencies")).toBeInTheDocument();
  });

  it("without a trend shows the current top holding and no trend note", () => {
    renderCard([]);
    expect(screen.getByText("Top holding")).toBeInTheDocument();
    expect(screen.getByText("35.5%")).toBeInTheDocument();
    expect(screen.queryByText(/HHI sums/)).toBeNull();
  });

  it("renders the latest top holding and HHI with neutral changes since the first sample", () => {
    const { container } = renderCard([
      { date: "2026-01", hhi: 0.2, top1Pct: 40, classCount: 3 },
      { date: "2026-02", hhi: 0.25, top1Pct: 42.5, classCount: 3 },
    ]);
    expect(screen.getByText("42.5%")).toBeInTheDocument();
    expect(screen.getByText("25.0")).toBeInTheDocument();
    expect(screen.getByText("+2.5 since Jan 2026")).toBeInTheDocument();
    expect(screen.getByText("+5.0 since Jan 2026")).toBeInTheDocument();
    expect(screen.getByText(/2 monthly samples/)).toBeInTheDocument();
    expect(screen.getByText(/HHI sums the squared weight/)).toBeInTheDocument();
    // Concentrating is not a loss: no gain/loss colour anywhere in the box.
    expect(container.querySelector(".text-success, .text-destructive")).toBeNull();
    // Two ink sparklines.
    expect(container.querySelectorAll("svg polyline")).toHaveLength(2);
  });

  it("leaves out a change that rounds to zero", () => {
    renderCard([
      { date: "2026-01", hhi: 0.25, top1Pct: 42.48, classCount: 3 },
      { date: "2026-02", hhi: 0.2504, top1Pct: 42.5, classCount: 3 },
    ]);
    expect(screen.queryByText(/since Jan 2026/)).toBeNull();
  });
});
