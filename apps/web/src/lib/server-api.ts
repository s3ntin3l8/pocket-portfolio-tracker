import { cache } from "react";

// Barrel re-exports
export * from "./server-api/account-holders";
export * from "./server-api/accounts";
export * from "./server-api/admin";
export * from "./server-api/connections";
export * from "./server-api/documents";
export * from "./server-api/insights";
export * from "./server-api/instruments";
export * from "./server-api/networth";
export * from "./server-api/portfolios";
export * from "./server-api/tax";
export * from "./server-api/transactions";
export * from "./server-api/user";
export { classifyFailure, type DataFailure, type DataFailureStatus } from "@/lib/data-status";

// Re-export shared types/helpers used directly by consumers
export {
  getSelectedPortfolioId,
  getRawScope,
  resolveSelection,
  type Scope,
  type Selection,
  type NetWorthResult,
  type PortfolioWithValue,
  type PortfolioResult,
  type HoldingsView,
  type TransactionWithPortfolio,
  type InstrumentDetail,
  type InstrumentScope,
  type InsightsView,
  type TaxDisposalLot,
  type TaxDisposalRow,
  type TaxDividendRow,
  type TaxCurrencyTotal,
  type TaxYearDetail,
  type TaxSummaryHolderWithCarryForward,
  type HolderTransactionsOptions,
  type HolderTransactionsView,
  loadHoldings,
  loadAnomalies,
  loadNetworthAnomalies,
  loadHolderAnomalies,
  loadScopeAnomalies,
  loadHolderTransactions,
} from "./server-api/_shared";

// Remaining functions not extracted into domain modules
import { classifyFailure, type DataFailure } from "@/lib/data-status";
import type {
  PerformancePoint,
  ContributionStats,
  SparplanStats,
  TradeLog,
  TradeMethod,
  IncomeStats,
  GoldReport,
} from "@portfolio/api-client";
import {
  getServerApi,
  getContributionsCached,
  listPortfoliosCached,
  getSelectedPortfolioId,
  getScopeSelection,
  loadScopeAnomalies,
  resolveEffectiveScope,
  resolveHolderScope,
} from "./server-api/_shared";

/** Summary for the Activity nav badge in the app layout: how many anomalies need review and
 *  (one ink badge whatever the severity). Same scope as the Activity page — the
 *  selected portfolio, the selected holder's portfolios, or the aggregate. Backed by the
 *  scope's `cache()`d loaders, so it costs one API call per request that the page itself then
 *  reuses — nothing is cached across requests. A failed fetch yields no badge rather than a
 *  misleading zero. */
export const loadAnomalyBadge = cache(async (): Promise<{ count: number }> => {
  const scope = await getScopeSelection();
  // A holder scope only counts for a holder that owns ≥2 portfolios (the switcher's rule) —
  // below that the page renders the aggregate, so the badge has to count the aggregate too.
  // Counting the holder's own portfolio instead is how the badge and the page it labels came
  // to disagree about what "needs review" means.
  const effectiveScope =
    scope.kind === "holder" ? await resolveEffectiveScope(await listPortfoliosCached()) : scope;
  const anomalies = await loadScopeAnomalies(effectiveScope);
  return { count: anomalies?.filter((a) => !a.dismissed).length ?? 0 };
});

export type ContributionsView =
  | { status: "ok"; data: ContributionStats; valueHistory: PerformancePoint[] }
  | { status: "empty" }
  | DataFailure;

export async function loadContributions(): Promise<ContributionsView> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  try {
    const portfolios = await listPortfoliosCached();
    if (portfolios.length === 0) return { status: "empty" };
    const wanted = await getSelectedPortfolioId();
    const selected = portfolios.find((p) => p.id === wanted);
    const holderId = selected ? undefined : await resolveHolderScope(portfolios);
    const data = selected
      ? await api.getPortfolioContributions(selected.id)
      : await getContributionsCached(holderId);
    let valueHistory: PerformancePoint[] = [];
    try {
      valueHistory = (
        selected
          ? await api.getPortfolioHistory(selected.id, "all")
          : await api.getNetWorthHistory("all", holderId ? { holderId } : undefined)
      ) as PerformancePoint[];
    } catch {
      // History unavailable — chart degrades gracefully.
    }
    return { status: "ok", data, valueHistory };
  } catch (err) {
    return classifyFailure(err);
  }
}

export type SparplanView =
  | { status: "ok"; data: SparplanStats; portfolioId: string | null }
  | { status: "empty" }
  | DataFailure;

export async function loadSparplan(): Promise<SparplanView> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  try {
    const portfolios = await listPortfoliosCached();
    if (portfolios.length === 0) return { status: "empty" };
    const wanted = await getSelectedPortfolioId();
    const selected = portfolios.find((p) => p.id === wanted);
    const holderId = selected ? undefined : await resolveHolderScope(portfolios);
    const data = selected
      ? await api.getPortfolioSparplan(selected.id)
      : await api.getSparplan(holderId);
    return { status: "ok", data, portfolioId: selected?.id ?? null };
  } catch (err) {
    return classifyFailure(err);
  }
}

export type TradeLogView = { status: "ok"; data: TradeLog } | { status: "empty" } | DataFailure;

export async function loadTrades(
  method: TradeMethod = "average",
  costBasis?: "purchase_price" | "total_paid",
): Promise<TradeLogView> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  try {
    const portfolios = await listPortfoliosCached();
    if (portfolios.length === 0) return { status: "empty" };
    const wanted = await getSelectedPortfolioId();
    const selected = portfolios.find((p) => p.id === wanted);
    const holderId = selected ? undefined : await resolveHolderScope(portfolios);
    const data = selected
      ? await api.getTrades(selected.id, method, costBasis)
      : await api.getNetWorthTrades(method, costBasis, holderId);
    return { status: "ok", data };
  } catch (err) {
    return classifyFailure(err);
  }
}

export type IncomeStatsView =
  { status: "ok"; data: IncomeStats } | { status: "empty" } | DataFailure;

export async function loadIncomeStats(): Promise<IncomeStatsView> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  try {
    const portfolios = await listPortfoliosCached();
    if (portfolios.length === 0) return { status: "empty" };
    const wanted = await getSelectedPortfolioId();
    const selected = portfolios.find((p) => p.id === wanted);
    const holderId = selected ? undefined : await resolveHolderScope(portfolios);
    const data = selected
      ? await api.getPortfolioIncome(selected.id)
      : await api.getIncome(holderId);
    return { status: "ok", data };
  } catch (err) {
    return classifyFailure(err);
  }
}

export type GoldReportView = { status: "ok"; data: GoldReport } | { status: "empty" } | DataFailure;

export async function loadGoldReport(): Promise<GoldReportView> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  try {
    const portfolios = await listPortfoliosCached();
    if (portfolios.length === 0) return { status: "empty" };
    const wanted = await getSelectedPortfolioId();
    const selected = portfolios.find((p) => p.id === wanted);
    const holderId = selected ? undefined : await resolveHolderScope(portfolios);
    const raw = selected ? await api.getPortfolioGold(selected.id) : await api.getGold(holderId);
    // Skew-safe defaults when web is ahead of the API during a rolling restart.
    const data: GoldReport = {
      ...raw,
      ...(raw.totals
        ? {
            totals: {
              ...raw.totals,
              outstandingTotalByCurrency:
                raw.totals.outstandingTotalByCurrency ?? raw.totals.outstandingByCurrency ?? {},
              outstandingDisplay: raw.totals.outstandingDisplay ?? null,
            },
          }
        : {}),
      holdings: (raw.holdings ?? []).map((h) => ({ ...h, priceAsOf: h.priceAsOf ?? null })),
      plans: (raw.plans ?? []).map((p) => ({
        ...p,
        outstandingTotal: p.outstandingTotal ?? p.outstandingPrincipal,
      })),
    };
    return { status: "ok", data };
  } catch (err) {
    return classifyFailure(err);
  }
}
