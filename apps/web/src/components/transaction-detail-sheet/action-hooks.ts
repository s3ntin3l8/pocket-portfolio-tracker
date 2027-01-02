"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  apiErrorCode,
  type ApiClient,
  type Anomaly,
  type TransactionStatus,
} from "@portfolio/api-client";
import type { TxRow } from "@/components/transactions-table";

export function useTransactionActions(
  api: ApiClient,
  router: { refresh: () => void },
  tx: TxRow | null,
  afterDraftChange?: (importIds: Iterable<string | null | undefined>) => Promise<void>,
) {
  const ts = useTranslations("Manage.status");
  const [dismissing, setDismissing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);

  async function dismissAnomaly(anomaly: Anomaly, onOpenChange: (open: boolean) => void) {
    if (!anomaly || !tx) return;
    setDismissing(true);
    try {
      await api.dismissAnomaly(tx.portfolioId, tx.id, anomaly.code);
      onOpenChange(false);
      router.refresh();
    } catch {
      // Leave the sheet open on failure so the user can retry.
    } finally {
      setDismissing(false);
    }
  }

  async function onDelete(
    onDeleted: () => void,
    onOpenChange: (open: boolean) => void,
    resetConfirm: () => void,
  ) {
    if (!tx) return;
    setDeleting(true);
    try {
      await api.deleteTransaction(tx.portfolioId, tx.id);
      router.refresh();
      onDeleted();
      onOpenChange(false);
      if (tx.status === "draft") await afterDraftChange?.([tx.importId]);
    } finally {
      setDeleting(false);
      resetConfirm();
    }
  }

  async function downloadReceipt() {
    if (!tx) return;
    try {
      const { url } = await api.getTransactionDocumentUrl(tx.portfolioId, tx.id);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      // Signed URL fetch failed — silently ignore.
    }
  }

  async function setStatus(next: TransactionStatus) {
    if (!tx || next === (tx.status ?? "normal") || statusBusy) return;
    setStatusBusy(true);
    try {
      await api.setTransactionStatus(tx.portfolioId, tx.id, next);
      router.refresh();
      if (tx.status === "draft") await afterDraftChange?.([tx.importId]);
    } catch (err) {
      if (apiErrorCode(err) === "merger_leg_locked") {
        toast.error(ts("mergerLegLocked"));
        return;
      }
      throw err;
    } finally {
      setStatusBusy(false);
    }
  }

  return {
    dismissing,
    deleting,
    statusBusy,
    dismissAnomaly,
    onDelete,
    downloadReceipt,
    setStatus,
  };
}
