"use client";

import { useTranslations } from "next-intl";
import { Check, FolderInput, GitMerge, ListChecks, Trash2 } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { SelectionBarShell } from "@/components/ui/selection-bar-shell";

export function SelectionBar({
  belowPinnedHeader = false,
  selectionMode,
  selectedCount,
  selectedDraftCount,
  canReassign,
  canMerge,
  busy,
  confirming,
  onClearSelection,
  allSelected,
  onToggleAll,
  matchingTotal,
  matchingLoading,
  selectAllLoading = false,
  onSelectMatching,
  onBatchConfirmDrafts,
  onBatchDiscardDrafts,
  onReassign,
  onMerge,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: {
  /** The table header is pinned under the topbar, so the bar pins under it instead of covering it. */
  belowPinnedHeader?: boolean;
  selectionMode: boolean;
  selectedCount: number;
  selectedDraftCount: number;
  canReassign: boolean;
  canMerge: boolean;
  busy: boolean;
  confirming: boolean;
  onClearSelection: () => void;
  /**
   * The whole selectable set is selected — the server-side match under Drafts only, otherwise
   * every loaded row — so the toggle flips to Deselect all.
   */
  allSelected: boolean;
  onToggleAll: () => void;
  /** Server-side match count to offer "Select all N matching" for; null = don't offer. */
  matchingTotal: number | null;
  matchingLoading: boolean;
  /** The select-all control is loading the server-side matching set (Drafts only). */
  selectAllLoading?: boolean;
  onSelectMatching: () => void;
  onBatchConfirmDrafts: () => void;
  onBatchDiscardDrafts: () => void;
  onReassign: () => void;
  onMerge: () => void;
  onRequestDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}) {
  const tb = useTranslations("Transactions.batch");

  if (!selectionMode) return null;

  const batchActions =
    selectedCount > 0 ? (
      confirming ? (
        <span className="contents">
          <span className="hidden text-muted-foreground sm:inline">{tb("confirmPrompt")}</span>
          <Button size="sm" variant="destructive" onClick={onConfirmDelete} disabled={busy}>
            {busy && <Spinner size="xs" />}
            {tb("confirm")}
          </Button>
          <Button size="sm" variant="ghost" onClick={onCancelDelete} disabled={busy}>
            {tb("cancel")}
          </Button>
        </span>
      ) : (
        <span className="contents">
          {selectedDraftCount > 0 && (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={onBatchConfirmDrafts}
                disabled={busy}
                aria-label={tb("confirmDrafts")}
              >
                {busy && <Spinner size="xs" />}
                <Check className="size-3.5" />
                <span className="sm:hidden">{tb("confirmDraftsShort")}</span>
                <span className="hidden sm:inline">{tb("confirmDrafts")}</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={onBatchDiscardDrafts}
                disabled={busy}
                aria-label={tb("discardDrafts")}
              >
                <span className="sm:hidden">{tb("discardDraftsShort")}</span>
                <span className="hidden sm:inline">{tb("discardDrafts")}</span>
              </Button>
            </>
          )}
          {canReassign && (
            <Button size="sm" variant="outline" onClick={onReassign} disabled={busy}>
              <FolderInput className="size-3.5" />
              {tb("reassign")}
            </Button>
          )}
          {canMerge && (
            <Button size="sm" variant="outline" onClick={onMerge} disabled={busy}>
              <GitMerge className="size-3.5" />
              {tb("merge")}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onRequestDelete} disabled={busy}>
            <Trash2 className="size-3.5" />
            {tb("delete")}
          </Button>
        </span>
      )
    ) : null;

  // Select-all lives in the bar so it works on mobile, where there's no header checkbox.
  const actions = (
    <>
      {!confirming && (
        <span className="contents">
          <Button
            size="sm"
            variant="ghost"
            onClick={onToggleAll}
            disabled={busy || selectAllLoading}
            aria-label={allSelected ? tb("clearAll") : tb("selectAllLoaded")}
          >
            {selectAllLoading ? <Spinner size="xs" /> : <ListChecks className="size-3.5" />}
            {allSelected ? tb("clearAll") : tb("selectAllLoaded")}
          </Button>
          {matchingTotal !== null && (
            <Button
              size="sm"
              variant="secondary"
              onClick={onSelectMatching}
              disabled={busy || matchingLoading}
            >
              {matchingLoading && <Spinner size="xs" />}
              {tb("selectAllMatching", { count: matchingTotal })}
            </Button>
          )}
        </span>
      )}
      {batchActions}
    </>
  );

  return (
    <SelectionBarShell
      label={selectedCount > 0 ? tb("selected", { count: selectedCount }) : tb("selectPrompt")}
      onDismiss={onClearSelection}
      dismissLabel={tb("cancel")}
      className={
        belowPinnedHeader ? "md:top-[calc(var(--topbar-h)+var(--table-head-h))]" : undefined
      }
    >
      {actions}
    </SelectionBarShell>
  );
}
