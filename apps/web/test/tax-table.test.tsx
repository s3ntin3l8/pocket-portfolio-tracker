import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  TaxBody,
  TaxCell,
  TaxHead,
  TaxLeadCell,
  TaxMainCell,
  TaxRow,
  TaxTable,
  TaxTh,
} from "../src/components/tax/tax-table";

function renderTable(toggle = vi.fn()) {
  render(
    <TaxTable caption="Income" widths={[undefined, "8rem", "8rem"]}>
      <TaxHead>
        <TaxTh colKey="source">Source</TaxTh>
        <TaxTh colKey="gross" align="end" sort={{ sortKey: "gross", sortDir: "desc", toggle }}>
          Gross
        </TaxTh>
        <TaxTh colKey="net" align="end" sort={{ sortKey: "gross", sortDir: "desc", toggle }}>
          Net
        </TaxTh>
      </TaxHead>
      <TaxBody>
        <TaxRow>
          <TaxLeadCell>MSFT</TaxLeadCell>
          <TaxCell numeric label="Gross">
            $19.92
          </TaxCell>
          <TaxCell empty />
          <TaxMainCell>$16.93</TaxMainCell>
        </TaxRow>
      </TaxBody>
    </TaxTable>,
  );
  return toggle;
}

describe("TaxTable", () => {
  it("is a named table with explicit roles, so a restacked phone row keeps its semantics", () => {
    renderTable();
    const table = screen.getByRole("table", { name: "Income" });
    expect(table.querySelector("thead")).toHaveAttribute("role", "rowgroup");
    expect(screen.getByRole("rowheader", { name: "MSFT" })).toBeInTheDocument();
    expect(screen.getAllByRole("cell").length).toBeGreaterThan(0);
  });

  it("prints the column label before a figure for the phone layout only", () => {
    renderTable();
    const label = screen.getByText("Gross", { selector: "td span" });
    expect(label.className).toContain("tab:hidden");
  });

  it("hides an empty cell on a phone, and the line break is decorative", () => {
    renderTable();
    const row = screen.getByRole("rowheader", { name: "MSFT" }).closest("tr")!;
    const tds = [...row.querySelectorAll("td")];
    expect(tds.some((td) => td.className.includes("max-tab:hidden"))).toBe(true);
    expect(tds.at(-1)).toHaveAttribute("aria-hidden");
  });

  it("marks the sorted column and sorts on a click", () => {
    const toggle = renderTable();
    expect(screen.getByRole("columnheader", { name: "Gross" })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    expect(screen.getByRole("columnheader", { name: "Net" })).toHaveAttribute("aria-sort", "none");
    expect(screen.getByRole("columnheader", { name: "Source" })).not.toHaveAttribute("aria-sort");
    fireEvent.click(screen.getByRole("button", { name: "Net" }));
    expect(toggle).toHaveBeenCalledWith("net");
  });
});
