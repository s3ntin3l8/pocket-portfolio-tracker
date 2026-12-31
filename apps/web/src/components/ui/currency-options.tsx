import { CURRENCIES, PINNED_CURRENCIES } from "@/lib/currencies";

const MORE_CURRENCIES = CURRENCIES.slice(PINNED_CURRENCIES.length);

/**
 * The `<option>`s every currency select offers: the four pinned currencies, a visual
 * separator, then the rest in alphabetical order. A `current` code outside the list stays
 * selectable first so a stored or imported value is never silently cleared on save.
 */
export function CurrencyOptions({ current }: { current?: string }) {
  const pinned =
    current && !(CURRENCIES as readonly string[]).includes(current)
      ? [current, ...PINNED_CURRENCIES]
      : PINNED_CURRENCIES;
  return (
    <>
      {pinned.map((code) => (
        <option key={code} value={code}>
          {code}
        </option>
      ))}
      <option disabled aria-hidden="true">
        ──────────
      </option>
      {MORE_CURRENCIES.map((code) => (
        <option key={code} value={code}>
          {code}
        </option>
      ))}
    </>
  );
}
