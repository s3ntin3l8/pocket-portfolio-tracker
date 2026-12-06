import type {
  AccountHolder,
  IbkrConnection,
  Portfolio,
  TrConnection,
} from "@portfolio/api-client";
import { classifyFailure, type DataFailure } from "@/lib/data-status";
import {
  getServerApi,
  getNetWorthCached,
  listAccountHoldersCached,
  listPortfoliosCached,
} from "./_shared";

/** Everything the Accounts, depot and holder pages read: always the whole household. */
export interface AccountsData {
  status: "ok";
  portfolios: Portfolio[];
  holders: AccountHolder[];
  /** Each depot's net worth in `displayCurrency` (`/networth` `byPortfolio`). */
  values: Map<string, string>;
  /** `/networth`'s total, or null when the valuation failed (the lists still render). */
  householdTotal: string | null;
  displayCurrency: string | null;
  fxMissingCurrencies: string[];
  tr: TrConnection | null;
  ibkr: IbkrConnection | null;
  taxRegime: "DE" | "ID";
}

export type AccountsResult = AccountsData | DataFailure;

/**
 * Loads the household for the Accounts pages. The portfolio and holder lists decide whether the
 * page can render at all; the valuation, the broker connections and the preferences are extras:
 * a failure there leaves values empty ("—"), never a failed page. The valuation is the unscoped
 * `/networth` (no holder, no depot): Accounts is about every person, whatever the scope.
 */
export async function loadAccounts(): Promise<AccountsResult> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  let portfolios: Portfolio[];
  let holders: AccountHolder[];
  try {
    [portfolios, holders] = await Promise.all([listPortfoliosCached(), listAccountHoldersCached()]);
  } catch (err) {
    return classifyFailure(err);
  }
  const [netWorth, tr, ibkr, prefs] = await Promise.all([
    portfolios.length > 0
      ? getNetWorthCached("purchase_price", undefined, "max").catch(() => null)
      : Promise.resolve(null),
    api.getTrConnection().catch(() => null),
    api.getIbkrConnection().catch(() => null),
    api.getPreferences().catch(() => null),
  ]);
  return {
    status: "ok",
    portfolios,
    holders,
    values: new Map((netWorth?.byPortfolio ?? []).map((d) => [d.portfolioId, d.netWorth])),
    householdTotal: netWorth?.netWorth ?? null,
    displayCurrency: netWorth?.displayCurrency ?? null,
    fxMissingCurrencies: netWorth?.fxMissingCurrencies ?? [],
    tr,
    ibkr,
    taxRegime: prefs?.taxRegime === "ID" ? "ID" : "DE",
  };
}
