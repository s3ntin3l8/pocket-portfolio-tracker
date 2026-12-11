"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { TriangleAlert } from "lucide-react";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { useAssistant } from "@/components/assistant/assistant-provider";
import { Switch } from "@/components/ui/switch";
import { useAutoSave } from "@/lib/use-auto-save";
import { SettingRow } from "@/components/settings-page/parts";

/** The id of the attachments warning, which describes the switch. */
export const ATTACHMENTS_WARNING_ID = "assistant-attachments-warning";

/**
 * Opt-in for attaching documents to the assistant chat. Off by default; saved at once with Undo
 * (nothing is stored, so no confirmation). Its warning (`AttachmentsWarning`) sits across under
 * the Assistant group's switches.
 */
export function AssistantAttachmentsToggle({ enabled }: { enabled: boolean }) {
  const t = useTranslations("Settings");
  const api = useApiClient();
  const router = useRouter();
  const labelId = useId();
  const auto = useAutoSave({
    value: enabled,
    save: (next: boolean) => api.putPreferences({ assistantAttachments: next }),
    onSaved: () => router.refresh(),
  });

  return (
    <SettingRow label={t("assistantAttachmentsLabel")} labelId={labelId}>
      <Switch
        checked={auto.value}
        aria-labelledby={labelId}
        aria-describedby={ATTACHMENTS_WARNING_ID}
        onCheckedChange={(next) => void auto.commit(next)}
      />
    </SettingRow>
  );
}

/**
 * A document goes to the chat provider as it is (account numbers, IBANs and names included,
 * unlike the tool results), so the warning names where it goes: the provider, or the user's own
 * server for a local one. Always shown: it explains the switch before it is turned on.
 */
export function AttachmentsWarning() {
  const t = useTranslations("Settings");
  const { status } = useAssistant();
  const warning = status?.local
    ? t("assistantAttachmentsWarningLocal")
    : status?.label
      ? t("assistantAttachmentsWarning", { provider: status.label })
      : t("assistantAttachmentsWarningGeneric");
  return (
    <p
      id={ATTACHMENTS_WARNING_ID}
      className="flex items-start gap-2.5 rounded-tile p-3 text-body-sm shadow-[inset_0_0_0_1px_var(--line-strong)]"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0">{warning}</span>
    </p>
  );
}
