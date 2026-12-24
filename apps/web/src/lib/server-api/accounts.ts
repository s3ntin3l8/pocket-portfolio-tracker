import type {
  AccountHolder,
  IbkrConnection,
  Portfolio,
  TrConnection,
  UserPreferences,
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
  /** Null when the preferences could not be loaded: the FSA parts are hidden, never guessed. */
  taxRegime: "DE" | "ID" | null;
}

export type AccountsResult = AccountsData | DataFailure;

const costBasisOf = (prefs: UserPreferences | null) =>
  prefs?.costBasisMode === "total_paid" ? "total_paid" : "purchase_price";

/** The whole household's net worth, as `/networth` sums it. */
export interface HouseholdTotal {
  netWorth: string;
  displayCurrency: string;
  fxMissingCurrencies: string[];
}

/** For the Settings menu's Accounts tile; null on any failure (the tile then shows counts). */
export async function loadHouseholdTotal(
  prefs: UserPreferences | null,
): Promise<HouseholdTotal | null> {
  try {
    const res = await getNetWorthCached(costBasisOf(prefs), undefined, "max");
    return {
      netWorth: res.netWorth,
      displayCurrency: res.displayCurrency,
      fxMissingCurrencies: res.fxMissingCurrencies ?? [],
    };
  } catch {
    return null;
  }
}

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
  // Preferences first: the valuation uses the saved cost-basis mode, as Holdings does.
  const prefs = await api.getPreferences().catch(() => null);
  const costBasis = costBasisOf(prefs);
  const [netWorth, tr, ibkr] = await Promise.all([
    portfolios.length > 0
      ? getNetWorthCached(costBasis, undefined, "max").catch(() => null)
      : Promise.resolve(null),
    api.getTrConnection().catch(() => null),
    api.getIbkrConnection().catch(() => null),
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
    taxRegime: prefs ? (prefs.taxRegime === "ID" ? "ID" : "DE") : null,
  };
}
