import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  RealizedIncomeChart,
  RealizedIncomeLegend,
  type RealizedIncomeYear,
} from "../src/components/reports/trades/realized-income-chart";

/**
 * Realized P&L's per-year chart: realized and income as paired bars on ONE scale against a
 * ZERO baseline (audit E1/E2/E3 carried over from the two charts it replaces). A loss grows
 * downward, the largest magnitude fills the plot area (no floor), and a year without an
 * amount draws no bar. Realized bars are green/red by sign; income is pale green, outlined.
 */
function draw(rows: RealizedIncomeYear[]) {
  return render(
    <RealizedIncomeChart
      rows={rows}
      formatSigned={(n) => (n > 0 ? `+${n}` : String(n))}
      formatMoney={(n) => `€${n}`}
      yearLabel={(y) => String(y)}
    />,
  );
}

const bar = (year: number, testId: string) =>
  document.querySelector<HTMLElement>(`[data-testid="${testId}"][data-year="${year}"]`);

describe("RealizedIncomeChart", () => {
  it("draws a loss year downward from the zero baseline, on the same scale as gains", () => {
    draw([
      { year: 2023, realized: 1000, income: null },
      { year: 2024, realized: -400, income: null },
    ]);
    const gain = bar(2023, "realized-bar");
    const loss = bar(2024, "realized-bar");
    expect(gain?.dataset.direction).toBe("up");
    expect(loss?.dataset.direction).toBe("down");
    // span = 1000 + 400; the baseline sits at 400/1400 from the bottom.
    const base = (400 / 1400) * 100;
    expect(Number.parseFloat(gain!.style.bottom)).toBeCloseTo(base, 3);
    expect(Number.parseFloat(loss!.style.top)).toBeCloseTo(100 - base, 3);
    expect(Number.parseFloat(gain!.style.height)).toBeCloseTo((1000 / 1400) * 100, 3);
    expect(Number.parseFloat(loss!.style.height)).toBeCloseTo((400 / 1400) * 100, 3);
    expect(Number.parseFloat(loss!.style.height)).toBeGreaterThan(0);
  });

  it("colours realized gains green and losses red, income pale green with an outline", () => {
    draw([
      { year: 2023, realized: 100, income: 20 },
      { year: 2024, realized: -50, income: null },
    ]);
    expect(bar(2023, "realized-bar")!.className).toContain("bg-success");
    expect(bar(2024, "realized-bar")!.className).toContain("bg-destructive");
    const income = bar(2023, "income-bar")!;
    expect(income.className).toContain("bg-success/");
    expect(income.className).toContain("var(--success)");
  });

  it("draws no bar for a year without an amount, and scales against the real maximum", () => {
    draw([
      { year: 2023, realized: 0.4, income: null },
      { year: 2024, realized: 0.2, income: 0 },
      { year: 2025, realized: null, income: 0.1 },
    ]);
    expect(bar(2023, "realized-bar")!.style.height).toBe("100%");
    expect(bar(2024, "realized-bar")!.style.height).toBe("50%");
    expect(bar(2024, "income-bar")).toBeNull();
    expect(bar(2025, "realized-bar")).toBeNull();
    expect(bar(2023, "realized-bar")!.style.bottom).toBe("0%");
  });

  it("lists every year newest first with both amounts, a dash where there is none", () => {
    draw([
      { year: 2023, realized: 100, income: 20 },
      { year: 2024, realized: null, income: 30 },
    ]);
    const items = screen.getByTestId("realized-income-list").querySelectorAll("li");
    expect([...items].map((li) => li.textContent)).toEqual(["2024 — · €30", "2023 +100 · €20"]);
  });

  it("legend names the three series", () => {
    render(<RealizedIncomeLegend gain="Realized gain" loss="Realized loss" income="Income" />);
    expect(screen.getByText("Realized gain")).toBeInTheDocument();
    expect(screen.getByText("Realized loss")).toBeInTheDocument();
    expect(screen.getByText("Income")).toBeInTheDocument();
  });
});
