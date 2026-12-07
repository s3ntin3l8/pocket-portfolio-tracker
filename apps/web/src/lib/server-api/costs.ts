import type { ApiClient, FeesReport, Portfolio, Transaction } from "@portfolio/api-client";
import { classifyFailure, type DataFailure } from "@/lib/data-status";
import { countsAsCost } from "@/lib/reports/costs";
import { getServerApi, listPortfoliosCached, resolveEffectiveScope } from "./_shared";

/** The API caps one list page at 100 rows. */
const PAGE_SIZE = 100;
/** At most this many cost rows are read for the ledger (newest first). A year rarely has more;
 *  "All years" on a long history may, and the ledger then says it shows the latest ones. */
export const COSTS_MAX_ROWS = 500;
/** Instruments named by the breakdown but absent from the loaded rows (a loan's legs count on
 *  the instrument they financed) are looked up one by one, at most this many. */
const MAX_LOOKUPS = 40;

export interface CostsInstrument {
  symbol: string;
  name: string;
}

export interface CostsReportData {
  status: "ok";
  report: FeesReport;
  /** Rows that carried a cost in the chosen year (or every year), newest first, at most
   *  `COSTS_MAX_ROWS`. Null when the list could not be read: the report still renders. */
  rows: Transaction[] | null;
  /** How many cost rows match in all (the ledger's "the latest 8 of 28"). */
  rowsTotal: number;
  /** The scope's depots (`byPortfolio` names), and every depot (codes are assigned over the
   *  full list, so a depot keeps its code whatever the scope). */
  scopePortfolios: Portfolio[];
  allPortfolios: Portfolio[];
  /** Symbol and name per instrument id of `byInstrument` and the rows. */
  instruments: Record<string, CostsInstrument>;
}

export type CostsReportResult = CostsReportData | DataFailure;

async function readPages(
  read: (page: number) => Promise<{ rows: Transaction[]; total: number }>,
): Promise<{ rows: Transaction[]; total: number }> {
  const first = await read(1);
  const rows = [...first.rows];
  const pages = Math.min(
    Math.ceil((first.total ?? 0) / PAGE_SIZE),
    Math.ceil(COSTS_MAX_ROWS / PAGE_SIZE),
  );
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, pages - 1) }, (_, i) => read(i + 2)),
  );
  for (const page of rest) rows.push(...page.rows);
  return { rows, total: first.total ?? rows.length };
}

async function loadRows(
  api: ApiClient,
  scope:
    | { kind: "all" }
    | { kind: "portfolio"; portfolioId: string }
    | { kind: "holder"; ids: string[] },
  year: string | undefined,
): Promise<{ rows: Transaction[]; total: number }> {
  const fee = { hasFees: true } as const;
  const portfolioPages = (id: string) =>
    readPages((page) =>
      api.listTransactionsPaginated(
        id,
        page,
        PAGE_SIZE,
        undefined,
        undefined,
        year,
        undefined,
        undefined,
        undefined,
        undefined,
        fee,
      ),
    );
  if (scope.kind === "portfolio") return portfolioPages(scope.portfolioId);
  if (scope.kind === "all") {
    return readPages((page) =>
      api.listNetworthTransactionsPaginated(
        page,
        PAGE_SIZE,
        undefined,
        year,
        undefined,
        undefined,
        undefined,
        fee,
      ),
    );
  }
  // A holder scope: the aggregate list has no holder filter, so merge the holder's depots.
  const lists = await Promise.all(scope.ids.map(portfolioPages));
  const rows = lists
    .flatMap((l) => l.rows)
    .sort((a, b) => b.executedAt.localeCompare(a.executedAt) || b.id.localeCompare(a.id))
    .slice(0, COSTS_MAX_ROWS);
  return { rows, total: lists.reduce((n, l) => n + l.total, 0) };
}

/**
 * The Costs report for the current scope (docs/fees.md): `GET /networth/fees` (all portfolios,
 * or one holder's) or `GET /portfolios/:id/fees`, with `?year=` for the breakdowns (null =
 * lifetime), plus the rows that carried a cost in that year (`hasFees=true`).
 */
export async function loadCostsReport(year: number | null): Promise<CostsReportResult> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  let allPortfolios: Portfolio[];
  try {
    allPortfolios = await listPortfoliosCached();
  } catch (err) {
    return classifyFailure(err);
  }
  const scope = await resolveEffectiveScope(allPortfolios);
  const y = year ?? undefined;
  const yearParam = year == null ? undefined : String(year);

  const portfolioId =
    scope.kind === "portfolio" && allPortfolios.some((p) => p.id === scope.portfolioId)
      ? scope.portfolioId
      : null;
  const holderId = scope.kind === "holder" ? scope.holderId : undefined;
  const scopePortfolios = portfolioId
    ? allPortfolios.filter((p) => p.id === portfolioId)
    : holderId
      ? allPortfolios.filter((p) => p.accountHolderId === holderId)
      : allPortfolios;

  const rowsScope = portfolioId
    ? ({ kind: "portfolio", portfolioId } as const)
    : holderId
      ? ({ kind: "holder", ids: scopePortfolios.map((p) => p.id) } as const)
      : ({ kind: "all" } as const);

  const [reportResult, rowsResult] = await Promise.allSettled([
    portfolioId ? api.getPortfolioFees(portfolioId, y) : api.getNetworthFees(holderId, y),
    loadRows(api, rowsScope, yearParam),
  ]);
  if (reportResult.status === "rejected") return classifyFailure(reportResult.reason);
  const report = reportResult.value;
  // The list also shows drafts and archived rows, which the report leaves out: drop them, and
  // from the count too (exact when every row was read; past the cap, the loaded ones only).
  const loaded = rowsResult.status === "fulfilled" ? rowsResult.value : null;
  const rows = loaded ? loaded.rows.filter(countsAsCost) : null;
  const rowsTotal = loaded ? loaded.total - (loaded.rows.length - (rows?.length ?? 0)) : 0;

  const instruments: Record<string, CostsInstrument> = {};
  for (const tx of rows ?? []) {
    if (tx.instrumentId && tx.instrument && !instruments[tx.instrumentId]) {
      instruments[tx.instrumentId] = {
        symbol: tx.instrument.symbol,
        name: tx.instrument.displayName ?? tx.instrument.name,
      };
    }
  }
  const missing = report.byInstrument
    .map((r) => r.instrumentId)
    .filter((id): id is string => id !== null && !instruments[id])
    .slice(0, MAX_LOOKUPS);
  const looked = await Promise.allSettled(missing.map((id) => api.getInstrument(id)));
  looked.forEach((r, i) => {
    if (r.status === "fulfilled") {
      instruments[missing[i]!] = {
        symbol: r.value.symbol,
        name: r.value.displayName ?? r.value.name,
      };
    }
  });

  return { status: "ok", report, rows, rowsTotal, scopePortfolios, allPortfolios, instruments };
}
