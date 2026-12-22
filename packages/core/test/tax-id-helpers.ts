import type { IdIncomeInput } from "../src/tax-id.js";

/** One income row of 2026 in IDR, no recorded withholding unless given. */
export const row = (
  o: Partial<IdIncomeInput> & Pick<IdIncomeInput, "symbol" | "category" | "gross">,
) => ({ currency: "IDR", year: 2026, recordedTax: "0", ...o }) satisfies IdIncomeInput;

export const empty = { year: 2026, disposals: [], income: [], byYear: [] };
