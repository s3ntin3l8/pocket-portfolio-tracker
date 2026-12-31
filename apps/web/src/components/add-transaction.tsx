"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AddTransactionForm,
  type AddTransactionInitial,
  type DepotOption,
  type SubmitOutcome,
} from "@/components/add-transaction-form";
import {
  DRAFT_PARAM,
  loadDraftPrefill,
  type DraftPrefill,
} from "@/components/add-transaction-form/draft-prefill";
import { useAddShell } from "@/components/add-flow/slots";
import { Spinner } from "@/components/ui/spinner";
import { useApiClient } from "@/lib/api";
import { suppressNextHistoryBack } from "@/lib/back-to-close-stack";
import { announceImportChanged } from "@/lib/import-events";
import { refreshWithShallowUrlParams, syncUrlParams } from "@/lib/url-state";
import { Link, useRouter } from "@/i18n/navigation";

/**
 * Real-client wrapper: records the transaction, then returns to the list ("Add and enter
 * another" keeps the form open instead).
 *
 * Inside the add dialog it also reads `?draft=<importId>` (the assistant's hand-off, written by
 * the shell's opener; read reactively, since it can arrive after the dialog opened): one
 * draft prefills the form, and adding it closes that draft import as added (`closeDraft`) so the
 * transaction is not counted twice. See `loadDraftPrefill` for the other outcomes.
 */
export function AddTransaction({
  portfolioId,
  portfolios,
  onPortfolioChange,
  depotNote,
  initial,
  stickyFooter = false,
  onAssistantHandOff,
}: {
  portfolioId: string;
  /** The depots the form offers (see `AddTransactionForm`). */
  portfolios?: DepotOption[];
  onPortfolioChange?: (id: string) => void;
  depotNote?: string | null;
  /** Prefill (e.g. a harvest-suggestion sell draft, #harvestInstrument). Not an edit —
   *  no `transactionId` is passed, so the form still creates a new transaction. */
  initial?: AddTransactionInitial;
  /** See `AddTransactionForm` — sheet contexts only. */
  stickyFooter?: boolean;
  onAssistantHandOff?: (portfolio: { id: string; name: string }) => void;
}) {
  const api = useApiClient();
  const router = useRouter();
  const t = useTranslations("ByHand");
  const shell = useAddShell();
  const params = useSearchParams();
  const draftId = shell ? (params?.get(DRAFT_PARAM) ?? null) : null;

  // The draft this form has loaded (or is loading); `null` id: no draft asked for.
  const [draft, setDraft] = useState<{ id: string; result: DraftPrefill | null } | null>(null);
  // A new draft id starts loading (adjusted while rendering: the state follows the URL).
  if (draftId && draft?.id !== draftId) setDraft({ id: draftId, result: null });
  const loadingId = draft && !draft.result ? draft.id : null;
  useEffect(() => {
    if (!loadingId) return;
    const draftId = loadingId;
    let live = true;
    void loadDraftPrefill(api, draftId).then((result) => {
      if (!live) return;
      setDraft({ id: draftId, result });
      if (result.kind === "prefill" && result.portfolioId) onPortfolioChange?.(result.portfolioId);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per draft id
  }, [loadingId]);

  const prefill = draft?.result?.kind === "prefill" ? draft.result : null;
  // The draft still to close: cleared once added, so "another" does not close it twice.
  const prefillId = prefill?.importId ?? null;
  const [pendingDraft, setPendingDraft] = useState<string | null>(null);
  const [trackedPrefill, setTrackedPrefill] = useState<string | null>(null);
  if (trackedPrefill !== prefillId) {
    setTrackedPrefill(prefillId);
    setPendingDraft(prefillId);
  }

  if (loadingId || (draftId && draft?.id !== draftId)) {
    return (
      <p role="status" className="flex items-center gap-2 py-6 text-body-sm text-muted-foreground">
        <Spinner size="sm" />
        {t("draftLoading")}
      </p>
    );
  }

  const result = draft?.result ?? null;
  const notice =
    result?.kind === "prefill" && pendingDraft ? (
      <p className="text-body-sm text-muted-foreground">{t("draftNote")}</p>
    ) : result?.kind === "review" ? (
      <p className="text-body-sm text-muted-foreground">
        {result.needsReview ? t("draftNeedsReview") : t("draftReview", { count: result.count })}{" "}
        <Link
          href={`/transactions/import/${result.importId}`}
          onClick={() => {
            if (!shell) return;
            suppressNextHistoryBack();
            shell.close();
          }}
          className="text-foreground underline underline-offset-4"
        >
          {t("draftReviewLink")}
        </Link>
      </p>
    ) : result?.kind === "closed" ? (
      <p className="text-body-sm text-muted-foreground">{t("draftClosed")}</p>
    ) : result?.kind === "gone" ? (
      <p className="text-body-sm text-muted-foreground">{t("draftGone")}</p>
    ) : null;

  /**
   * The transaction is written; the draft it came from is closed, so a later review of the import
   * cannot add it a second time: marked as added and linked to the transaction, or, if that is
   * refused, discarded. A failure of both leaves a draft the user can still discard on the review
   * page, never a reason to fail the add.
   */
  async function closeDraft(importId: string, transactionId: string | undefined) {
    try {
      if (!transactionId) throw new Error("the new transaction has no id");
      await api.resolveImportManually(importId, transactionId);
    } catch (err) {
      console.warn("[add-by-hand] could not mark the draft import as added", err);
      // Refused with 409 if the resolve did go through: then the draft is closed already.
      await api.discardImport(importId).catch((discardErr: unknown) => {
        console.warn("[add-by-hand] could not discard the draft import", discardErr);
      });
    }
    announceImportChanged(importId);
  }

  async function handleSuccess({ another, transactionId }: SubmitOutcome) {
    if (pendingDraft) {
      await closeDraft(pendingDraft, transactionId);
      setPendingDraft(null);
    }
    if (draftId) syncUrlParams({ [DRAFT_PARAM]: null });
    if (another) {
      refreshWithShallowUrlParams(router);
      return;
    }
    // Inside the "+" overlay, close it first, without its history Back (which would cancel
    // the navigation): pushing a page does not close the overlay by itself.
    if (shell) {
      suppressNextHistoryBack();
      shell.close();
    }
    router.push("/transactions");
    router.refresh();
  }

  return (
    <AddTransactionForm
      // A loaded draft is a fresh form: its own initial values, its own search.
      key={prefill?.importId ?? "plain"}
      client={api}
      portfolioId={portfolioId}
      portfolios={portfolios}
      onPortfolioChange={onPortfolioChange}
      depotNote={
        // Only while the field still shows the draft's depot: the user may pick another.
        pendingDraft && prefill?.portfolioId && prefill.portfolioId === portfolioId
          ? t("fromDraft")
          : depotNote
      }
      notice={notice}
      initial={prefill?.initial ?? initial}
      initialQuery={prefill?.query ?? undefined}
      stickyFooter={stickyFooter}
      onAssistantHandOff={onAssistantHandOff}
      onSuccess={handleSuccess}
    />
  );
}
