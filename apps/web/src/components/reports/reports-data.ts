import "server-only";
import { cache } from "react";
import {
  loadIncomeStats,
  loadGoldReport,
  loadTrades,
  loadContributions,
  loadNetworthTaxResult,
  loadTaxYearDetail,
  loadPreferences,
  loadDocuments,
  resolveInboxScope,
  type DocumentsResult,
} from "@/lib/server-api";
import { loadFeesOverview, loadYearLedger } from "@/lib/server-api/years";

/*
 * Request-scoped (React `cache`) loaders behind the Reports overview. Each box streams in
 * behind its own <Suspense> and awaits only the loader it needs, while <ReportsStatus>
 * (failure + FX-missing banners) reads several of them — `cache` makes every consumer in
 * one render share a single in-flight API call, so splitting the page costs no extra
 * requests. The page calls {@link startReportsLoads} first so all fetches overlap.
 */

export const prefsReport = cache(() => loadPreferences());
export const incomeReport = cache(() => loadIncomeStats());
export const contributionsReport = cache(() => loadContributions());
export const goldReport = cache(() => loadGoldReport());
/** The Documents report's inbox read, failure included, so the overview can say a read
 *  failed instead of presenting the failure as no documents. */
export const taxDocumentsReport = cache((): Promise<DocumentsResult> =>
  loadDocuments("tax_report"),
);
/** The depots the documents coverage counts (the same scope as the Documents report). */
export const documentsScopeReport = cache(() => resolveInboxScope());
/** The year ledger (`/networth/years`): the overview's ledger, its year sheet, the Tax box's
 *  lead figure and the page's year span. */
export const yearsReport = cache(() => loadYearLedger());
/** Lifetime fees (`/networth/fees`): the Costs box. */
export const feesReport = cache(() => loadFeesOverview());

/** The user's saved cost-basis mode / tax regime (only trades and tax need them). */
export const costBasisOf = cache(async () => (await prefsReport())?.costBasisMode);
export const taxRegimeOf = cache(async () => (await prefsReport())?.taxRegime ?? "DE");

export const tradesReport = cache(async () => loadTrades(undefined, await costBasisOf()));
export const taxReport = cache(async () => loadNetworthTaxResult(undefined, await taxRegimeOf()));

/**
 * Indonesian final tax per holder (`details.get(id).indonesianFinalTax`, or `failed` for a
 * holder whose load failed), only fetched under the ID regime and when there is a holder to
 * read. `null` otherwise.
 */
export const taxIdDetailReport = cache(async () => {
  if ((await taxRegimeOf()) !== "ID") return null;
  const taxResult = await taxReport();
  const holders = taxResult.status === "ok" ? taxResult.holders : [];
  return holders.length > 0 ? loadTaxYearDetail(holders) : null;
});

/** Fire every independent loader without awaiting, so they run in parallel. */
export function startReportsLoads(): void {
  void yearsReport();
  void feesReport();
  void incomeReport();
  void contributionsReport();
  void goldReport();
  void taxDocumentsReport();
  void documentsScopeReport();
  void tradesReport();
  void taxReport();
}
