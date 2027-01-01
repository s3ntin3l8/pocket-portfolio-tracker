"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter, usePathname } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import { ListFilter } from "lucide-react";
import { useRegisterPageCommands } from "@/components/page-commands";
import { useApiClient } from "@/lib/api";
import { Spinner } from "@/components/ui/spinner";
import { ReconciliationBannerGroup } from "@/components/reconciliation-banner-group";
import {
  bannerAnomalies,
  reconciliationItems as buildReconciliationItems,
  type AnomalyTranslator,
} from "@/lib/utils";
import { useTableSort } from "@/lib/table-sort";
import { useLongPressSelect } from "@/lib/use-long-press-select";
import { toast } from "sonner";
import { TransactionDetailSheet } from "@/components/transaction-detail-sheet";
import { EditTransactionSheet } from "@/components/edit-transaction-sheet";
import type { Anomaly } from "@portfolio/api-client";
import type { PickablePortfolio } from "@/components/portfolio-picker";

import type { TxRow } from "./transactions-table/types";
import { TX_COLS } from "./transactions-table/utils";
import { AnomalyBanner } from "./transactions-table/banners";
import { FilterBar } from "./transactions-table/filter-bar";
import { SelectionBar } from "./transactions-table/selection-bar";
import { clearAssistantReturn } from "@/lib/assistant-return";
import type { SelectionEntry } from "./transactions-table/bulk";
import { useBatchActions } from "./transactions-table/batch-actions";
import { ReassignMergeDialogs } from "./transactions-table/reassign-merge";
import { DesktopTable } from "./transactions-table/desktop";
import { selectAllState } from "@/lib/select-all-state";
import { syncUrlParams } from "@/lib/url-state";
import { MobileView } from "./transactions-table/mobile";
import { ActivitySummary, activitySummaryModel } from "./transactions-table/summary";
import { depotOptionsFor, type CodedPortfolio } from "./transactions-table/row-parts";
import { LoadMoreSection } from "./transactions-table/load-more";
import {
  useAnomalyMap,
  useTransactionUrlNav,
  useTransactionBanners,
  useTransactionPagination,
  useFlaggedRows,
  buildTransactionHref,
} from "./transactions-table/hooks";

export type { TxRow } from "./transactions-table/types";
export { SOURCE_ICON } from "./transactions-table/types";
export {
  txAmount,
  txNetAmount,
  txAmountDisplay,
  txNetAmountDisplay,
} from "./transactions-table/utils";

const PAGE_SIZE = 25;

export function TransactionsTable({
  rows,
  showPortfolio = false,
  anomalies = [],
  portfolios = [],
  showFilterBanners = true,
  scopeCurrency = "IDR",
  summary = null,
  years = [],
  typeFilter,
  yearFilter: yearFilterProp,
  searchQuery,
  portfolioId,
  total,
  instrumentId,
  statusFilter,
  draftCount: serverDraftCount,
  monthCounts,
  actions,
  heading,
  listLabel,
  initialDetailTx = null,
}: {
  rows: TxRow[];
  showPortfolio?: boolean;
  anomalies?: Anomaly[];
  /** Every portfolio (not just the scope's), so depot codes stay stable across scopes; the
   *  page passes the full list, which carries the code fields. */
  portfolios?: (PickablePortfolio & CodedPortfolio)[];
  showFilterBanners?: boolean;
  scopeCurrency?: string;
  summary?: {
    totalInvested: string | null;
    totalProceeds: string | null;
    totalIncome: string | null;
  } | null;
  years?: string[];
  typeFilter?: string;
  yearFilter?: string;
  searchQuery?: string;
  portfolioId?: string;
  total?: number;
  instrumentId?: string;
  /** `?status=draft` — the server already narrowed `rows`/`total` to drafts. */
  statusFilter?: "draft";
  /** Drafts matching the other filters (server-side), for the "Drafts only" chip. */
  draftCount?: number;
  /** Per-month transaction counts (`"YYYY-MM"` -> count) for the full filtered set. */
  monthCounts?: Record<string, number>;
  /** Export CSV / export documents buttons — rendered in the filter toolbar, right of
   *  the search input. Optional: the `instruments/[id]` embed doesn't pass one. */
  actions?: React.ReactNode;
  /** A heading row at the top of the list box (the instrument page's "Transactions"). */
  heading?: React.ReactNode;
  /** The list box's accessible name, when the page names it differently from Activity. */
  listLabel?: string;
  /** Transaction preloaded from `?tx=<id>` so a deep link opens even when the row sits
   *  outside the current page, filter or scope. */
  initialDetailTx?: TxRow | null;
}) {
  const ta = useTranslations("Anomalies");
  const locale = useLocale();
  const api = useApiClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const { sortKey, sortDir, toggle: toggleSort, sort } = useTableSort<TxRow>(TX_COLS);

  const anomalyByTxId = useAnomalyMap(anomalies);
  const flaggedCount = anomalyByTxId.size;

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showFlagged, setShowFlagged] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [headerPinned, setHeaderPinned] = useState(false);

  const { flaggedRows, flaggedLoading } = useFlaggedRows(showFlagged, anomalyByTxId, portfolioId);

  const urlTxId = searchParams.get("tx");
  const [detailTx, setDetailTx] = useState<TxRow | null>(initialDetailTx);
  const [prevUrlTxId, setPrevUrlTxId] = useState<string | null>(urlTxId);
  const [prevInitialDetailTx, setPrevInitialDetailTx] = useState<TxRow | null>(initialDetailTx);
  const [editTx, setEditTx] = useState<TxRow | null>(null);

  // Leaving Activity with drafts still open drops the "return to the assistant" marker. Deferred a
  // tick so a remount on the same page (the card's Review draft sets the marker, then navigates)
  // keeps it: only a URL that is no longer Activity counts as leaving.
  useEffect(
    () => () => {
      setTimeout(() => {
        if (!/\/transactions\/?$/.test(window.location.pathname)) clearAssistantReturn();
      }, 0);
    },
    [],
  );

  const { accumulatedRows, loadingMore, handleLoadMore, visibleCount, setVisibleCount } =
    useTransactionPagination(
      rows,
      total,
      typeFilter,
      yearFilterProp,
      searchQuery,
      portfolioId,
      showFlagged,
      instrumentId,
      statusFilter,
    );

  // "Select all N matching": id/portfolio/status of rows beyond the loaded pages, so the
  // bulk actions can still group the selection per portfolio.
  const [matchingKeys, setMatchingKeys] = useState<SelectionEntry[] | null>(null);
  const [matchingLoading, setMatchingLoading] = useState(false);
  const [mergeRows, setMergeRows] = useState<[TxRow, TxRow] | null>(null);

  const tBatch = useTranslations("Transactions.batch");

  const clearSelection = () => {
    setSelected(new Set());
    setMatchingKeys(null);
    setSelectionMode(false);
  };

  const keepSelected = (ids: Iterable<string>) => {
    const keep = new Set(ids);
    setSelected(keep);
    setMatchingKeys((prev) => (prev ? prev.filter((k) => keep.has(k.id)) : prev));
  };

  const { selectionMode, setSelectionMode, longPressHandlers, consumeLongPress } =
    useLongPressSelect((id) => {
      setSelected((prev) => new Set(prev).add(id));
    });

  // The authoritative visible set: everything the user is looking at right now.
  // - `accumulatedRows` is the union of all loaded pages from the server.
  // - `flaggedRows` is an independent by-id fetch (#562) used when "Show flagged only"
  //   is on, and is NOT a subset of accumulatedRows — rows outside the loaded window
  //   that are flagged only appear here. Resolving ids against `accumulatedRows` would
  //   silently drop those. Reference stability: the ternary returns an existing
  //   hook-stable array, so downstream `useMemo` deps won't fire spuriously.
  const viewSourceRows = useMemo(
    () => (showFlagged ? (flaggedRows ?? []) : accumulatedRows),
    [showFlagged, flaggedRows, accumulatedRows],
  );

  // The server's count (drafts matching the other filters) when the page supplies it; the
  // instrument page doesn't, so it falls back to counting the loaded rows.
  const loadedDraftCount = useMemo(
    () => viewSourceRows.filter((r) => r.status === "draft").length,
    [viewSourceRows],
  );
  const draftCount = serverDraftCount ?? loadedDraftCount;
  const draftFilter: "all" | "drafts" = statusFilter === "draft" ? "drafts" : "all";

  // Confirming/discarding the last draft under the drafts filter would leave an empty list behind
  // `?status=draft`. The server's count (drafts matching the other filters) is the trigger, so
  // this covers batch, single and detail-sheet resolves as well as a deep link with no drafts.
  // `replace`, not `push`: the empty view shouldn't be a back-button stop.
  useEffect(() => {
    if (statusFilter === "draft" && serverDraftCount === 0) {
      router.replace(buildTransactionHref(pathname, searchParams.toString(), "status"));
    }
  }, [statusFilter, serverDraftCount, router, pathname, searchParams]);

  if (showFlagged && flaggedCount === 0) {
    setShowFlagged(false);
  }

  if (urlTxId !== prevUrlTxId) {
    setPrevUrlTxId(urlTxId);
    if (urlTxId) {
      const matched =
        viewSourceRows.find((r) => r.id === urlTxId) ??
        (initialDetailTx?.id === urlTxId ? initialDetailTx : null);
      if (matched) setDetailTx(matched);
    } else if (detailTx?.id === prevUrlTxId) {
      setDetailTx(null);
    }
  }
  if (initialDetailTx !== prevInitialDetailTx) {
    setPrevInitialDetailTx(initialDetailTx);
    if (initialDetailTx && urlTxId === initialDetailTx.id) {
      setDetailTx(initialDetailTx);
    }
  }

  if (detailTx) {
    const freshDetailTx = viewSourceRows.find((r) => r.id === detailTx.id) ?? null;
    if (freshDetailTx) {
      if (freshDetailTx !== detailTx) {
        setDetailTx(freshDetailTx);
      }
    } else if (detailTx.id === initialDetailTx?.id) {
      if (initialDetailTx !== detailTx) {
        setDetailTx(initialDetailTx);
      }
    } else {
      setDetailTx(null);
    }
  }

  const closeDetail = () => {
    setDetailTx(null);
    if (urlTxId) {
      syncUrlParams({ tx: null });
    }
  };

  const viewSignature = `${draftFilter}|${showFlagged}|${sortKey}`;
  const [prevViewSignature, setPrevViewSignature] = useState(viewSignature);
  if (viewSignature !== prevViewSignature) {
    setPrevViewSignature(viewSignature);
    setVisibleCount(PAGE_SIZE);
  }

  const navigateWithParam = useTransactionUrlNav();

  // Command bar: the same drafts toggle the filter chips offer (only when they're shown).
  const tSearch = useTranslations("Search");
  useRegisterPageCommands({
    id: "activity-drafts",
    heading: tSearch("groupPage"),
    items:
      draftFilter === "drafts"
        ? [
            {
              id: "show-all",
              label: tSearch("showAllTransactions"),
              icon: ListFilter,
              run: ({ navigate }) =>
                navigate(buildTransactionHref(pathname, searchParams.toString(), "status")),
            },
          ]
        : draftCount > 0
          ? [
              {
                id: "show-drafts",
                label: tSearch("showDrafts"),
                icon: ListFilter,
                run: ({ navigate }) =>
                  navigate(
                    buildTransactionHref(pathname, searchParams.toString(), "status", "draft"),
                  ),
              },
            ]
          : [],
  });

  const tBanner = useTranslations("Transactions.banners");
  const activeBannerMode: "all" | "income" | "buy" | "sell" | null =
    typeFilter == null ? "all" : (typeFilter as "all" | "income" | "buy" | "sell");

  const { allBanner, incomeBanner, tradeBanner } = useTransactionBanners(
    activeBannerMode,
    summary,
    rows,
    scopeCurrency,
    locale,
    tBanner,
    yearFilterProp,
  );

  const summaryModel = useMemo(
    () =>
      activitySummaryModel(
        activeBannerMode ?? "all",
        { allBanner, incomeBanner, tradeBanner },
        (key) => tBanner(key),
      ),
    [activeBannerMode, allBanner, incomeBanner, tradeBanner, tBanner],
  );

  const depotOptions = useMemo(() => depotOptionsFor(portfolios), [portfolios]);
  const depotCodes = useMemo(
    () => new Map(depotOptions.flatMap((d) => (d.depotCode ? [[d.id, d.depotCode] as const] : []))),
    [depotOptions],
  );

  const yearOptions = useMemo(
    () =>
      years.length > 0
        ? years
        : [...new Set(rows.map((r) => r.executedAt.slice(0, 4)))].sort(
            (a, b) => Number(b) - Number(a),
          ),
    [years, rows],
  );

  const visibleRows = useMemo(() => {
    return viewSourceRows.filter(
      (r) =>
        (!showFlagged || anomalyByTxId.has(r.id)) &&
        (draftFilter === "all" || r.status === "draft"),
    );
  }, [viewSourceRows, showFlagged, anomalyByTxId, draftFilter]);

  const hasActiveFilter =
    (searchQuery != null && searchQuery.length > 0) ||
    showFlagged ||
    typeFilter != null ||
    yearFilterProp != null ||
    draftFilter !== "all";

  const reconciliationItems = useMemo(
    () =>
      buildReconciliationItems(
        bannerAnomalies(anomalies),
        ta as AnomalyTranslator,
        locale,
        portfolioId,
      ),
    [anomalies, ta, locale, portfolioId],
  );

  const monthFmt = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }),
    [locale],
  );

  const selectState = selectAllState(
    visibleRows.map((r) => r.id),
    selected,
  );
  const allLoadedSelected = selectState === true;
  // Under Drafts only the select-all control can ask the server for every matching draft in
  // one step, but only when the API actually holds more matching rows than were handed to the
  // table and this is the paginated list (the flagged view is a by-id fetch that ignores the
  // status filter). A holder scope passes `total={0}` because the matching-keys endpoint has
  // no holder filter and would pull in other holders' drafts; the loaded set is already the
  // whole scope there, so selecting it locally is exact.
  const serverDraftMatch =
    draftFilter === "drafts" && !showFlagged && (total ?? 0) > visibleRows.length;
  // The bar flips to "Deselect all" only once the server's full matching set is selected:
  // ticking every loaded row by hand under Drafts only leaves the server match one click away.
  const allSelected = serverDraftMatch && matchingKeys === null ? false : allLoadedSelected;

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
    if (next.size === 0) setSelectionMode(false);
  }

  function toggleAll() {
    // Under Drafts only there is no second step: one click asks the server for every matching
    // draft (not just the loaded page), so the selection bar's count is the full matched total.
    if (serverDraftMatch && !allSelected) {
      void selectAllMatching();
      return;
    }
    setMatchingKeys(null);
    setSelected(allSelected ? new Set() : new Set(visibleRows.map((r) => r.id)));
  }

  // Server rows beyond what's loaded — only offered once every loaded row is selected, and
  // not in the flagged view (its rows come from a by-id fetch, not the paginated list) or
  // under Drafts only (where select-all asks the server in one step when the scope allows it).
  const matchingActive = matchingKeys !== null;
  const matchingOffered =
    draftFilter === "all" &&
    allLoadedSelected &&
    !showFlagged &&
    !matchingActive &&
    (total ?? 0) > visibleRows.length;

  async function selectAllMatching() {
    setMatchingLoading(true);
    try {
      const { rows: keys, truncatedAt } = await api.listMatchingTransactionKeys({
        portfolioId,
        type: typeFilter,
        year: yearFilterProp,
        q: searchQuery,
        instrumentId,
        status: statusFilter,
      });
      setMatchingKeys(keys);
      // Replaces (not extends) the selection. Under Drafts only it runs from a partial
      // selection and replaces it with the full matched set; in the unfiltered list it is only
      // offered once every loaded row is selected (`matchingOffered`), so the matching set is
      // a superset of what was selected.
      setSelected(new Set(keys.map((k) => k.id)));
      if (truncatedAt) toast.info(tBatch("selectionCapped", { max: truncatedAt }));
    } catch {
      toast.error(tBatch("selectMatchingFailed"));
    } finally {
      setMatchingLoading(false);
    }
  }

  // id → portfolio/status for everything that can be selected (loaded rows win over the
  // matching snapshot, they're fresher).
  const selectionIndex = useMemo(() => {
    const m = new Map<string, SelectionEntry>();
    for (const k of matchingKeys ?? []) m.set(k.id, k);
    for (const r of viewSourceRows)
      m.set(r.id, {
        id: r.id,
        portfolioId: r.portfolioId,
        status: r.status,
        importId: r.importId,
      });
    return m;
  }, [matchingKeys, viewSourceRows]);

  const selectedEntries = useMemo(
    () => [...selected].flatMap((id) => selectionIndex.get(id) ?? []),
    [selected, selectionIndex],
  );

  const onRowActivate = (tx: TxRow) => {
    if (consumeLongPress()) return;
    if (selectionMode) toggle(tx.id);
    else setDetailTx(tx);
  };

  const selectedDraftIds = useMemo(
    () => selectedEntries.filter((e) => e.status === "draft").map((e) => e.id),
    [selectedEntries],
  );

  const {
    busy,
    confirming,
    setConfirming,
    resolvingId,
    reassignRows,
    setReassignRows,
    onBatchDelete,
    onBatchResolve,
    onResolveOne,
    doReassign,
  } = useBatchActions({ selectedEntries, clearSelection, keepSelected, draftCount });

  const canReassign = portfolios.length > 1;
  const selectedRows = useMemo(
    () => viewSourceRows.filter((r) => selected.has(r.id)),
    [viewSourceRows, selected],
  );
  const canMerge =
    selected.size === 2 &&
    selectedRows.length === 2 &&
    selectedRows[0].portfolioId === selectedRows[1].portfolioId;

  // Every column, plus the shared detail-button / checkbox column.
  const colSpan = showPortfolio ? 9 : 8;

  const sortedRows = sort(visibleRows);
  const windowedRows = useMemo(() => sortedRows.slice(0, visibleCount), [sortedRows, visibleCount]);
  const hasMore = showFlagged
    ? sortedRows.length > windowedRows.length
    : sortedRows.length > windowedRows.length || accumulatedRows.length < (total ?? 0);
  const groupByMonth = sortKey === null || sortKey === "date";

  // In the "Needs review" (flagged) view, `visibleRows` is the complete set of flagged
  // rows, not a page of `monthCounts`; count them directly so the heading matches what is shown.
  const effectiveMonthCounts = useMemo(() => {
    if (!showFlagged) return monthCounts;
    const counts: Record<string, number> = {};
    for (const r of visibleRows) {
      const k = r.executedAt.slice(0, 7);
      counts[k] = (counts[k] ?? 0) + 1;
    }
    return counts;
  }, [showFlagged, monthCounts, visibleRows]);

  const showEmpty = visibleRows.length === 0;

  return (
    <>
      <div className="space-y-3">
        {showFilterBanners && (
          <ActivitySummary
            figures={summaryModel.figures}
            breakdown={summaryModel.breakdown}
            locale={locale}
            toggleLabel={tBanner("summary")}
          />
        )}

        <div data-testid="transactions-alerts" className="space-y-3 empty:hidden">
          {!bannerDismissed && (
            <AnomalyBanner
              anomalies={anomalies}
              flaggedCount={flaggedCount}
              showFlagged={showFlagged}
              onToggleFlagged={() => setShowFlagged((v) => !v)}
              onDismiss={() => setBannerDismissed(true)}
            />
          )}
          {showFilterBanners && (
            <ReconciliationBannerGroup
              items={reconciliationItems}
              groupTitle={ta("reconciliationGroupTitle")}
            />
          )}
        </div>

        {/* The list box: filters, the bulk-selection bar, then the ledger. */}
        <section
          aria-label={listLabel ?? tBanner("listLabel")}
          data-testid="activity-list"
          className="@container min-w-0 space-y-3 rounded-box bg-card p-3.5 @2xl:p-[1.15rem]"
        >
          {heading}
          <FilterBar
            typeFilter={typeFilter}
            showFlagged={showFlagged}
            flaggedCount={flaggedCount}
            onToggleFlagged={() => setShowFlagged((v) => !v)}
            yearOptions={yearOptions}
            yearFilterProp={yearFilterProp}
            onNavigateWithParam={navigateWithParam}
            draftCount={draftCount}
            draftFilter={draftFilter}
            onDraftFilterChange={(v) =>
              navigateWithParam("status", v === "drafts" ? "draft" : undefined)
            }
            searchQuery={searchQuery}
            onSearchChange={(v) => {
              const params = new URLSearchParams(searchParams.toString());
              if (v) {
                params.set("q", v);
              } else {
                params.delete("q");
              }
              params.set("page", "1");
              router.push(`${pathname}?${params.toString()}`);
            }}
            actions={actions}
            // Desktop-table only: the phone list enters selection mode by long press.
            onEnterSelectionMode={selectionMode ? undefined : () => setSelectionMode(true)}
          />

          <SelectionBar
            belowPinnedHeader={headerPinned}
            selectionMode={selectionMode}
            selectedCount={selected.size}
            selectedDraftCount={selectedDraftIds.length}
            canReassign={canReassign}
            canMerge={canMerge}
            busy={busy}
            confirming={confirming}
            onClearSelection={clearSelection}
            allSelected={allSelected}
            onToggleAll={toggleAll}
            matchingTotal={matchingOffered ? (total ?? 0) : null}
            matchingLoading={matchingLoading}
            selectAllLoading={draftFilter === "drafts" && matchingLoading}
            onSelectMatching={selectAllMatching}
            onBatchConfirmDrafts={() => onBatchResolve("confirm")}
            onBatchDiscardDrafts={() => onBatchResolve("discard")}
            onReassign={() => setReassignRows(selectedEntries)}
            onMerge={() => setMergeRows([selectedRows[0], selectedRows[1]])}
            onRequestDelete={() => setConfirming(true)}
            onConfirmDelete={onBatchDelete}
            onCancelDelete={() => setConfirming(false)}
          />

          <ReassignMergeDialogs
            reassignRows={reassignRows}
            onCloseReassign={() => setReassignRows(null)}
            portfolios={portfolios}
            onConfirmReassign={doReassign}
            mergeRows={mergeRows}
            onCloseMerge={() => setMergeRows(null)}
            onMerged={() => {
              setMergeRows(null);
              clearSelection();
              router.refresh();
            }}
          />

          {showFlagged && flaggedLoading ? (
            <div className="flex justify-center py-10">
              <Spinner size="md" />
            </div>
          ) : (
            <>
              <DesktopTable
                onHeaderPinChange={setHeaderPinned}
                rows={windowedRows}
                selectionMode={selectionMode}
                selected={selected}
                anomalyByTxId={anomalyByTxId}
                sortKey={sortKey}
                sortDir={sortDir}
                onToggleSort={toggleSort}
                showPortfolio={showPortfolio}
                depotCodes={depotCodes}
                groupByMonth={groupByMonth}
                monthCounts={effectiveMonthCounts}
                colSpan={colSpan}
                monthFmt={monthFmt}
                longPressHandlers={longPressHandlers}
                onRowActivate={onRowActivate}
                onToggle={toggle}
                onToggleAll={toggleAll}
                selectState={selectState}
                hasActiveFilter={hasActiveFilter}
                showEmpty={showEmpty}
              />

              <MobileView
                rows={windowedRows}
                monthFmt={monthFmt}
                groupByMonth={groupByMonth}
                monthCounts={effectiveMonthCounts}
                showPortfolio={showPortfolio}
                depotCodes={depotCodes}
                selectionMode={selectionMode}
                selected={selected}
                anomalyByTxId={anomalyByTxId}
                longPressHandlers={longPressHandlers}
                onRowActivate={onRowActivate}
                hasActiveFilter={hasActiveFilter}
                showEmpty={showEmpty}
              />
            </>
          )}

          <LoadMoreSection
            hasVisibleRows={visibleRows.length > 0}
            hasMore={hasMore}
            loadingMore={loadingMore}
            windowedCount={windowedRows.length}
            sortedTotal={sortedRows.length}
            total={showFlagged ? undefined : total}
            onLoadMore={() => handleLoadMore(sortedRows.length)}
          />
        </section>
      </div>

      <TransactionDetailSheet
        tx={detailTx}
        anomaly={detailTx ? (anomalyByTxId.get(detailTx.id) ?? null) : null}
        open={!!detailTx}
        backToClose={!urlTxId || detailTx?.id !== urlTxId}
        onOpenChange={(o) => {
          if (!o) closeDetail();
        }}
        onDeleted={() => {
          closeDetail();
          router.refresh();
        }}
        portfolios={portfolios}
        scopeCurrency={scopeCurrency}
        onEdit={(tx) => {
          closeDetail();
          setEditTx(tx);
        }}
        onReassign={(tx) => {
          closeDetail();
          setReassignRows([tx]);
        }}
        onResolve={(tx, action) => onResolveOne(tx, action, closeDetail)}
        resolving={resolvingId === detailTx?.id}
      />

      <EditTransactionSheet
        tx={editTx}
        portfolios={depotOptions}
        open={!!editTx}
        onOpenChange={(o) => {
          if (!o) setEditTx(null);
        }}
      />
    </>
  );
}
