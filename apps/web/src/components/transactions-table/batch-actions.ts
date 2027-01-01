"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { useApiClient } from "@/lib/api";
import { apiErrorCode } from "@portfolio/api-client";
import { importIdsOf, useAfterDraftsChanged } from "@/lib/use-assistant-return-after-change";
import type { TxRow } from "./types";
import {
  groupIdsByPortfolio,
  runBulkByPortfolio,
  type BulkFailure,
  type SelectionEntry,
} from "./bulk";

type BulkFailureKey = "deleteFailed" | "resolveFailed" | "reassignFailed" | "resolveOneFailed";

/** Seconds to wait when `err` is a 429, null when it is a 429 without a hint, else undefined. */
function rateLimitOf(err: unknown): number | null | undefined {
  if (!err || typeof err !== "object" || (err as { status?: unknown }).status !== 429) {
    return undefined;
  }
  const retryAfter = (err as { retryAfter?: unknown }).retryAfter;
  return typeof retryAfter === "number" && retryAfter > 0 ? retryAfter : null;
}

function rateLimitedError(failures: BulkFailure[]): unknown {
  return (failures.find((f) => rateLimitOf(f.error) !== undefined) ?? failures[0])?.error;
}

/**
 * Bulk/single mutations behind the Activity selection bar and detail sheet: batch delete,
 * batch/one draft resolve, and reassign-to-portfolio. Owns the in-flight flags and the
 * reassign/confirm dialog state; the selection itself stays with the table.
 */
export function useBatchActions({
  selectedEntries,
  clearSelection,
  keepSelected,
  draftCount,
}: {
  selectedEntries: SelectionEntry[];
  clearSelection: () => void;
  keepSelected: (ids: Iterable<string>) => void;
  /** The server's draft count (drafts matching the active filters), for the result toast's remainder. */
  draftCount?: number;
}) {
  const tTx = useTranslations("Transactions");
  const tb = useTranslations("Transactions.batch");
  const tr = useTranslations("Transactions.reassign");
  const api = useApiClient();
  const router = useRouter();
  const afterDraftsChanged = useAfterDraftsChanged();

  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [reassignRows, setReassignRows] = useState<SelectionEntry[] | null>(null);

  function toastFailure(err: unknown, fallbackKey: BulkFailureKey) {
    const retryAfter = rateLimitOf(err);
    if (retryAfter === null) toast.error(tTx("rateLimitedNoTime"));
    else if (retryAfter !== undefined) toast.error(tTx("rateLimited", { seconds: retryAfter }));
    else toast.error(tTx(fallbackKey));
  }

  // A partial failure leaves the server with some rows changed and some not: clear the
  // selection only when every request went through, otherwise keep the entries of the
  // failed portfolios that the server still holds (not those of an earlier chunk that
  // already succeeded) so the user can retry them.
  function applyOutcomeSelection(failures: BulkFailure[]) {
    if (failures.length === 0) {
      clearSelection();
      return;
    }
    const completed = new Map(failures.map((f) => [f.portfolioId, new Set(f.completedIds)]));
    keepSelected(
      selectedEntries
        .filter((e) => completed.get(e.portfolioId)?.has(e.id) === false)
        .map((e) => e.id),
    );
  }

  async function onBatchDelete() {
    setBusy(true);
    try {
      const { failures } = await runBulkByPortfolio(
        groupIdsByPortfolio(selectedEntries),
        (portfolioId, ids) => api.bulkDeleteTransactions(portfolioId, ids),
      );
      const { ids, unknown } = importIdsOf(selectedEntries.filter((e) => e.status === "draft"));
      applyOutcomeSelection(failures);
      if (failures.length > 0) toastFailure(rateLimitedError(failures), "deleteFailed");
      router.refresh();
      await afterDraftsChanged(ids, unknown);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  async function onBatchResolve(action: "confirm" | "discard") {
    setBusy(true);
    try {
      const drafts = selectedEntries.filter((e) => e.status === "draft");
      const { results, failures } = await runBulkByPortfolio(
        groupIdsByPortfolio(drafts),
        (portfolioId, ids) => api.resolveDraftTransactions(portfolioId, ids, action),
      );
      const resolved = results.reduce((n, r) => n + (r?.updated ?? 0), 0);
      // The remainder comes from the server's draft count for the active filters, never from
      // what happened to be selected.
      const remaining = draftCount === undefined ? 0 : Math.max(0, draftCount - resolved);
      if (resolved > 0) {
        const key =
          action === "confirm"
            ? remaining > 0
              ? "confirmResult"
              : "confirmResultAll"
            : remaining > 0
              ? "discardResult"
              : "discardResultAll";
        toast.success(tb(key, { count: resolved, remaining }));
      }
      const { ids, unknown } = importIdsOf(drafts);
      applyOutcomeSelection(failures);
      if (failures.length > 0) {
        if (failures.some((f) => apiErrorCode(f.error) === "transfer_cost_basis_required")) {
          toast.error(tTx("draftTransferCostBasisRequired"));
        } else {
          toastFailure(rateLimitedError(failures), "resolveFailed");
        }
      }
      router.refresh();
      await afterDraftsChanged(ids, unknown);
    } finally {
      setBusy(false);
    }
  }

  // Confirm refuses an inbound depot transfer that still has no cost basis (price 0) —
  // audit B4. Surface it as a translated toast instead of an unhandled rejection; the
  // user fixes it by editing the draft's price. Returns false for any other error.
  function handleResolveError(err: unknown): boolean {
    if (apiErrorCode(err) !== "transfer_cost_basis_required") return false;
    toast.error(tTx("draftTransferCostBasisRequired"));
    return true;
  }

  async function onResolveOne(tx: TxRow, action: "confirm" | "discard", closeDetail: () => void) {
    setResolvingId(tx.id);
    try {
      await api.resolveDraftTransactions(tx.portfolioId, [tx.id], action);
      router.refresh();
      // The refresh can keep the confirmed row visible. Close its detail explicitly
      // when handing off to the assistant so Back reveals Activity.
      await afterDraftsChanged([tx.importId], false, closeDetail);
    } catch (err) {
      if (!handleResolveError(err)) toastFailure(err, "resolveOneFailed");
    } finally {
      setResolvingId(null);
    }
  }

  async function doReassign(targetPortfolioId: string) {
    setBusy(true);
    try {
      const queued = (reassignRows ?? []).filter((r) => r.portfolioId !== targetPortfolioId);
      let moved = 0;
      let skipped = 0;
      const { results, failures } = await runBulkByPortfolio(
        groupIdsByPortfolio(queued),
        (pid, ids) => api.reassignTransactions(pid, ids, targetPortfolioId),
      );
      for (const r of results) {
        moved += r.moved;
        skipped += r.skippedConflicts + r.skippedLoans + r.skippedMergers;
      }
      if (failures.length === 0) {
        if (moved === 0 && skipped === 0) toast.info(tr("none"));
        else if (skipped > 0) toast.success(tr("successWithSkips", { moved, skipped }));
        else toast.success(tr("success", { count: moved }));
      } else {
        if (moved > 0) {
          if (skipped > 0) toast.success(tr("successWithSkips", { moved, skipped }));
          else toast.success(tr("success", { count: moved }));
        }
        toastFailure(rateLimitedError(failures), "reassignFailed");
      }
      applyOutcomeSelection(failures);
      router.refresh();
    } finally {
      setReassignRows(null);
      setBusy(false);
    }
  }

  return {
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
  };
}
