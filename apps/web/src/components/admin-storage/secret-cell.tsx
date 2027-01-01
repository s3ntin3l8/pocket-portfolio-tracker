"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Collapsible } from "@/components/ui/collapsible";
import { AlertCircle, Pencil } from "lucide-react";
import type { StorageSecretInput } from "@portfolio/api-client";
import { CredentialEditorPanel } from "@/components/admin/credential-editor-panel";
import { SourceBadge } from "./source-badge";

/**
 * The S3 secret access key — write-only and masked, same shape as a provider API key, so
 * it reuses the B1 inline `CredentialEditorPanel` (pencil / "Set" pill → expanding editor)
 * rather than the design's plain always-visible password field: the design's static state
 * model treats the secret as just another form field saved with everything else, but the
 * real API keeps it a distinct write-only PUT/DELETE endpoint (never returned to the
 * client), which needs the same two-step open/save/clear flow every other credential here
 * uses — not a field that silently saves on the next general "Save settings" click.
 */
export function SecretCell({
  encryptionEnabled,
  hasSecret,
  secretHint,
  secretSource,
  onSet,
  onClear,
}: {
  encryptionEnabled: boolean;
  hasSecret: boolean;
  secretHint: string;
  secretSource: "db" | "env"; // pragma: allowlist secret
  onSet: (body: StorageSecretInput) => Promise<void>;
  onClear: () => Promise<void>;
}) {
  const t = useTranslations("Admin");
  const [editing, setEditing] = useState(false);
  const panelId = useId();

  if (!encryptionEnabled) {
    return (
      <div className="space-y-1.5">
        <label className="block px-0.5 text-body-sm font-medium text-muted-foreground">
          {t("storageSecretKey")}
        </label>
        <div className="flex items-center gap-1.5 text-body-sm font-medium text-foreground">
          <AlertCircle className="size-3.5 shrink-0" aria-hidden />
          {t("storageEncryptionRequired")}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-1 px-0.5">
        <label className="text-body-sm font-medium text-muted-foreground">
          {t("storageSecretKey")}
        </label>
        <SourceBadge source={secretSource} />
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <span className="flex min-h-hit min-w-0 flex-1 items-center truncate rounded-pill bg-muted px-4 text-body text-muted-foreground">
          {hasSecret ? secretHint : t("storageSecretNone")}
        </span>
        {hasSecret ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-expanded={editing}
            aria-controls={panelId}
            onClick={() => setEditing((v) => !v)}
            aria-label={t("editCredential")}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <Pencil aria-hidden />
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={editing}
            aria-controls={panelId}
            onClick={() => setEditing(true)}
            className="shrink-0"
          >
            {t("credentialSet")}
          </Button>
        )}
      </div>
      <Collapsible open={editing} id={panelId}>
        <div className="mt-2">
          <CredentialEditorPanel
            label={t("storageSecretKey")}
            hasCredential={hasSecret}
            hint={secretHint}
            onSave={(apiKey) => onSet({ apiKey })}
            onClear={onClear}
            onClose={() => setEditing(false)}
          />
        </div>
      </Collapsible>
    </div>
  );
}
