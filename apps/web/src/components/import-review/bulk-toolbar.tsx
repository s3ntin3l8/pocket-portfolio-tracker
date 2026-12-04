"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export interface BulkToolbarProps {
  selectedCount: number;
  busy: boolean;
  pending: string | null;
  onConfirmSelected: () => void;
  confirming: boolean;
  onRequestConfirm: () => void;
  onCancelConfirm: () => void;
  onRemoveConfirm: () => void;
  className?: string;
}

/**
 * Confirm or remove the selected drafts. Removing asks once more. On a phone the same buttons
 * sit in the bar at the bottom of the screen instead (see `PhoneBar`).
 */
export function BulkToolbar({
  selectedCount,
  busy,
  pending,
  onConfirmSelected,
  confirming,
  onRequestConfirm,
  onCancelConfirm,
  onRemoveConfirm,
  className,
}: BulkToolbarProps) {
  const t = useTranslations("Import.review.batch");
  if (selectedCount === 0) return null;
  return (
    <div
      className={cn(
        // Stuck under the top bar, so the selection's actions stay in reach down a long list.
        "sticky top-[calc(var(--topbar-h)+0.5rem)] z-20 flex flex-wrap items-center gap-2 rounded-box bg-card-2 py-1.5 pl-4 pr-1.5 @2xl:rounded-pill",
        className,
      )}
    >
      <span className="mr-auto text-body-sm font-semibold">
        {t("selected", { count: selectedCount })}
      </span>
      <SelectionActions
        busy={busy}
        pending={pending}
        onConfirmSelected={onConfirmSelected}
        confirming={confirming}
        onRequestConfirm={onRequestConfirm}
        onCancelConfirm={onCancelConfirm}
        onRemoveConfirm={onRemoveConfirm}
      />
    </div>
  );
}

/** The selection's buttons, shared by the toolbar and the phone bar. */
export function SelectionActions({
  busy,
  pending,
  onConfirmSelected,
  confirming,
  onRequestConfirm,
  onCancelConfirm,
  onRemoveConfirm,
  buttonClassName,
}: Omit<BulkToolbarProps, "selectedCount" | "className"> & { buttonClassName?: string }) {
  const t = useTranslations("Import.review.batch");
  if (confirming) {
    return (
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
        <span className="text-body-sm text-muted-foreground">{t("removePrompt")}</span>
        <Button variant="destructive" onClick={onRemoveConfirm} className={buttonClassName}>
          {t("removeConfirm")}
        </Button>
        <Button variant="outline" onClick={onCancelConfirm} className={buttonClassName}>
          {t("cancel")}
        </Button>
      </span>
    );
  }
  return (
    <>
      <Button variant="outline" onClick={onRequestConfirm} className={buttonClassName}>
        {t("remove")}
      </Button>
      <Button disabled={busy} onClick={onConfirmSelected} className={buttonClassName}>
        {pending === "confirmSelected" && <Spinner size="xs" />}
        {t("confirmSelected")}
      </Button>
    </>
  );
}
