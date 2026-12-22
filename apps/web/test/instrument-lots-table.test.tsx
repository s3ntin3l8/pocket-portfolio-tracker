import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import type { LotView } from "@portfolio/api-client";
import { InstrumentLotsTable } from "../src/components/instrument-lots-table";
import type { LotsTotal } from "../src/lib/instrument-position";

function renderTable(
  lots: LotView[],
  currency: string | null = "IDR",
  total: LotsTotal | null = null,
) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <InstrumentLotsTable lots={lots} currency={currency} total={total} />
    </NextIntlClientProvider>,
  );
}

const TWO: LotView[] = [
  { acqDate: "2024-01-15", qty: "50", unitCost: "9500", cost: "475000" },
  { acqDate: "2024-03-01", qty: "20", unitCost: "9700", cost: "194000" },
];

/** Body rows only (the first rowgroup is the column header row). */
const bodyRows = () => within(screen.getAllByRole("rowgroup")[1]!).getAllByRole("row");

describe("InstrumentLotsTable", () => {
  it("renders each open lot in acquisition order as one named table", () => {
    renderTable(TWO);
    expect(screen.getByRole("table", { name: messages.Instrument.openLots })).toBeInTheDocument();
    const rows = bodyRows();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("50");
    expect(rows[1]).toHaveTextContent("20");
  });

  it("formats unit price and cost in the given currency, once per figure column", () => {
    renderTable([TWO[0]!], "IDR");
    const cells = within(bodyRows()[0]!).getAllByRole("cell");
    // Quantity (with the narrow layout's price inline), unit price, cost.
    expect(cells[1]).toHaveTextContent(/9,500/);
    expect(cells[2]).toHaveTextContent(/475,000/);
  });

  it("prints bare numbers without a currency symbol when the currency is null, and still sorts", () => {
    renderTable(TWO, null);
    const cells = within(bodyRows()[0]!).getAllByRole("cell");
    expect(cells[1]).toHaveTextContent(/9,500/);
    expect(cells[2]).toHaveTextContent(/475,000/);
    expect(bodyRows()[0]!.textContent).not.toMatch(/Rp|IDR|\$|€/);
    fireEvent.click(screen.getByRole("button", { name: /Cost/i }));
    expect(bodyRows()[0]).toHaveTextContent("194,000");
  });

  it("renders nothing when there are no open lots", () => {
    const { container } = renderTable([]);
    expect(container).toBeEmptyDOMElement();
  });

  it("sorts by Cost ascending on click", () => {
    renderTable(TWO);
    fireEvent.click(screen.getByRole("button", { name: /Cost/i }));
    const rows = bodyRows();
    expect(rows[0]).toHaveTextContent("194,000");
    expect(rows[1]).toHaveTextContent("475,000");
    expect(
      screen.getByRole("button", { name: /Cost/i }).closest('[role="columnheader"]'),
    ).toHaveAttribute("aria-sort", "ascending");
  });

  it("hides the sort buttons below 24rem instead of leaving them focusable but invisible", () => {
    renderTable(TWO);
    const header = screen.getAllByRole("columnheader")[3]!;
    const button = within(header).getByRole("button");
    // display: none below the breakpoint takes the button out of the tab order; the column's
    // name stays for a screen reader in its own span.
    expect(button.className).toContain("@max-[24rem]:hidden");
    expect(
      within(header).getByText(messages.Instrument.lotCost, { selector: "span" }),
    ).toBeTruthy();
  });

  it("adds the total row when one is given, and none otherwise", () => {
    const { unmount } = renderTable(TWO);
    expect(screen.queryByTestId("lots-total")).toBeNull();
    unmount();
    renderTable(TWO, "IDR", { qty: "70", avgUnitCost: "9557.142857", cost: "669000" });
    const total = screen.getByTestId("lots-total");
    expect(total).toHaveTextContent(messages.Instrument.lotsTotal);
    expect(total).toHaveTextContent("70");
    expect(total).toHaveTextContent(/669,000/);
    expect(total).toHaveTextContent(/9,557/);
  });
});
