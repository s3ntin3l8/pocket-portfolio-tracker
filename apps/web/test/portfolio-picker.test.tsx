import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { PortfolioPicker, type PickablePortfolio } from "../src/components/portfolio-picker";
import { depotCodesById } from "../src/components/transactions-table/row-parts";

const PORTFOLIOS: (PickablePortfolio & { accountHolderId: string })[] = [
  {
    id: "p1",
    name: "Main",
    brokerage: "Trade Republic",
    accountHolder: "Alex",
    accountHolderId: "h1",
    country: "DE",
  },
  {
    id: "p2",
    name: "Savings",
    brokerage: "Bibit",
    accountHolder: "Sam",
    accountHolderId: "h2",
    country: "ID",
  },
];

function renderPicker(withCodes: boolean, list = PORTFOLIOS) {
  // Codes come from the full list, so they stay stable whatever the picker shows.
  const depotCodes = withCodes ? depotCodesById(PORTFOLIOS) : undefined;
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <PortfolioPicker
        portfolios={list}
        value="p1"
        onChange={() => {}}
        ariaLabel="Portfolio"
        depotCodes={depotCodes}
      />
    </NextIntlClientProvider>,
  );
}

describe("PortfolioPicker depot codes", () => {
  it("renders exactly as before when no codes are passed", () => {
    const { container } = renderPicker(false);
    const trigger = screen.getByRole("button", { name: "Portfolio" });
    expect(trigger).toHaveTextContent("Main");
    expect(container.querySelector("[data-token]")).toBeNull();
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    const items = screen.getAllByRole("menuitem");
    expect(items[0]).toHaveTextContent("Main · Trade Republic · Alex");
    expect(document.body.querySelector("[role=menu] [data-token]")).toBeNull();
  });

  it("shows the code before the name in the trigger and every item, with owner and country", () => {
    renderPicker(true);
    const trigger = screen.getByRole("button", { name: /^Portfolio: / });
    expect(trigger.querySelectorAll("[data-token]")).toHaveLength(3);
    expect(trigger).toHaveTextContent("Main · Trade Republic · Alex · Germany");
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    const items = screen.getAllByRole("menuitem");
    expect(items).toHaveLength(2);
    for (const item of items) expect(item.querySelectorAll("[data-token]")).toHaveLength(3);
    expect(within(items[1]!).getByText(/Savings · Bibit · Sam · Indonesia/)).toBeInTheDocument();
  });

  it("falls back to the monogram for a depot without a code", () => {
    const codes = depotCodesById(PORTFOLIOS);
    codes.delete("p1");
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PortfolioPicker
          portfolios={PORTFOLIOS}
          value="p1"
          onChange={() => {}}
          depotCodes={codes}
        />
      </NextIntlClientProvider>,
    );
    expect(container.querySelector("[data-token]")).toBeNull();
  });
});
