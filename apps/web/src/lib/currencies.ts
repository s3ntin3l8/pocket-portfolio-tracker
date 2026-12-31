/** Pinned first in every currency picker. */
export const PINNED_CURRENCIES = ["IDR", "USD", "EUR", "SGD"] as const;

/**
 * Every currency offered in the web pickers: the pinned four, then the ECB reference set
 * (the currencies the FX provider has rates for) in alphabetical order.
 */
export const CURRENCIES = [
  ...PINNED_CURRENCIES,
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
] as const;
