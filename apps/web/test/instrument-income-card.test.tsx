import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { InstrumentIncomeCard } from "../src/components/instrument-income-card";

describe("InstrumentIncomeCard", () => {
  it("renders the lifetime figure, caption, and yield-on-cost mini-stat", () => {
    render(
      <InstrumentIncomeCard
        title="Income from this position"
        dividendsReceived="Rp 972.000"
        receivedCaption="received · lifetime"
        emptyMessage="No income recorded for this position yet."
        yieldOnCost="+4.20%"
        yieldTitle="Yield on cost"
        yieldCaption="vs current market yield"
      />,
    );
    expect(screen.getByText("Income from this position")).toBeInTheDocument();
    expect(screen.getByText("Rp 972.000")).toBeInTheDocument();
    expect(screen.getByText("received · lifetime")).toBeInTheDocument();
    expect(screen.getByText("Yield on cost")).toBeInTheDocument();
    expect(screen.getByText("vs current market yield")).toBeInTheDocument();
    expect(screen.getByText("+4.20%")).toBeInTheDocument();
    // Income is a fact, not a gain: the figure is ink, never the gain colour.
    expect(screen.getByText("Rp 972.000").className).not.toMatch(/success/);
  });

  it("omits the yield-on-cost row when it isn't computable", () => {
    render(
      <InstrumentIncomeCard
        title="Income from this position"
        dividendsReceived="Rp 972.000"
        receivedCaption="received · lifetime"
        emptyMessage="No income recorded for this position yet."
        yieldOnCost={null}
        yieldTitle="Yield on cost"
        yieldCaption="vs current market yield"
      />,
    );
    expect(screen.queryByText("Yield on cost")).toBeNull();
  });

  it("shows the empty message when there's no income at all", () => {
    render(
      <InstrumentIncomeCard
        title="Income from this position"
        dividendsReceived={null}
        receivedCaption="received · lifetime"
        emptyMessage="No income recorded for this position yet."
        yieldOnCost={null}
        yieldTitle="Yield on cost"
        yieldCaption="vs current market yield"
      />,
    );
    expect(screen.getByText("No income recorded for this position yet.")).toBeInTheDocument();
    expect(screen.queryByText("received · lifetime")).toBeNull();
  });

  it("shows the bond coupon/maturity caption when bondInfo is provided", () => {
    render(
      <InstrumentIncomeCard
        title="Income from this position"
        dividendsReceived={null}
        receivedCaption="received · lifetime"
        emptyMessage="No income recorded for this position yet."
        yieldOnCost={null}
        yieldTitle="Yield on cost"
        yieldCaption="vs current market yield"
        bondInfo={{
          label: "Coupon · maturity",
          couponRate: "+5.75%",
          maturityDate: "Jun 15, 2030",
        }}
      />,
    );
    expect(screen.getByText("Coupon · maturity")).toBeInTheDocument();
    expect(screen.getByText("+5.75% · Jun 15, 2030")).toBeInTheDocument();
  });

  it("omits the bond caption when bondInfo is absent (the common case)", () => {
    render(
      <InstrumentIncomeCard
        title="Income from this position"
        dividendsReceived={null}
        receivedCaption="received · lifetime"
        emptyMessage="No income recorded for this position yet."
        yieldOnCost={null}
        yieldTitle="Yield on cost"
        yieldCaption="vs current market yield"
      />,
    );
    expect(screen.queryByText(/Coupon/)).toBeNull();
  });

  it("renders the payment rows in ink after yield on cost", () => {
    render(
      <InstrumentIncomeCard
        title="Income from this position"
        dividendsReceived="€38.62"
        receivedCaption="received · lifetime"
        emptyMessage="No income recorded for this position yet."
        yieldOnCost="1.0%"
        yieldTitle="Yield on cost"
        yieldCaption="vs current market yield"
        paymentRows={[
          { label: "Last payment", value: "$3.91", note: "Nov 25, 2026" },
          { label: "Next ex-dividend", value: "Feb 19, 2027", note: "$0.83 per share" },
        ]}
      />,
    );
    const labels = screen.getAllByRole("term").map((el) => el.textContent);
    expect(labels).toEqual(["Yield on cost", "Last payment", "Next ex-dividend"]);
    expect(screen.getByText("$3.91")).toBeInTheDocument();
    expect(screen.getByText("$0.83 per share")).toBeInTheDocument();
    expect(screen.getByText("$3.91").className).not.toMatch(/success|destructive/);
  });

  it("renders payment rows even with no income received yet (a new position)", () => {
    render(
      <InstrumentIncomeCard
        title="Income from this position"
        dividendsReceived={null}
        receivedCaption="received · lifetime"
        emptyMessage="No income recorded for this position yet."
        yieldOnCost={null}
        yieldTitle="Yield on cost"
        yieldCaption="vs current market yield"
        paymentRows={[{ label: "Next ex-dividend", value: "Feb 19, 2027" }]}
      />,
    );
    expect(screen.getByText("No income recorded for this position yet.")).toBeInTheDocument();
    expect(screen.getByText("Next ex-dividend")).toBeInTheDocument();
  });
});
