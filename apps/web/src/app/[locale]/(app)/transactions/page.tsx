import { retryAfterOf, type DataFailureStatus } from "@/lib/data-status";
import { DataState } from "@/components/data-state";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Plus, Receipt } from "lucide-react";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { collectFxMissing } from "@/lib/fx-missing";
import { EmptyState } from "@/components/empty-state";
import { TransactionsTable, type TxRow } from "@/components/transactions-table";
import { ExportTransactionsButton } from "@/components/export-transactions-button";
import { ExportDocumentsButton } from "@/components/export-documents-button";
import { AddTransactionMenu } from "@/components/add-transaction-menu";
import { RecentImportsSection } from "@/components/recent-imports-section";
import { WaitingImportsSection } from "@/components/waiting-imports-section";
import { PageHeader } from "@/components/page-header";
import { PortfolioFormDialog } from "@/components/portfolio-form-dialog";
import { Button } from "@/components/ui/button";
import { redirect } from "@/i18n/navigation";
import {
  loadImports,
  loadPortfoliosList,
  loadNetworthTransactionsPaginated,
  loadTransactionsAcrossPortfolios,
  loadTransactionsPaginated,
  loadMe,
} from "@/lib/server-api";
import {
  getScopeSelection,
  resolveEffectiveScope,
  loadHolderTransactions,
  loadScopeAnomalies,
} from "@/lib/server-api/_shared";
import type { Anomaly } from "@portfolio/api-client";

const TIMING = typeof process !== "undefined" && process.env?.TIMING_ENABLED === "true";
const PAGE_SIZE = 25;

export default async function TransactionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<{
    page?: string;
    type?: string;
    year?: string;
    q?: string;
    status?: string;
    tx?: string | string[];
  }>;
}) {
  // eslint-disable-next-line react-hooks/purity
  const t0 = TIMING ? performance.now() : 0;
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Transactions");
  const te = await getTranslations("Empty");
  const tf = await getTranslations("PortfolioForm");

  // The scope of this ledger: one portfolio, one holder's portfolios, or the
  // all-portfolios aggregate. It is resolved as a discriminated value — asking for "the
  // selected portfolio" answers null for BOTH "all portfolios" and "a holder scope", and
  // that conflation is what made this page aggregate a holder scope (audit R4-C1).
  const scope = await getScopeSelection();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp?.page ?? "1"));
  const typeFilter = (sp?.type as string) ?? undefined;
  const yearFilter = (sp?.year as string) ?? undefined;
  const searchQuery = (sp?.q as string) ?? undefined;
  const statusFilter = sp?.status === "draft" ? "draft" : undefined;
  const rawTx = Array.isArray(sp?.tx) ? sp.tx[0] : sp?.tx;
  const txId = rawTx?.trim() || undefined;

  // Fire ALL API calls immediately — no serial dependency on portfolios.
  const importsPromise = loadImports();
  const portfolioListPromise = loadPortfoliosList();
  const txLookupPromise = txId ? loadTransactionsAcrossPortfolios(txId) : null;
  // A portfolio scope's ledger request starts now too; only if it fails does the page
  // check the portfolio list to tell a deleted portfolio (stale cookie / bookmark) from a
  // real API failure, then fall back to the aggregate ledger.
  const scopedPortfolio =
    scope.kind === "portfolio"
      ? {
          portfolioId: scope.portfolioId,
          result: Promise.all([
            loadTransactionsPaginated(
              scope.portfolioId,
              page,
              PAGE_SIZE,
              undefined,
              typeFilter,
              yearFilter,
              searchQuery,
              undefined,
              statusFilter,
            ),
            loadScopeAnomalies(scope),
          ]),
        }
      : null;

  // Every execution path assigns this before it is read; the initializer only satisfies
  // definite-assignment analysis through the scope branches.
  let status: "ok" | DataFailureStatus = "unavailable";
  let retryAfter: number | null = null;
  let rows: TxRow[] = [];
  let total = 0;
  let txSummary: {
    totalInvested: string;
    totalProceeds: string;
    totalIncome: string;
    fxMissingCurrencies?: string[];
  } | null = null;
  let txYears: string[] = [];
  let draftCount: number | undefined;
  let monthCounts: Record<string, number> | undefined;
  let singlePortfolio: { id: string; name: string; documentRetention: boolean } | null = null;
  let anomalies: Anomaly[] | null = null;
  let scopeCurrency = "IDR";

  const me = await loadMe();
  const isAdmin = Boolean(me?.isAdmin);

  // A holder scope only counts for a holder that owns ≥2 portfolios (the switcher's rule) —
  // the same qualification every other scope-aware page applies. Resolving it needs the
  // portfolio list, so only this branch waits for it.
  let effectiveScope =
    scope.kind === "holder"
      ? await resolveEffectiveScope((await portfolioListPromise).portfolios)
      : scope;

  let portfolioLedgerResolved = false;

  if (scopedPortfolio) {
    const [txResult, anomalyResult] = await scopedPortfolio.result;
    // An unknown portfolio id (a depot deleted on another device, a stale `pf` cookie or
    // bookmark) answers 404. Conclude it is unknown only from a portfolio list that LOADED
    // without the id: a list that failed to load, or one that still contains it (a real API
    // failure of an existing portfolio), keeps the failure state.
    const listResult = txResult.status === "ok" ? null : await portfolioListPromise;
    const portfolioIsGone =
      listResult?.status === "ok" &&
      !listResult.portfolios.some((p) => p.id === scopedPortfolio.portfolioId);
    if (portfolioIsGone) {
      // Treat the scope as the aggregate: the same ledger a scope-less request renders.
      effectiveScope = { kind: "all" };
    } else {
      status = txResult.status;
      retryAfter = retryAfterOf(txResult);
      if (txResult.status === "ok") {
        rows = txResult.rows;
        total = txResult.total;
        txSummary = txResult.summary ?? null;
        txYears = txResult.years ?? [];
        draftCount = txResult.draftCount;
        monthCounts = txResult.monthCounts;
      }
      anomalies = anomalyResult;
      portfolioLedgerResolved = true;
    }
  }

  // A holder scope resolves to the aggregate when its holder owns one portfolio; a gone
  // portfolio scope was rewritten to the aggregate above. Either way the remaining paths
  // share the holder and aggregate branches below.
  if (!portfolioLedgerResolved) {
    if (effectiveScope.kind === "holder") {
      // A holder scope lists the holder's own portfolios only — never the other holders'
      // rows. The loader hands back the holder's COMPLETE filtered set (the table pages
      // through it itself), so no unscoped request can slip into this ledger.
      scopeCurrency = me?.displayCurrency ?? "IDR";
      const [txResult, anomalyResult] = await Promise.all([
        loadHolderTransactions(effectiveScope.holderId, {
          type: typeFilter,
          year: yearFilter,
          q: searchQuery,
          status: statusFilter,
          convertTo: scopeCurrency,
        }),
        loadScopeAnomalies(effectiveScope),
      ]);
      status = txResult.status;
      retryAfter = retryAfterOf(txResult);
      if (txResult.status === "ok") {
        rows = txResult.rows;
        total = txResult.total;
        txSummary = null;
        txYears = txResult.years;
        // The holder loader returns the complete filtered set, so counting drafts over it is exact
        // (and lets the table drop an empty `?status=draft` once the last draft is resolved).
        draftCount = txResult.rows.filter((r) => r.status === "draft").length;
        monthCounts = txResult.monthCounts;
      }
      anomalies = anomalyResult;
    } else {
      const [result, anomalyResult] = await Promise.all([
        loadNetworthTransactionsPaginated(
          page,
          PAGE_SIZE,
          typeFilter,
          yearFilter,
          searchQuery,
          undefined,
          statusFilter,
        ),
        loadScopeAnomalies(effectiveScope),
      ]);
      status = result.status;
      retryAfter = retryAfterOf(result);
      rows = result.rows;
      total = result.total;
      if (result.status === "ok") {
        txSummary = result.summary ?? null;
        txYears = result.years ?? [];
        draftCount = result.draftCount;
        monthCounts = result.monthCounts;
      }
      scopeCurrency = me?.displayCurrency ?? "IDR";
      anomalies = anomalyResult;
    }
  }

  // Newest first (already ordered by the backend for paginated queries).
  rows = [...rows].sort((a, b) => b.executedAt.localeCompare(a.executedAt));

  // Deep-linked transaction (`?tx=<id>`): prefer the current scope's row (already converted to
  // `scopeCurrency`); fall back to an across-portfolios lookup so rows on later pages or in
  // other scopes still open. An unknown or foreign id leaves `initialDetailTx` null (no error).
  let initialDetailTx: TxRow | null = txId ? (rows.find((r) => r.id === txId) ?? null) : null;
  if (!initialDetailTx && txLookupPromise) {
    const txLookup = await txLookupPromise;
    if (txLookup.status === "ok") {
      initialDetailTx = txLookup.transactions.find((r) => r.id === txId) ?? null;
    }
  }

  // Portfolio metadata from the parallel-fetched list.
  const { portfolios: portfolioList } = await portfolioListPromise;
  const selectedId = effectiveScope.kind === "portfolio" ? effectiveScope.portfolioId : null;
  if (selectedId) {
    const selected = portfolioList.find((p) => p.id === selectedId);
    if (selected) {
      singlePortfolio = {
        id: selected.id,
        name: selected.name,
        documentRetention: selected.documentRetention,
      };
      scopeCurrency = selected.baseCurrency;
    }
  }

  // The Portfolio column belongs to every scope that spans more than one portfolio: the
  // aggregate and a holder with several portfolios.
  const showPortfolio = effectiveScope.kind !== "portfolio";

  // How many rows the server would still serve for this scope. It is 0 under a holder
  // scope: the whole scope is loaded here, and the table's two client-side "give me more"
  // paths — "load more" and "select all matching" — both ask the API for rows BEYOND what
  // the table was handed. Those endpoints have no holder filter, so offering them would
  // pull in other holders' transactions. The loaded set is complete, so nothing is lost.
  const serverRemainder = effectiveScope.kind === "holder" ? 0 : total;

  // Import history is embedded here (the standalone /import route was retired). Shown as
  // a collapsed section whenever any imports exist — including for a portfolio that has
  // only pending drafts and no confirmed transactions yet.
  const importsResult = await importsPromise;
  const imports = importsResult.status === "ok" ? importsResult.data : [];

  if (TIMING) {
    // eslint-disable-next-line react-hooks/purity
    const durationMs = performance.now() - t0;
    console.log(
      JSON.stringify({
        level: "info",
        msg: `[timing] TransactionsPage data fetch`,
        durationMs: Math.round(durationMs * 100) / 100,
        scope: effectiveScope.kind,
        page,
        transactionCount: rows.length,
        total,
      }),
    );
  }

  const waitingSection =
    imports.length > 0 ? (
      <WaitingImportsSection items={imports} scope={effectiveScope} portfolios={portfolioList} />
    ) : null;

  const importsSection =
    imports.length > 0 ? <RecentImportsSection items={imports} portfolios={portfolioList} /> : null;

  // Export moved out of the heading into the table's filter toolbar (it exports the
  // table, so it belongs next to the table's own search/filters, right of the search
  // input) — same treatment as Holdings. Adding is handled by the global add-entry menu
  // in the app-shell header, so no Add button lives here either.
  const actions = (
    <>
      {/* The server's export of every row matching the list's filters, not the loaded page. */}
      <ExportTransactionsButton
        filters={{
          portfolioId: effectiveScope.kind === "portfolio" ? effectiveScope.portfolioId : undefined,
          holderId: effectiveScope.kind === "holder" ? effectiveScope.holderId : undefined,
          type: typeFilter,
          year: yearFilter,
          q: searchQuery,
          status: statusFilter,
        }}
        label={t("exportCsv")}
        disabled={rows.length === 0}
        iconOnly
        className="shrink-0"
      />
      {singlePortfolio?.documentRetention && (
        <ExportDocumentsButton
          portfolioId={singlePortfolio.id}
          portfolioName={singlePortfolio.name}
          label={t("exportDocuments")}
          iconOnly
          className="shrink-0"
        />
      )}
    </>
  );

  const heading = <PageHeader title={t("title")} titleHidden />;

  // No page-number navigation — replaced with a "Load more" button inside the table
  // component that fetches the next server page and appends progressively.

  if (status !== "ok") {
    return (
      <div className="space-y-5">
        {heading}
        <DataState status={status} retryAfter={retryAfter} />
      </div>
    );
  }

  // `?status=draft` with no draft left (the last one was just resolved, or a stale deep link):
  // drop the filter here, so there is no empty frame. The table has the same rule in an effect,
  // but it is not mounted when the filtered list has no rows. `page` goes with it (new row set).
  if (statusFilter === "draft" && draftCount === 0) {
    const query = Object.fromEntries(
      Object.entries(sp ?? {}).filter(([key]) => key !== "status" && key !== "page"),
    );
    redirect({ href: { pathname: "/transactions", query }, locale });
  }

  if (rows.length === 0) {
    const hasActiveFilter =
      typeFilter || yearFilter || searchQuery || statusFilter || initialDetailTx != null;
    // When a filter/search is active, fall through to the table — it shows its own
    // "No transactions match your search" message with the filter controls still visible.
    if (!hasActiveFilter) {
      // Zero portfolios: there is nothing to add a transaction TO (the form would open
      // with `portfolioId=""`), so the CTA is "create a portfolio", not "add".
      if (portfolioList.length === 0) {
        return (
          <div className="space-y-5">
            {heading}
            {waitingSection}
            <EmptyState
              headingLevel={2}
              icon={Receipt}
              title={te("noPortfolioTitle")}
              description={te("noPortfolioBody")}
              action={
                <PortfolioFormDialog
                  mode="create"
                  trigger={
                    <Button>
                      <Plus className="size-4" />
                      {tf("new")}
                    </Button>
                  }
                />
              }
            />
          </div>
        );
      }
      return (
        <div className="space-y-5">
          {heading}
          {waitingSection}
          <EmptyState
            headingLevel={2}
            icon={Receipt}
            title={te("noTransactionsTitle")}
            description={te("noTransactionsBody")}
            action={<AddTransactionMenu isAdmin={isAdmin} />}
          />
          {importsSection}
        </div>
      );
    }
  }

  // Currencies with no FX rate (audit B2): excluded from the converted totals; rows in
  // them stay in their native currency.
  const fxMissing = collectFxMissing(
    txSummary,
    rows.filter((r) => r.fxMissing).map((r) => r.currency),
  );

  return (
    <div className="space-y-5">
      {heading}
      <FxMissingBanner currencies={fxMissing} />
      {waitingSection}
      <TransactionsTable
        rows={rows}
        showPortfolio={showPortfolio}
        anomalies={anomalies ?? []}
        portfolios={portfolioList}
        scopeCurrency={scopeCurrency}
        summary={txSummary}
        years={txYears}
        typeFilter={typeFilter}
        yearFilter={yearFilter}
        searchQuery={searchQuery}
        portfolioId={singlePortfolio?.id ?? undefined}
        total={serverRemainder}
        statusFilter={statusFilter}
        draftCount={draftCount}
        monthCounts={monthCounts}
        actions={actions}
        initialDetailTx={initialDetailTx}
      />
      {importsSection}
    </div>
  );
}
