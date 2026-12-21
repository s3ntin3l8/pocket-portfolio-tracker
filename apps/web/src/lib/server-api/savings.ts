import type { Portfolio, SparplanStats } from "@portfolio/api-client";
import {
  getContributionsCached,
  getSelectedPortfolioId,
  getServerApi,
  listPortfoliosCached,
  resolveHolderScope,
} from "./_shared";

/**
 * Reports › Savings, per depot (STRUCTURE-reports round 7/8): the savings plans grouped by depot
 * (each group with its own targets) and net contributed per depot. In multi-depot scopes (`all`
 * or `h:<id>`), both come from the scope endpoints' `byPortfolio` splits in the user's display
 * currency — zero per-depot requests. When a single depot is selected (`p:<id>`), plans come
 * from that depot's own `/portfolios/:id/sparplan`. A depot missing from the scope response is
 * listed as unavailable, never as zero.
 */

export interface SavingsDepotPlans {
  portfolio: Portfolio;
  /** Null when this depot's plans could not be read. */
  data: SparplanStats | null;
}

export interface SavingsDepotContribution {
  portfolio: Portfolio;
  /** Decimal string in `currency`; null when this depot's figures could not be read. */
  netContributed: string | null;
  currency: string | null;
  /** Amounts in these currencies are left out of this depot's figure. */
  fxMissingCurrencies: string[];
}

export interface SavingsDepotsData {
  /** The scope's depots, in list order. */
  scopePortfolios: Portfolio[];
  /** Every depot: codes are assigned over the full list, so a depot keeps its code. */
  allPortfolios: Portfolio[];
  /** True when the scope is one depot (plans are not grouped). */
  single: boolean;
  plans: SavingsDepotPlans[];
  /** Empty for a single-depot scope (the strip already is that depot). */
  contributions: SavingsDepotContribution[];
  /** The scope's active plans per month in the display currency (`/sparplan`'s
   *  `activeMonthlyTotalDisplay`): the projection's monthly seed. Null when unavailable. */
  scopeMonthly: string | null;
}

export async function loadSavingsDepots(): Promise<SavingsDepotsData | null> {
  const api = await getServerApi();
  if (!api) return null;
  let allPortfolios: Portfolio[];
  try {
    allPortfolios = await listPortfoliosCached();
  } catch {
    return null;
  }
  const wanted = await getSelectedPortfolioId();
  const selected = allPortfolios.find((p) => p.id === wanted) ?? null;
  const holderId = selected ? undefined : await resolveHolderScope(allPortfolios);
  const scopePortfolios = selected
    ? [selected]
    : holderId
      ? allPortfolios.filter((p) => p.accountHolderId === holderId)
      : allPortfolios;
  const single = scopePortfolios.length === 1;

  const [singlePlans, scopePlans, scopeContributions] = selected
    ? await Promise.all([
        api.getPortfolioSparplan(selected.id).catch(() => null),
        Promise.resolve(null),
        Promise.resolve(null),
      ])
    : await Promise.all([
        Promise.resolve(null),
        api.getSparplan(holderId).catch(() => null),
        single ? Promise.resolve(null) : getContributionsCached(holderId).catch(() => null),
      ]);

  const plansByPortfolio = new Map(
    (scopePlans?.byPortfolio ?? []).map(({ portfolioId, ...stats }) => [portfolioId, stats]),
  );
  const plans: SavingsDepotPlans[] = selected
    ? [{ portfolio: selected, data: singlePlans }]
    : scopePortfolios.map((portfolio) => ({
        portfolio,
        data: plansByPortfolio.get(portfolio.id) ?? null,
      }));

  const contributionsByPortfolio = new Map(
    (scopeContributions?.byPortfolio ?? []).map((b) => [b.portfolioId, b]),
  );
  const displayCurrency = scopeContributions?.displayCurrency ?? null;
  const contributions: SavingsDepotContribution[] =
    selected || single
      ? []
      : scopePortfolios.map((portfolio) => {
          const entry = contributionsByPortfolio.get(portfolio.id);
          return {
            portfolio,
            netContributed: entry ? entry.netContributed : null,
            currency: entry ? displayCurrency : null,
            fxMissingCurrencies: entry ? entry.fxMissingCurrencies : [],
          };
        });

  const scopeMonthly = selected
    ? (singlePlans?.activeMonthlyTotalDisplay ?? null)
    : (scopePlans?.activeMonthlyTotalDisplay ?? null);
  return { scopePortfolios, allPortfolios, single, plans, contributions, scopeMonthly };
}
