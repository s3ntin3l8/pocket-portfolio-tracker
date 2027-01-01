import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { CurrencyOptions } from "../src/components/ui/currency-options";
import { CURRENCIES, PINNED_CURRENCIES } from "../src/lib/currencies";

const ALPHABETICAL_REMAINDER = [
  "AUD",
  "BRL",
  "CAD",
  "CHF",
  "CNY",
  "CZK",
  "DKK",
  "GBP",
  "HKD",
  "HUF",
  "ILS",
  "INR",
  "ISK",
  "JPY",
  "KRW",
  "MXN",
  "MYR",
  "NOK",
  "NZD",
  "PHP",
  "PLN",
  "RON",
  "SEK",
  "THB",
  "TRY",
  "ZAR",
];

function renderOptions(current?: string): HTMLOptionElement[] {
  render(
    <select aria-label="currency">
      <CurrencyOptions current={current} />
    </select>,
  );
  const select = screen.getByRole("combobox", { name: "currency" }) as HTMLSelectElement;
  return Array.from(select.options);
}

describe("CurrencyOptions", () => {
  it("renders the pinned four, a disabled separator, then the remainder alphabetically", () => {
    const options = renderOptions("EUR");
    const pinned = options.slice(0, PINNED_CURRENCIES.length).map((option) => option.value);
    const separator = options[PINNED_CURRENCIES.length];
    const remainder = options.slice(PINNED_CURRENCIES.length + 1).map((option) => option.value);

    expect(pinned).toEqual(["IDR", "USD", "EUR", "SGD"]);
    expect(separator.disabled).toBe(true);
    expect(separator.getAttribute("aria-hidden")).toBe("true");
    expect(remainder).toEqual(ALPHABETICAL_REMAINDER);
    expect(remainder).toEqual(CURRENCIES.slice(PINNED_CURRENCIES.length));
    expect(options).toHaveLength(PINNED_CURRENCIES.length + 1 + ALPHABETICAL_REMAINDER.length);
  });

  it("prepends a current code outside CURRENCIES so it stays selectable", () => {
    const options = renderOptions("AED");
    expect(options.slice(0, PINNED_CURRENCIES.length + 1).map((option) => option.value)).toEqual([
      "AED",
      "IDR",
      "USD",
      "EUR",
      "SGD",
    ]);
    expect(options[PINNED_CURRENCIES.length + 1].disabled).toBe(true);
    expect(options.slice(PINNED_CURRENCIES.length + 2).map((option) => option.value)).toEqual(
      ALPHABETICAL_REMAINDER,
    );
  });
});
