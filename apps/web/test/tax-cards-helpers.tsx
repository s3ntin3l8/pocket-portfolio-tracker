import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { type TaxTranslator } from "../src/components/tax/tax-cards";

// The four table components (DividendsTable, ByYearTable, IdIncomeTable,
// IdByYearTable) are now client components in ./tax-tables.tsx — they call
// `useTranslations("Tax")` internally, so render them inside the real next-intl
// provider. The non-table components here still take `t` as a directly-injected prop
// (the page's established pattern — see apps/web/src/app/[locale]/(app)/tax/page.tsx),
// so they use a plain-substitution stub for `t`.
export function wrapClient(ui: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

export function makeT(): TaxTranslator {
  const tax = messages.Tax as unknown as Record<string, unknown>;
  return (key, values) => {
    let val: unknown = tax;
    for (const part of key.split(".")) {
      val = (val as Record<string, unknown> | undefined)?.[part];
    }
    if (typeof val !== "string") return key;
    if (!values) return val;
    return val.replace(/\{(\w+)\}/g, (_, k: string) =>
      values[k] !== undefined ? String(values[k]) : `{${k}}`,
    );
  };
}

export const CURRENCY = "IDR";
export const LOCALE = "en";
export const money = (n: string | number) => `Rp ${Number(n).toLocaleString("en")}`;
export const t = makeT();
