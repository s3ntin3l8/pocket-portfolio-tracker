"use client";

import { useTranslations } from "next-intl";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";

/**
 * The one confirm step before a broker connection is ended, shared by the card's ⋯ menu and its
 * full connected body. The starter that opens it stays neutral; only this dialog's confirm is red.
 * Cancel closes it with the connection untouched, and focus returns to the starter.
 */
export function BrokerDisconnectDialog({
  broker,
  confirmLabel,
  open,
  onOpenChange,
  busy,
  onConfirm,
}: {
  /** The broker's display name, e.g. "Trade Republic". */
  broker: string;
  /** The broker's own "Disconnect" label, so the confirm matches the button that opened it. */
  confirmLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onConfirm: () => void;
}) {
  const t = useTranslations("BrokerConnection");
  return (
    <ConfirmActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("disconnectTitle", { broker })}
      description={t("disconnectBody")}
      confirmLabel={confirmLabel}
      busy={busy}
      onConfirm={onConfirm}
    />
  );
}
