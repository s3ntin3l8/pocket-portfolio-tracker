"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { Switch } from "@/components/ui/switch";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { useSaveToast } from "@/components/ui/save-toast";
import { SettingRow } from "@/components/settings-page/parts";

/**
 * Opt-in for keeping assistant conversations on the server (text only). Off by default.
 * Turning it on saves at once (toast with Undo). Turning it off deletes every stored
 * conversation, so it asks first and then confirms with "Conversations deleted" (no Undo:
 * what was deleted cannot come back).
 */
export function AssistantHistoryToggle({ enabled }: { enabled: boolean }) {
  const t = useTranslations("Settings");
  const tp = useTranslations("SettingsPage");
  const api = useApiClient();
  const router = useRouter();
  const toast = useSaveToast();
  const [on, setOn] = useState(enabled);
  const [busy, setBusy] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const labelId = useId();

  async function save(next: boolean, { undoable }: { undoable: boolean }) {
    const previous = on;
    setBusy(true);
    setOn(next);
    try {
      await api.putPreferences({ assistantSaveHistory: next });
      setConfirmOff(false);
      router.refresh();
      if (!next) toast.done(tp("conversationsDeleted"));
      else if (undoable) toast.saved(() => void save(false, { undoable: false }));
      else toast.saved();
    } catch {
      setOn(previous);
      toast.failed(() => void save(next, { undoable }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SettingRow label={t("assistantHistoryLabel")} labelId={labelId} hint={tp("historyShort")}>
        <Switch
          checked={on}
          disabled={busy}
          aria-labelledby={labelId}
          onCheckedChange={(next) =>
            next ? void save(true, { undoable: true }) : setConfirmOff(true)
          }
        />
      </SettingRow>
      <ConfirmActionDialog
        open={confirmOff}
        onOpenChange={setConfirmOff}
        sheetOnMobile
        title={t("assistantHistoryOffTitle")}
        description={t("assistantHistoryOffBody")}
        confirmLabel={t("assistantHistoryOffConfirm")}
        variant="destructive"
        busy={busy}
        onConfirm={() => void save(false, { undoable: false })}
      />
    </>
  );
}
