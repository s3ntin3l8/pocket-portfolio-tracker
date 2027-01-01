"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";
import { LOW_CONFIDENCE_THRESHOLD } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useTableSort } from "@/lib/table-sort";
import { selectAllState } from "@/lib/select-all-state";
import { cn } from "@/lib/utils";
import type { ImportDraft, ImportIssue } from "@/components/import-flow/types";
import type { ReviewDraft } from "./import-review/types";
import { REVIEW_COLS } from "./import-review/types";
import type { ImportReviewProps } from "./import-review/types";
import { FilterBar } from "./import-review/filter-bar";
import { BulkToolbar, SelectionActions } from "./import-review/bulk-toolbar";
import { ImportTable } from "./import-review/table";
import { DraftCards } from "./import-review/mobile";
import { EditDialog } from "./import-review/edit-dialog";
import { MapDialog } from "./import-review/map-dialog";
import { ReviewSummary } from "./import-review/summary";
import { confirmOutcome, useActionLabel, useAssetClassLabel } from "./import-review/parts";

export type { ImportReviewProps } from "./import-review/types";

/**
 * The review step of an import (issue #1357): a summary box (how many drafts, what Confirm does
 * with them, where they go) and a list box with the filters, the selection's actions, the
 * drafts and the events the parser could not use. The drafts are a sortable table from the list
 * box's 1216px width and cards below it; editing happens in a focused dialog. On phones the
 * buttons sit in a bar above the bottom navigation. Every action keys off the draft's stable
 * `uid`, so selection and edits stay correct while filtering hides rows or removals reindex the
 * underlying array.
 *
 * "Add anyway" on a draft flagged as already imported (#1362) does not confirm anything by
 * itself: it marks the draft, kept here in client state, so the next Confirm includes it. Its
 * notice then reads "Will be added on Confirm" with an Undo, and the summary's skipped count
 * drops. The very same broker record offers no "Add anyway": the server never writes it twice.
 * Confirm sends the marked drafts with the rest, each with an explicit "import"
 * resolution (`useImportConfirm`), so imports stay drafts until Confirm and the server's
 * dedup still applies. "View" on an enrichment opens the transaction it will enrich.
 */
export function ImportReview({
  drafts,
  onUpdate,
  onRemove,
  onRemoveMany,
  onConfirm,
  onDiscard,
  issues = [],
  onMapIssue,
  onViewMatch,
  onAddAnywayChange,
  initialAddAnyway = [],
  target,
  isSubmitting = false,
}: ImportReviewProps) {
  const t = useTranslations("Import");
  const tr = useTranslations("Import.review");
  const actionLabel = useActionLabel();
  const assetClassLabel = useAssetClassLabel();

  const { sortKey, sortDir, toggle: toggleSort, sort } = useTableSort<ReviewDraft>(REVIEW_COLS);

  const attention = issues.filter((i) => i.severity === "attention" && i.eventId);
  const ignorable = issues.filter((i) => !(i.severity === "attention" && i.eventId));

  const [mapping, setMapping] = useState<ImportIssue | null>(null);
  const [mapForm, setMapForm] = useState<ImportDraft | null>(null);

  function openMap(issue: ImportIssue) {
    const raw = issue.raw ?? {};
    const amount = raw.amount != null ? Math.abs(raw.amount) : 0;
    const defaultAction = issue.eventType === "SSP_CORPORATE_ACTION_INSTRUMENT" ? "bonus" : "buy";
    const defaultQty = raw.shares != null && raw.shares > 0 ? String(raw.shares) : "0";
    setMapping(issue);
    setMapForm({
      assetClass: "equity",
      action: defaultAction,
      isin: raw.isin ?? null,
      name: raw.name ?? issue.eventType ?? "",
      quantity: defaultQty,
      unit: "shares",
      price: defaultAction === "bonus" ? "0" : String(amount),
      fees: "0",
      currency: raw.currency ?? "EUR",
      executedAt: (raw.executedAt ?? new Date().toISOString()).slice(0, 10),
      confidence: 1,
      externalId: issue.eventId ?? null,
    });
  }

  function saveMap() {
    if (mapping?.eventId && mapForm && onMapIssue) onMapIssue(mapping.eventId, mapForm);
    setMapping(null);
    setMapForm(null);
  }

  function closeMap() {
    setMapping(null);
    setMapForm(null);
  }

  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Marks are held with the transaction the draft matched when it was marked: a draft that is
  // re-flagged against another transaction (a portfolio switch) is not added on that old say-so.
  // Only drafts that are still here and still flagged that way count. Confirm does not clear the
  // marks: sent drafts leave the list on success, and a failed Confirm must keep them.
  const [addAnywayMarks, setAddAnywayMarks] = useState<Map<string, string | undefined>>(() => {
    const marks = new Map<string, string | undefined>();
    for (const uid of initialAddAnyway) {
      const draft = drafts.find((d) => d.uid === uid);
      if (draft?.likelyDuplicate?.kind === "duplicate" && !draft.likelyDuplicate.sameRecord) {
        marks.set(uid, draft.likelyDuplicate.matchedTransactionId);
      }
    }
    return marks;
  });
  const addAnyway = useMemo(
    () =>
      new Set(
        drafts
          .filter(
            (d) =>
              d.likelyDuplicate?.kind === "duplicate" &&
              !d.likelyDuplicate.sameRecord &&
              addAnywayMarks.has(d.uid) &&
              addAnywayMarks.get(d.uid) === d.likelyDuplicate.matchedTransactionId,
          )
          .map((d) => d.uid),
      ),
    [drafts, addAnywayMarks],
  );

  // Keyed on the set's content, so a re-render with the same marks does not report again.
  const addAnywayKey = [...addAnyway].sort().join(",");
  useEffect(() => {
    onAddAnywayChange?.(addAnywayKey ? addAnywayKey.split(",") : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addAnywayKey]);

  function toggleAddAnyway(uid: string) {
    setAddAnywayMarks((prev) => {
      const next = new Map(prev);
      if (addAnyway.has(uid)) next.delete(uid);
      else next.set(uid, drafts.find((d) => d.uid === uid)?.likelyDuplicate?.matchedTransactionId);
      return next;
    });
  }
  const [confirming, setConfirming] = useState(false);
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [pending, setPending] = useState<"confirm" | "confirmSelected" | "discard" | null>(null);
  const busy = pending !== null || isSubmitting;

  async function runConfirm(action: "confirm" | "confirmSelected", uids?: string[]) {
    setPending(action);
    try {
      await onConfirm(uids, [...addAnyway]);
      clearFilters();
      setSelected(new Set());
    } finally {
      setPending(null);
    }
  }

  async function runDiscard() {
    setPending("discard");
    try {
      await onDiscard();
    } finally {
      setPending(null);
    }
  }

  const [assetClassFilter, setAssetClassFilter] = useState<Set<string>>(new Set());
  const [actionFilter, setActionFilter] = useState<Set<string>>(new Set());
  const [needsReviewOnly, setNeedsReviewOnly] = useState(false);
  const [query, setQuery] = useState("");

  function toggleFilter(setter: React.Dispatch<React.SetStateAction<Set<string>>>, value: string) {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  const assetClasses = useMemo(
    () => [...new Set(drafts.map((d) => d.assetClass).filter(Boolean))].sort(),
    [drafts],
  );
  const actions = useMemo(
    () => [...new Set(drafts.map((d) => d.action).filter(Boolean))].sort(),
    [drafts],
  );

  const filtersActive =
    assetClassFilter.size > 0 || actionFilter.size > 0 || needsReviewOnly || query.trim() !== "";

  const view = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = drafts.filter((d) => {
      if (assetClassFilter.size && !assetClassFilter.has(d.assetClass)) return false;
      if (actionFilter.size && !actionFilter.has(d.action)) return false;
      if (needsReviewOnly && d.confidence >= LOW_CONFIDENCE_THRESHOLD) return false;
      // Everything the row shows to name the draft: symbol, name, ISIN, WKN.
      if (q && ![d.ticker, d.name, d.isin, d.wkn].some((v) => (v ?? "").toLowerCase().includes(q)))
        return false;
      return true;
    });
    return sort(filtered);
  }, [drafts, assetClassFilter, actionFilter, needsReviewOnly, query, sort]);

  const visibleIssueRows = useMemo(() => {
    if (assetClassFilter.size > 0 || actionFilter.size > 0) return [];
    const q = query.trim().toLowerCase();
    return attention.filter(
      (i) => !q || (i.raw?.name ?? i.eventType ?? "").toLowerCase().includes(q),
    );
  }, [attention, assetClassFilter, actionFilter, query]);

  const selectedIds = useMemo(
    () => drafts.filter((d) => selected.has(d.uid)).map((d) => d.uid),
    [drafts, selected],
  );
  const visibleSelectState = selectAllState(
    view.map((d) => d.uid),
    selected,
  );
  const allVisibleSelected = visibleSelectState === true;

  function toggle(uid: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) for (const d of view) next.delete(d.uid);
      else for (const d of view) next.add(d.uid);
      return next;
    });
  }

  function handleRemove(uid: string) {
    onRemove(uid);
    setSelected((prev) => {
      if (!prev.has(uid)) return prev;
      const next = new Set(prev);
      next.delete(uid);
      return next;
    });
  }

  function removeSelected() {
    onRemoveMany(selectedIds);
    setSelected(new Set());
    setConfirming(false);
  }

  function clearFilters() {
    setAssetClassFilter(new Set());
    setActionFilter(new Set());
    setNeedsReviewOnly(false);
    setQuery("");
  }

  const editingDraft = drafts.find((d) => d.uid === editingUid) ?? null;
  const outcome = useMemo(() => confirmOutcome(drafts, addAnyway), [drafts, addAnyway]);
  const showRemove = drafts.length > 1;

  const selection = {
    busy,
    pending,
    onConfirmSelected: () => runConfirm("confirmSelected", selectedIds),
    confirming,
    onRequestConfirm: () => setConfirming(true),
    onCancelConfirm: () => setConfirming(false),
    onRemoveConfirm: removeSelected,
  };

  const finalActions = (className?: string) => (
    <>
      <Button variant="outline" onClick={runDiscard} disabled={busy} className={className}>
        {pending === "discard" && <Spinner size="sm" />}
        {t("discard")}
      </Button>
      <Button
        onClick={() => runConfirm("confirm")}
        disabled={busy || drafts.length === 0}
        className={className}
      >
        {pending === "confirm" && <Spinner size="sm" />}
        {t("confirm")}
      </Button>
    </>
  );

  const outcomeSentence = [
    tr("summary.sentenceAdded", { count: outcome.added }),
    outcome.duplicates > 0 ? tr("summary.sentenceSkipped", { count: outcome.duplicates }) : null,
    outcome.enrichments > 0 ? tr("summary.sentenceEnrich", { count: outcome.enrichments }) : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <div className="flex flex-col gap-3">
      <ReviewSummary
        draftCount={drafts.length}
        outcome={outcome}
        mappingCount={attention.length}
        target={target}
        actions={<div className="hidden gap-2.5 tab:flex">{finalActions("flex-1")}</div>}
      />

      <section
        aria-label={t("draftsTable")}
        className="@container flex flex-col gap-3 rounded-box bg-card px-2.5 py-3.5 @2xl:p-[1.15rem]"
      >
        <FilterBar
          assetClasses={assetClasses}
          assetClassLabel={assetClassLabel}
          assetClassFilter={assetClassFilter}
          onToggleAssetClass={(v) => toggleFilter(setAssetClassFilter, v)}
          onClearAssetClass={() => setAssetClassFilter(new Set())}
          actions={actions}
          actionLabel={actionLabel}
          actionFilter={actionFilter}
          onToggleAction={(v) => toggleFilter(setActionFilter, v)}
          onClearAction={() => setActionFilter(new Set())}
          needsReviewOnly={needsReviewOnly}
          onNeedsReviewChange={setNeedsReviewOnly}
          query={query}
          onQueryChange={setQuery}
          filtersActive={filtersActive}
          viewLength={view.length}
          draftsLength={drafts.length}
          onClearFilters={clearFilters}
        />

        <BulkToolbar
          selectedCount={selectedIds.length}
          {...selection}
          className="hidden tab:flex"
        />

        <ImportTable
          className="hidden @min-[76rem]:block"
          view={view}
          visibleIssueRows={visibleIssueRows}
          selected={selected}
          onToggle={toggle}
          selectAllState={visibleSelectState}
          onToggleAll={toggleAll}
          sortKey={sortKey}
          sortDir={sortDir}
          onToggleSort={toggleSort}
          onEdit={setEditingUid}
          onRemove={handleRemove}
          showRemove={showRemove}
          onUpdate={onUpdate}
          onMapIssue={openMap}
          addAnyway={addAnyway}
          onToggleAddAnyway={toggleAddAnyway}
          onViewMatch={onViewMatch}
        />

        <DraftCards
          className="@min-[76rem]:hidden"
          view={view}
          visibleIssueRows={visibleIssueRows}
          selected={selected}
          onToggle={toggle}
          onEdit={setEditingUid}
          onUpdate={onUpdate}
          onMapIssue={openMap}
          addAnyway={addAnyway}
          onToggleAddAnyway={toggleAddAnyway}
          onViewMatch={onViewMatch}
        />

        {ignorable.length > 0 && (
          <details className="collapsible group text-body-sm">
            <summary className="flex min-h-hit cursor-pointer list-none flex-wrap items-center gap-x-2 rounded-pill px-1 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
              <ChevronDown
                aria-hidden
                className="size-4 -rotate-90 text-muted-foreground group-open:rotate-0"
              />
              <span className="font-medium">
                {tr("issues.ignored", { count: ignorable.length })}
              </span>
              <span className="text-muted-foreground">· {tr("issues.ignoredHint")}</span>
            </summary>
            <ul className="space-y-1 pb-2 pl-7 text-muted-foreground">
              {ignorable.map((issue, i) => (
                <li key={issue.eventId ?? i}>{issue.message}</li>
              ))}
            </ul>
          </details>
        )}

        <div
          data-testid="import-review-end"
          className="hidden flex-wrap items-center justify-end gap-2.5 border-t border-line pt-3 tab:flex"
        >
          <p className="mr-auto text-body-sm text-muted-foreground">
            {outcomeSentence}.
            {outcome.costBasis > 0
              ? ` ${tr("summary.sentenceCostBasis", { count: outcome.costBasis })}`
              : ""}
          </p>
          {finalActions()}
        </div>
      </section>

      {/* Phones: the buttons in a bar above the bottom navigation (65px plus --nav-safe-bottom, see
          bottom-nav.tsx), the selection's while there is one. */}
      <div
        data-testid="import-review-phone-bar"
        aria-label={
          selectedIds.length > 0 ? tr("batch.selected", { count: selectedIds.length }) : undefined
        }
        role={selectedIds.length > 0 ? "group" : undefined}
        className="sticky bottom-[calc(4.0625rem+var(--nav-safe-bottom))] z-20 -mx-4 flex gap-2 border-t border-line bg-card px-3.5 py-2 tab:hidden sm:-mx-6"
      >
        {selectedIds.length > 0 ? (
          <SelectionActions
            {...selection}
            buttonClassName={cn("min-w-0 flex-1 whitespace-normal px-2 text-center")}
          />
        ) : (
          finalActions("min-w-0 flex-1")
        )}
      </div>

      <EditDialog
        open={editingUid !== null}
        onClose={() => setEditingUid(null)}
        draft={editingDraft}
        onUpdate={onUpdate}
        onRemove={
          showRemove
            ? (uid) => {
                handleRemove(uid);
                setEditingUid(null);
              }
            : undefined
        }
      />

      <MapDialog
        open={mapping !== null}
        onClose={closeMap}
        form={mapForm}
        onChange={(patch) => setMapForm((prev) => (prev ? { ...prev, ...patch } : prev))}
        onSave={saveMap}
      />
    </div>
  );
}
