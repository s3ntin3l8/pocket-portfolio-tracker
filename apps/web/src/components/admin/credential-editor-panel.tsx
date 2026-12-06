"use client";

import { useCallback, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Eye, EyeOff, Lock, Trash2 } from "lucide-react";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { useSaveToast } from "@/components/ui/save-toast";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useApiCall } from "@/lib/use-api-call";

/**
 * Every save is confirmed by the save toast ("Key saved" / "Connection saved", no Undo: a key
 * cannot be put back), and Clear key asks first (a dialog naming the key, a bottom sheet on
 * phones) before it removes the stored key and shows "Key cleared".
 *
 * The design's inline expanding credential editor (`Admin Settings.dc.html`) — a card-2
 * inset panel that opens *below* a provider/secret row rather than in a shadcn `Dialog`
 * popup. Value/show/busy/error state is self-contained here (not shared with
 * `admin/use-credential-dialog.ts`, which still backs the `Dialog`-based storage secret
 * cell until that's rebuilt too — see PR B2); *visibility* (which row's editor is open)
 * is owned by the parent list so only one editor is expanded at a time.
 */
export function CredentialEditorPanel({
  label,
  isUrl,
  initialValue = "",
  urlPlaceholder,
  optionalKey,
  hasKey,
  hasCredential,
  hint,
  onSave,
  onClear,
  onClose,
}: {
  /** Provider label, interpolated into "API key · {label}" (or "URL · {label}"). */
  label: string;
  /** Ollama-style URL-based credential — no show/hide eye, `type="url"`, different placeholder. */
  isUrl?: boolean;
  /** Prefill (the URL currently in use). */
  initialValue?: string;
  /** Placeholder for the URL field; defaults to Ollama's. */
  urlPlaceholder?: string;
  /** A URL credential that also takes an optional API key (an authenticated OpenAI-compatible server). */
  optionalKey?: boolean;
  /** An API key is already stored (only meaningful with `optionalKey`). */
  hasKey?: boolean;
  hasCredential: boolean;
  /** The stored key's masked hint ("••••a1b2"), named in the Clear key confirm. */
  hint?: string | null;
  /** `key` is the optional API key, only passed (non-empty) when `optionalKey` and one was typed. */
  onSave: (value: string, key?: string) => Promise<void>;
  onClear: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useTranslations("Admin");
  const tv = useTranslations("AdminView");
  const toast = useSaveToast();
  const [confirming, setConfirming] = useState(false);
  const [value, setValue] = useState(initialValue);
  const [key, setKey] = useState("");
  const [showValue, setShowValue] = useState(false);

  const [saveState, save] = useApiCall(
    useCallback(async () => {
      const v = value.trim();
      if (!v) return;
      const k = optionalKey ? key.trim() : "";
      await (k ? onSave(v, k) : onSave(v));
      onClose();
      toast.done(isUrl ? tv("connectionSaved") : tv("keySaved"));
    }, [value, key, optionalKey, onSave, onClose, toast, isUrl, tv]),
    { fallbackMessage: t("credentialError") },
  );
  const [clearState, clear] = useApiCall(
    useCallback(async () => {
      await onClear();
      setConfirming(false);
      onClose();
      toast.done(tv("keyCleared"));
    }, [onClear, onClose, toast, tv]),
    { fallbackMessage: t("credentialError") },
  );

  const inputId = useId();
  const keyId = useId();
  const busy = saveState.busy || clearState.busy;
  const error = saveState.error;
  const trimmed = value.trim();

  return (
    <div className="pb-3">
      <div className="rounded-tile bg-muted p-3.5">
        <label
          htmlFor={inputId}
          className="mb-1.5 block px-0.5 text-body-sm font-medium text-muted-foreground"
        >
          {isUrl ? t("credentialEditorUrlLabel", { label }) : t("credentialEditorLabel", { label })}
        </label>
        <div className="relative">
          <Input
            id={inputId}
            type={isUrl ? "url" : showValue ? "text" : "password"}
            placeholder={
              isUrl ? (urlPlaceholder ?? t("visionUrlPlaceholder")) : t("credentialPlaceholder")
            }
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="pr-12"
            autoComplete="off"
            autoFocus
          />
          {!isUrl && (
            <button
              type="button"
              onClick={() => setShowValue((v) => !v)}
              className="absolute inset-y-0 right-0 flex min-w-hit items-center justify-center rounded-pill text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              aria-label={showValue ? t("credentialHide") : t("credentialShow")}
            >
              {showValue ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
            </button>
          )}
        </div>
        {isUrl && optionalKey && (
          <div className="mt-2.5">
            <label
              htmlFor={keyId}
              className="mb-1.5 block px-0.5 text-body-sm font-medium text-muted-foreground"
            >
              {t("credentialEditorOptionalKeyLabel", { label })}
            </label>
            <Input
              id={keyId}
              type="password"
              placeholder={t("credentialPlaceholder")}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              autoComplete="off"
            />
            {hasKey && (
              <p className="mt-1 px-0.5 text-body-sm text-muted-foreground">
                {t("credentialOptionalKeyKeep")}
              </p>
            )}
          </div>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Button type="button" onClick={() => void save()} disabled={busy || !trimmed}>
            {busy && !clearState.busy ? <Spinner size="sm" /> : t("credentialSave")}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("credentialCancel")}
          </Button>
          <span className="flex-1" />
          {hasCredential && (
            // Destructive: asks first (`ConfirmActionDialog` below).
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirming(true)}
              disabled={busy}
            >
              <Trash2 aria-hidden />
              {t("credentialClear")}
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-2 text-body-sm text-destructive">
            {error}
          </p>
        )}
        {/* Only true for API keys — a URL override (e.g. Ollama's) is saved as plain text
            even though writing it still requires encryption to be enabled server-side
            (services/api/src/routes/admin/ai.ts gates the credential route on
            `encryption.isEnabled`, not just the key case), so don't claim it's encrypted. */}
        {!isUrl && (
          <p className="mt-2.5 flex items-center gap-1.5 text-body-sm text-muted-foreground">
            <Lock className="size-3.5 shrink-0" aria-hidden />
            {t("credentialStoredEncrypted")}
          </p>
        )}
      </div>
      <ConfirmActionDialog
        open={confirming}
        onOpenChange={(open) => !clearState.busy && setConfirming(open)}
        sheetOnMobile
        variant="destructive"
        title={tv("clearKeyTitle")}
        subject={hint ? `${label} · ${hint}` : label}
        description={tv("clearKeyBody")}
        confirmLabel={t("credentialClear")}
        busy={clearState.busy}
        onConfirm={() => void clear()}
      >
        {clearState.error && (
          <p role="alert" className="text-body-sm text-destructive">
            {clearState.error}
          </p>
        )}
      </ConfirmActionDialog>
    </div>
  );
}
