import { describe, expect, it } from "vitest";
import { CURRENCIES, PINNED_CURRENCIES } from "../src/lib/currencies";

describe("currencies", () => {
  it("lists 30 unique codes with the four pinned ones first", () => {
    expect(CURRENCIES).toHaveLength(30);
    expect(new Set(CURRENCIES).size).toBe(30);
    expect(PINNED_CURRENCIES).toEqual(["IDR", "USD", "EUR", "SGD"]);
    expect(CURRENCIES.slice(0, PINNED_CURRENCIES.length)).toEqual(["IDR", "USD", "EUR", "SGD"]);
    expect(CURRENCIES).toEqual([
      "IDR",
      "USD",
      "EUR",
      "SGD",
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
    ]);
  });
});
