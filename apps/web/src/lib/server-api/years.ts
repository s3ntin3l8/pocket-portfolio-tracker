import type { FeesReport, Portfolio, YearLedger } from "@portfolio/api-client";
import { classifyFailure, type DataFailure } from "@/lib/data-status";
import {
  getSelectedPortfolioId,
  getServerApi,
  listPortfoliosCached,
  resolveHolderScope,
} from "./_shared";

/**
 * The Reports overview's own reads (STRUCTURE-reports round 7 §3), in the selected scope like
 * every other report loader: one portfolio → `/portfolios/:id/…`, a holder with two or more
 * depots → `/networth/…?holderId=`, otherwise every portfolio.
 */

export type YearLedgerView =
  | { status: "ok"; data: YearLedger; portfolios: Portfolio[] }
  | { status: "empty" }
  | DataFailure;

export type FeesOverviewView = { status: "ok"; data: FeesReport } | { status: "empty" } | DataFailure;

async function scope() {
  const portfolios = await listPortfoliosCached();
  const wanted = await getSelectedPortfolioId();
  const selected = portfolios.find((p) => p.id === wanted) ?? null;
  const holderId = selected ? undefined : await resolveHolderScope(portfolios);
  const inScope = selected
    ? [selected]
    : holderId
      ? portfolios.filter((p) => p.accountHolderId === holderId)
      : portfolios;
  return { portfolios, selected, holderId, inScope };
}

/** `GET /networth/years` (or `/portfolios/:id/years`): one row per calendar year. The cost
 *  basis is left to the API, which resolves the saved preference (`docs/years.md` "Basis"). */
export async function loadYearLedger(): Promise<YearLedgerView> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  try {
    const { portfolios, selected, holderId, inScope } = await scope();
    if (portfolios.length === 0) return { status: "empty" };
    const data = selected
      ? await api.getPortfolioYears(selected.id)
      : await api.getNetworthYears(holderId);
    return { status: "ok", data, portfolios: inScope };
  } catch (err) {
    return classifyFailure(err);
  }
}

/** `GET /networth/fees` (or `/portfolios/:id/fees`), lifetime: the hub's Costs box reads this
 *  year's `byYear` row and the lifetime `total`. */
export async function loadFeesOverview(): Promise<FeesOverviewView> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  try {
    const { portfolios, selected, holderId } = await scope();
    if (portfolios.length === 0) return { status: "empty" };
    const data = selected
      ? await api.getPortfolioFees(selected.id)
      : await api.getNetworthFees(holderId);
    return { status: "ok", data };
  } catch (err) {
    return classifyFailure(err);
  }
}
