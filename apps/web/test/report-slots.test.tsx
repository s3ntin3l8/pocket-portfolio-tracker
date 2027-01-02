import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  ReportBreakdown,
  ReportBreakdowns,
  ReportLeadBox,
  ReportLedger,
  ReportStrip,
  type ReportFigure,
} from "../src/components/reports/frame/report-slots";

const fig = (key: string): ReportFigure => ({ key, label: `L${key}`, value: `V${key}`, sub: "s" });

describe("ReportStrip", () => {
  it("names the strip and draws the lead and every figure", () => {
    render(<ReportStrip label="At a glance" lead={fig("0")} figures={[fig("1"), fig("2")]} />);
    const strip = screen.getByRole("region", { name: "At a glance" });
    expect(strip.textContent).toContain("V0");
    expect(strip.querySelectorAll("[data-slot=report-strip-figure]")).toHaveLength(2);
  });

  it("gives a wide figure the whole phone row and leaves the others two across", () => {
    render(
      <ReportStrip
        label="wide"
        lead={fig("0")}
        figures={[fig("1"), { ...fig("2"), wide: true }, fig("3")]}
      />,
    );
    const figs = screen
      .getByRole("region", { name: "wide" })
      .querySelectorAll("[data-slot=report-strip-figure]");
    expect(figs[0]!.className).not.toContain("max-tab:col-span-full");
    expect(figs[1]!.className).toContain("max-tab:col-span-full");
    expect(figs[2]!.className).not.toContain("max-tab:col-span-full");
  });

  it("never leaves a fourth figure alone on a row between 760 and 1199px", () => {
    const { rerender } = render(
      <ReportStrip label="s" lead={fig("0")} figures={[fig("1"), fig("2"), fig("3"), fig("4")]} />,
    );
    const strip = () => screen.getByRole("region", { name: "s" });
    expect(strip().className).toContain("tab:grid-cols-2");
    expect(strip().className).toContain("desk:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]");
    rerender(<ReportStrip label="s" lead={fig("0")} figures={[fig("1"), fig("2"), fig("3")]} />);
    expect(strip().className).toContain("tab:grid-cols-3");
  });

  it("takes five supporting figures (Tax's lead box): three across, then two", () => {
    render(
      <ReportStrip
        label="s5"
        lead={fig("0")}
        figures={[fig("1"), fig("2"), fig("3"), fig("4"), fig("5")]}
      />,
    );
    const strip = screen.getByRole("region", { name: "s5" });
    expect(strip.querySelectorAll("[data-slot=report-strip-figure]")).toHaveLength(5);
    expect(strip.className).toContain("tab:grid-cols-3");
    expect(strip.className).toContain("desk:grid-cols-[minmax(0,2fr)_repeat(5,minmax(0,1fr))]");
  });
});

describe("ReportStrip stacked", () => {
  it("keeps the lead on its own row at every width (no one-row desktop layout)", () => {
    render(
      <ReportStrip
        stacked
        label="st"
        lead={fig("0")}
        figures={[fig("1"), fig("2"), fig("3"), fig("4"), fig("5")]}
      />,
    );
    const strip = screen.getByRole("region", { name: "st" });
    expect(strip.className).toContain("tab:grid-cols-3");
    expect(strip.className).not.toMatch(/desk:grid-cols/);
    expect(strip.querySelector("[data-slot=report-strip-lead]")!.className).not.toContain(
      "desk:col-span-1",
    );
    expect(strip.querySelector("[data-slot=report-strip-figure]")!.className).not.toContain(
      "desk:border-l",
    );
  });
});

describe("report boxes", () => {
  it("draw the lead box, a quiet breakdown and the ledger with its toolbar", () => {
    render(
      <>
        <ReportLeadBox title="Lead" description="Why">
          <p>chart</p>
        </ReportLeadBox>
        <ReportBreakdowns>
          <ReportBreakdown title="By depot">
            <p>rows</p>
          </ReportBreakdown>
        </ReportBreakdowns>
        <ReportLedger title="Ledger" toolbar={<button type="button">Filter</button>}>
          <p>list</p>
        </ReportLedger>
      </>,
    );
    expect(screen.getByRole("region", { name: "Lead" }).textContent).toContain("Why");
    expect(screen.getByRole("region", { name: "By depot" }).className).toContain("shadow-");
    expect(screen.getByRole("region", { name: "Ledger" })).toContainElement(
      screen.getByRole("button", { name: "Filter" }),
    );
  });
});
