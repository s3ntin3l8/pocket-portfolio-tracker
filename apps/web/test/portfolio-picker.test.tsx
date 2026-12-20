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
    expect(trigger.querySelector("[role=img][aria-label='Trade Republic']")).not.toBeNull();
    expect(container.querySelector("[data-token]")).toBeNull();
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    const items = screen.getAllByRole("menuitem");
    expect(items[0]!.textContent).toBe("Main · Trade Republic · Alex");
    expect(items[0]!.textContent).not.toContain("Germany");
    expect(items[0]!.querySelector("[role=img][aria-label='Trade Republic']")).not.toBeNull();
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
    for (const item of [trigger, ...items]) {
      expect(item.querySelectorAll("[data-token]")).toHaveLength(3);
      // The code replaces the monogram, and sits before the label.
      expect(item.querySelector("[role=img]")).toBeNull();
      const code = item.querySelector("[data-token]")!.parentElement!;
      const label = Array.from(item.querySelectorAll("span.truncate")).find((el) =>
        /·/.test(el.textContent ?? ""),
      )!;
      expect(code.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(within(items[1]!).getByText(/Savings · Bibit · Sam · Indonesia/)).toBeInTheDocument();
  });

  it("keeps each depot's code from the full list when the picker shows a subset", () => {
    renderPicker(true, [PORTFOLIOS[1]!]);
    const trigger = screen.getByRole("button", { name: /^Portfolio: / });
    // Alone, p2's owner and country would be the first of each (yellow); the full list gives
    // the second holder blue and the second country red.
    const tokens = Array.from(trigger.querySelectorAll("[data-token]")).map((el) =>
      el.getAttribute("data-token"),
    );
    expect(tokens.slice(0, 2)).toEqual(["code-blue", "code-red"]);
  });

  it("falls back to the monogram for a depot without a code, beside a coded one", () => {
    const codes = depotCodesById(PORTFOLIOS);
    codes.delete("p1");
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PortfolioPicker
          portfolios={PORTFOLIOS}
          value="p1"
          onChange={() => {}}
          ariaLabel="Portfolio"
          depotCodes={codes}
        />
      </NextIntlClientProvider>,
    );
    const trigger = screen.getByRole("button", { name: /^Portfolio: / });
    expect(trigger.querySelector("[data-token]")).toBeNull();
    expect(trigger.querySelector("[role=img][aria-label='Trade Republic']")).not.toBeNull();
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    const [first, second] = screen.getAllByRole("menuitem");
    expect(first!.querySelector("[data-token]")).toBeNull();
    expect(first!.querySelector("[role=img]")).not.toBeNull();
    expect(second!.querySelectorAll("[data-token]")).toHaveLength(3);
  });
});
