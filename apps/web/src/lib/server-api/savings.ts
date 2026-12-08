import type { Portfolio, SparplanStats } from "@portfolio/api-client";
import {
  getSelectedPortfolioId,
  getServerApi,
  listPortfoliosCached,
  resolveHolderScope,
} from "./_shared";

/**
 * Reports › Savings, per depot (STRUCTURE-reports round 7/8): the savings plans grouped by depot
 * (each group with its own targets) and net contributed per depot. The scope endpoints have no
 * per-depot split (`/sparplan` plans carry no `portfolioId`, `/contributions` no `byPortfolio`),
 * so each depot in scope is read from its own `/portfolios/:id/…` route, in parallel. Those
 * routes answer in the DEPOT's currency (not the user's display currency), so their figures are
 * shown in that currency and never summed or compared across currencies. A depot whose request
 * fails is listed as unavailable, never as zero.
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

  const [planResults, contributionResults, scopePlans] = await Promise.all([
    Promise.allSettled(scopePortfolios.map((p) => api.getPortfolioSparplan(p.id))),
    single
      ? Promise.resolve([])
      : Promise.allSettled(scopePortfolios.map((p) => api.getPortfolioContributions(p.id))),
    // Each depot answers in its own currency. The monthly seed must be in the same currency as
    // `loadContributions`' figures, so it comes from the same kind of route: the depot's when a
    // depot is selected, else the scope's (display currency), even when the scope has one depot.
    selected ? Promise.resolve(null) : api.getSparplan(holderId).catch(() => null),
  ]);

  const plans = scopePortfolios.map((portfolio, i) => {
    const r = planResults[i]!;
    return { portfolio, data: r.status === "fulfilled" ? r.value : null };
  });
  const contributions = contributionResults.map((r, i) => ({
    portfolio: scopePortfolios[i]!,
    netContributed: r.status === "fulfilled" ? r.value.netContributed : null,
    currency: r.status === "fulfilled" ? r.value.displayCurrency : null,
    fxMissingCurrencies: r.status === "fulfilled" ? (r.value.fxMissingCurrencies ?? []) : [],
  }));
  const scopeMonthly = selected
    ? (plans[0]?.data?.activeMonthlyTotalDisplay ?? null)
    : (scopePlans?.activeMonthlyTotalDisplay ?? null);
  return { scopePortfolios, allPortfolios, single, plans, contributions, scopeMonthly };
}
