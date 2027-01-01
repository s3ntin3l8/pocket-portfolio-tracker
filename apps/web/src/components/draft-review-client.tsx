"use client";

import { ErrorBanner } from "@/components/ui/error-banner";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ImportReview } from "@/components/import-review";
import { TransactionDetailSheet } from "@/components/transaction-detail-sheet";
import type { TxRow } from "@/components/transactions-table";
import { DuplicateConflictBanner } from "@/components/duplicate-conflict-banner";
import { PortfolioPicker } from "@/components/portfolio-picker";
import { depotCodesById, type CodedPortfolio } from "@/components/transactions-table/row-parts";
import {
  withUid,
  type ImportDraft,
  type ImportIssue,
  type ImportTargetPortfolio,
  type ReviewDraft,
} from "@/components/import-flow/types";
import type { DuplicateAnnotation, LikelyDuplicate } from "@portfolio/api-client";
import { useApiClient } from "@/lib/api";
import { announceImportChanged } from "@/lib/import-events";
import { useAssistant } from "@/components/assistant/assistant-provider";
import { useScopedHref } from "@/components/scope-link";
import { consumeAssistantReturn, scheduleAssistantReopen } from "@/lib/assistant-return";
import { useImportConfirm } from "@/lib/use-import-confirm";
import { useTimeout } from "@/lib/use-timeout";
import { classifyImportError } from "@/lib/import-errors";
import {
  buildImportReviewSnapshot,
  clearImportReviewSnapshot,
  readImportReviewSnapshot,
  reindexAfterPartialConfirm,
  snapshotMatchesServer,
  writeImportReviewSnapshot,
} from "@/lib/import-review-storage";
import { useRouter } from "@/i18n/navigation";

function sameLikelyDuplicate(a: LikelyDuplicate | null | undefined, b: LikelyDuplicate | null) {
  if (!a || !b) return !a && !b;
  return (
    a.kind === b.kind &&
    Boolean(a.sameRecord) === Boolean(b.sameRecord) &&
    a.source === b.source &&
    a.executedAt === b.executedAt &&
    (a.matchedTransactionId ?? null) === (b.matchedTransactionId ?? null)
  );
}

/**
 * Review and confirm an already-staged draft import (e.g. a Trade Republic sync, or a
 * parse the user navigated away from). Reuses the same `ImportReview` table as the live
 * upload flow, seeded with the draft's transactions loaded server-side. Confirming writes
 * the transactions; discarding marks the import discarded. Both return to /transactions.
 */
export function DraftReviewClient({
  importId,
  initialPortfolioId,
  drafts: initial,
  issues: initialIssues = [],
  portfolios = [],
}: {
  importId: string;
  /** Portfolio stored on the import record (pytr always has one; CSV/screenshot may not). */
  initialPortfolioId: string | null;
  drafts: ImportDraft[];
  issues?: ImportIssue[];
  portfolios?: (ImportTargetPortfolio & Partial<CodedPortfolio>)[];
}) {
  const t = useTranslations("ImportHistory");
  const ti = useTranslations("Import");
  const api = useApiClient();
  const router = useRouter();
  const scoped = useScopedHref();
  const locale = useLocale();
  const { open: openAssistant } = useAssistant();

  const [drafts, setDrafts] = useState<ReviewDraft[]>(() =>
    initial.map((d, i) => withUid(d, importId, i)),
  );
  const [issues, setIssues] = useState<ImportIssue[]>(initialIssues);
  /** The review's current "Add anyway" marks, also kept for the snapshot. */
  const [importAnyway, setImportAnywayMarks] = useState<string[]>([]);
  /**
   * The server's draft list as the review currently knows it (one entry per server
   * position, in order). A second partial confirm can land before the refreshed props
   * arrive, so re-indexing must use this list rather than the stale `initial` prop.
   */
  const [serverDrafts, setServerDrafts] = useState<Array<{ externalId?: string | null }>>(() =>
    initial.map((d) => ({ externalId: d.externalId ?? null })),
  );
  // Remount the table after a restored snapshot so its local marks seed from the snapshot.
  const [reviewKey, setReviewKey] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const lastSavedRef = useRef<string | null>(null);
  const suppressSaveRef = useRef(false);

  // Transient "N transactions imported" banner after a partial confirm.
  const [importedCount, setImportedCount] = useState<number | null>(null);
  const hideImported = useTimeout();

  // Portfolio selection: use the stored portfolioId if available, otherwise default to
  // the first portfolio in the list. The picker is only shown when there are multiple
  // portfolios and the import doesn't already have a portfolio bound.
  const [portfolioId, setPortfolioId] = useState<string>(
    initialPortfolioId ?? portfolios[0]?.id ?? "",
  );
  // The portfolio the drafts' duplicate flags were computed against (see "View" below).
  const [annotatedFor, setAnnotatedFor] = useState<string | null>(initialPortfolioId);
  const [matchTx, setMatchTx] = useState<TxRow | null>(null);
  const depotCodes = useMemo(() => depotCodesById(portfolios), [portfolios]);

  // Restore the review's unsaved edits from sessionStorage once on mount (browser reload or
  // remount after a failed refresh). Only a snapshot for this import that still matches the
  // server's draft list is used; anything else is dropped and the server's drafts stay.
  /* eslint-disable react-hooks/set-state-in-effect -- restore the saved review after hydration: the server render and first client render must match */
  useEffect(() => {
    const currentServerDrafts = initial.map((d) => ({ externalId: d.externalId ?? null }));
    const currentServerIndices = currentServerDrafts.map((_, i) => i);
    const snapshot = readImportReviewSnapshot(importId);
    if (snapshot && snapshotMatchesServer(snapshot, initial)) {
      const restoredDraftUids = new Set(snapshot.drafts.map((draft) => draft.uid));
      const restoredMarks = snapshot.importAnyway.filter((uid) => restoredDraftUids.has(uid));
      // Only adopt the saved depot while it still exists (it may have been deleted before
      // the reload), otherwise fall back to the import's own portfolio or the first one.
      const restoredPortfolioId =
        snapshot.portfolioId === "" ||
        snapshot.portfolioId === initialPortfolioId ||
        portfolios.some((p) => p.id === snapshot.portfolioId)
          ? snapshot.portfolioId
          : (initialPortfolioId ?? portfolios[0]?.id ?? "");
      setDrafts(snapshot.drafts);
      setIssues(snapshot.issues);
      setPortfolioId(restoredPortfolioId);
      setImportAnywayMarks(restoredMarks);
      setReviewKey((key) => key + 1);
      setServerDrafts(currentServerDrafts);
      const restoredSnapshot = buildImportReviewSnapshot({
        importId,
        drafts: snapshot.drafts,
        issues: snapshot.issues,
        portfolioId: restoredPortfolioId,
        importAnyway: restoredMarks,
        knownServerIdx: currentServerIndices,
      });
      lastSavedRef.current = JSON.stringify(restoredSnapshot);
      // Keep the stored baseline in step with the server list we just validated against.
      writeImportReviewSnapshot(restoredSnapshot);
    } else {
      if (snapshot) clearImportReviewSnapshot(importId);
      lastSavedRef.current = JSON.stringify(
        buildImportReviewSnapshot({
          importId,
          drafts,
          issues,
          portfolioId,
          importAnyway: [],
          knownServerIdx: currentServerIndices,
        }),
      );
    }
    setHydrated(true);
    // Only on mount for this import: later edits are this session's state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importId]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Save the review's unsaved state whenever it changes. `hydrated` starts the effect after the
  // restore read; the serialization guard skips the first run so a dropped snapshot is not
  // immediately written again.
  useEffect(() => {
    if (!hydrated || suppressSaveRef.current) return;
    const snapshot = buildImportReviewSnapshot({
      importId,
      drafts,
      issues,
      portfolioId,
      importAnyway,
      knownServerIdx: serverDrafts.map((_, index) => index),
    });
    const serialized = JSON.stringify(snapshot);
    if (serialized === lastSavedRef.current) return;
    lastSavedRef.current = serialized;
    writeImportReviewSnapshot(snapshot);
  }, [hydrated, importId, drafts, issues, portfolioId, importAnyway, serverDrafts]);

  function backToImport() {
    suppressSaveRef.current = true;
    lastSavedRef.current = null;
    clearImportReviewSnapshot(importId);
    const returnTo = consumeAssistantReturn(importId);
    if (returnTo !== null) scheduleAssistantReopen(returnTo);
    router.push(returnTo ?? scoped("/transactions"));
    router.refresh(); // surface the new transactions (and updated history) elsewhere
  }

  // Leaving the review unfinished (the page's back link or browser Back) returns to the
  // assistant too. Deferred past the StrictMode dev unmount/remount window.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      setTimeout(() => {
        if (!mountedRef.current && consumeAssistantReturn(importId) !== null) {
          openAssistant();
        }
      }, 0);
    };
  }, [importId, openAssistant]);

  const {
    error,
    setError,
    duplicateConflict,
    accountMismatch,
    pendingSubset,
    pendingAcknowledgeMismatch,
    confirm,
    enrichOneDuplicate,
    resolveDuplicate,
    setImportAnyway,
  } = useImportConfirm({
    importId,
    drafts,
    setDrafts,
    contracts: [],
    getPortfolioId: () => portfolioId || undefined,
    client: api,
    onFullSuccess: () => backToImport(),
    onPartialSuccess: (count, confirmedDrafts) => {
      setImportedCount(count);
      hideImported.schedule(() => setImportedCount(null), 5000);
      // The server pruned the confirmed rows and re-indexed what is left. Drop the old
      // snapshot and save the remaining review against the new server positions. Re-index
      // against the server list this review currently knows, not the `initial` prop: a
      // second partial confirm can land before refreshed props arrive.
      const reindexed = reindexAfterPartialConfirm(drafts, serverDrafts, confirmedDrafts);
      const remainingUids = new Set(reindexed.drafts.map((draft) => draft.uid));
      const nextMarks = importAnyway.filter((uid) => remainingUids.has(uid));
      const snapshot = buildImportReviewSnapshot({
        importId,
        drafts: reindexed.drafts,
        issues,
        portfolioId,
        importAnyway: nextMarks,
        knownServerIdx: reindexed.knownServerIdx,
      });
      clearImportReviewSnapshot(importId);
      writeImportReviewSnapshot(snapshot);
      lastSavedRef.current = JSON.stringify(snapshot);
      setDrafts(reindexed.drafts);
      setImportAnywayMarks(nextMarks);
      setServerDrafts(reindexed.serverDrafts);
      router.refresh();
    },
    getErrorMessage: (err) =>
      classifyImportError(err).reason === "transferCostBasisRequired"
        ? ti("errors.transferCostBasisRequired")
        : t("reviewError"),
  });

  function handleAddAnywayChange(uids: string[]) {
    // Before the restore read settles, an empty report is the initial table mount — not the
    // user clearing the marks — so it must not overwrite the marks a snapshot is restoring.
    if (!hydrated) {
      setImportAnyway(uids);
      return;
    }
    setImportAnywayMarks((prev) =>
      prev.length === uids.length && prev.every((uid, index) => uid === uids[index]) ? prev : uids,
    );
    setImportAnyway(uids);
  }

  function applyAnnotations(annotations: DuplicateAnnotation[], pid: string) {
    setAnnotatedFor(pid);
    const byServerIdx = new Map(annotations.map((a) => [a.draftIndex, a]));
    setDrafts((ds) => {
      let changed = false;
      const next = ds.map((d) => {
        const ann = byServerIdx.get(d._serverIdx);
        const likelyDuplicate: LikelyDuplicate | null = ann
          ? {
              kind: ann.kind,
              sameRecord: ann.sameRecord,
              source: ann.matchedSource,
              executedAt: ann.matchedExecutedAt,
              matchedTransactionId: ann.matchedTransactionId,
            }
          : null;
        if (sameLikelyDuplicate(d.likelyDuplicate, likelyDuplicate)) return d;
        changed = true;
        return { ...d, likelyDuplicate };
      });
      // Keep the same array when nothing changed, so an unchanged advisory check does not
      // look like a review edit and write a snapshot on a clean first visit.
      return changed ? next : ds;
    });
  }

  function recheckDuplicates(pid: string) {
    void api
      .checkImportDuplicates(importId, pid)
      .then(({ annotations }) => applyAnnotations(annotations, pid))
      .catch(() => {});
  }

  // The advisory duplicate annotations are computed against a portfolio — and the
  // portfolio the user ends up confirming into may not be the one the upload was
  // annotated for. Re-fetch them for the effective target so the badges (and the
  // "confirm all" filter that uses them) always describe the portfolio the import
  // actually goes into.
  useEffect(() => {
    if (!portfolioId) return;
    let cancelled = false;
    void api
      .checkImportDuplicates(importId, portfolioId)
      .then(({ annotations }) => {
        if (!cancelled) applyAnnotations(annotations, portfolioId);
      })
      .catch(() => {
        // Advisory only — the confirm gate is authoritative.
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importId, portfolioId]);

  // "View" on an enrichment draft: the committed transaction it will enrich, opened in the
  // same detail sheet Activity uses, fetched by id from the portfolio the flags were computed
  // against (the review stays on screen underneath). Until the target portfolio's re-check has
  // answered, the flags may name another portfolio's transaction, so View is not offered.
  async function viewMatch(transactionId: string) {
    if (!portfolioId) return;
    try {
      const rows = await api.listTransactionsByIds(portfolioId, [transactionId]);
      const row = rows.find((r) => r.id === transactionId) as TxRow | undefined;
      if (row) setMatchTx(row);
      else setError(ti("review.viewMatchFailed"));
    } catch {
      setError(ti("review.viewMatchFailed"));
    }
  }

  function updateDraft(uid: string, patch: Partial<ImportDraft>) {
    setDrafts((ds) => ds.map((d) => (d.uid === uid ? { ...d, ...patch } : d)));
  }

  // Promote a mapped issue into a draft, then drop it from the issues list.
  function mapIssue(eventId: string, draft: ImportDraft) {
    setDrafts((ds) => [...ds, withUid(draft, importId, -1)]);
    setIssues((is) => is.filter((i) => i.eventId !== eventId));
  }

  function removeDraft(uid: string) {
    setDrafts((ds) => ds.filter((d) => d.uid !== uid));
  }

  function removeMany(uids: string[]) {
    const set = new Set(uids);
    setDrafts((ds) => ds.filter((d) => !set.has(d.uid)));
  }

  async function discard() {
    try {
      await api.discardImport(importId);
      announceImportChanged(importId);
      backToImport();
    } catch {
      // The error is surfaced by the shared hook state if confirm was in flight;
      // for discard we rely on the global error boundary (discard failure is rare).
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {error && <ErrorBanner>{error}</ErrorBanner>}
      {importedCount !== null && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-box bg-card px-[1.15rem] py-3 text-body-sm"
        >
          <CheckCircle2 className="size-4 shrink-0" />
          {t("importedBanner", { count: importedCount })}
        </div>
      )}
      {/* Account-mismatch warning (#197): file looks like it belongs to another portfolio. */}
      {accountMismatch && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-box bg-card px-[1.15rem] py-3 text-body-sm shadow-[inset_0_0_0_1.5px_var(--foreground)]"
        >
          <AlertCircle className="size-4 shrink-0 text-warning" />
          <span className="flex-1">
            {accountMismatch.kind === "other_portfolio"
              ? ti("accountMismatch.otherPortfolio", {
                  portfolio: accountMismatch.matchedName ?? "",
                  account: accountMismatch.detected,
                })
              : ti("accountMismatch.noMatch", { account: accountMismatch.detected })}
          </span>
          <Button variant="outline" onClick={() => void confirm(undefined, true)}>
            {ti("accountMismatch.importAnyway")}
          </Button>
        </div>
      )}
      {duplicateConflict && (
        <DuplicateConflictBanner
          conflict={duplicateConflict}
          onEnrich={(d) => void enrichOneDuplicate(d)}
          onResolve={(d, action) => void resolveDuplicate(d, action)}
          onImportAnyway={() =>
            void confirm(
              pendingSubset.current.map((d) => d.uid),
              pendingAcknowledgeMismatch.current,
              true,
            )
          }
        />
      )}
      <ImportReview
        key={`${importId}:${reviewKey}`}
        drafts={drafts}
        issues={issues}
        onMapIssue={mapIssue}
        onUpdate={updateDraft}
        onRemove={removeDraft}
        onRemoveMany={removeMany}
        onConfirm={(uids, importAnyway) => confirm(uids, false, false, importAnyway)}
        onAddAnywayChange={handleAddAnywayChange}
        initialAddAnyway={importAnyway}
        onViewMatch={
          portfolioId && annotatedFor === portfolioId ? (id) => void viewMatch(id) : undefined
        }
        onDiscard={discard}
        target={
          portfolios.length > 1 ? (
            <PortfolioPicker
              portfolios={portfolios}
              value={portfolioId}
              depotCodes={depotCodes.size > 0 ? depotCodes : undefined}
              onChange={(pid) => {
                setPortfolioId(pid);
                recheckDuplicates(pid);
              }}
              ariaLabel={ti("targetPortfolio")}
              triggerClassName="h-hit w-full rounded-pill bg-card px-4 text-body-sm font-medium shadow-[inset_0_0_0_1px_var(--line-strong)]!"
            />
          ) : undefined
        }
      />
      <TransactionDetailSheet
        tx={matchTx}
        open={matchTx !== null}
        onOpenChange={(open) => {
          if (!open) setMatchTx(null);
        }}
        // Shown in its own currency: the review has no display-currency context.
        scopeCurrency={matchTx?.currency}
        // Edit opens in a new tab, so the review's unsaved edits and marks stay.
        onEdit={(tx) =>
          window.open(scoped(`/${locale}/transactions/${tx.id}/edit`), "_blank", "noopener")
        }
        onDeleted={() => {
          setMatchTx(null);
          // The enrichment target is gone: re-flag the drafts against what is left.
          if (portfolioId) recheckDuplicates(portfolioId);
          router.refresh();
        }}
      />
    </div>
  );
}
