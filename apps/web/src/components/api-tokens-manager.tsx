"use client";

import { SEGMENTED, SEGMENT_ITEM } from "@/components/ui/toggle-group";
import { useSlidingPill } from "@/components/ui/sliding-pill";
import { ErrorBanner } from "@/components/ui/error-banner";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { useSaveToast } from "@/components/ui/save-toast";
import { SettingsGroup } from "@/components/settings-page/parts";
import { Spinner } from "@/components/ui/spinner";
import type { ApiClient, ApiToken } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { copyToClipboard } from "@/lib/copy";
import { useTimeout } from "@/lib/use-timeout";
import { cn, formatDateTime } from "@/lib/utils";

const EXPIRY_OPTIONS = [
  { value: "30", labelKey: "tokensExpiry30" },
  { value: "90", labelKey: "tokensExpiry90" },
  { value: "365", labelKey: "tokensExpiry365" },
  { value: "", labelKey: "tokensExpiryNever" },
] as const;

/** The slice of the API client this manager needs (injectable for tests). */
export type ApiTokensClient = Pick<
  ApiClient,
  "listApiTokens" | "createApiToken" | "deleteApiToken"
>;

/**
 * Settings › Assistant and access › Access tokens: the "Create" action on the group's heading
 * row, then one row per token on a shared grid (name and prefix, scope, last used, Revoke) with a
 * header row from 760px. Create opens the create dialog; the secret is shown once in it and the
 * save toast says "Token created". Revoke asks first (the confirm names the token), then "Token
 * revoked". `children` closes the group (the "Connect an AI assistant" row).
 */
export function ApiTokensManager({
  client,
  initialTokens,
  children,
}: {
  client: ApiTokensClient;
  initialTokens: ApiToken[];
  children?: React.ReactNode;
}) {
  const t = useTranslations("Settings");
  const tp = useTranslations("SettingsPage");
  const toast = useSaveToast();
  const scopeSwitchRef = useSlidingPill<HTMLDivElement>();
  const expirySwitchRef = useSlidingPill<HTMLDivElement>();
  const [revoking, setRevoking] = useState<ApiToken | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const locale = useLocale();
  const [tokens, setTokens] = useState<ApiToken[]>(initialTokens);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"read" | "write">("read");
  const [expiresInDays, setExpiresInDays] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  // The plaintext secret is returned exactly once, on creation — held here until the
  // user dismisses it. It is never re-fetchable.
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");
  const revertCopied = useTimeout();

  function openCreateModal() {
    setName("");
    setScope("read");
    setExpiresInDays("");
    setError(false);
    setNewSecret(null);
    setCopied("idle");
    setModalOpen(true);
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(false);
    try {
      const days = Number.parseInt(expiresInDays, 10);
      const created = await client.createApiToken({
        name: name.trim(),
        scope,
        ...(Number.isFinite(days) && days > 0 ? { expiresInDays: days } : {}),
      });
      setNewSecret(created.token);
      toast.done(tp("tokenCreated"));
      setTokens(await client.listApiTokens());
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(token: ApiToken) {
    setRevokeBusy(true);
    try {
      await client.deleteApiToken(token.id);
      setTokens((prev) => prev.filter((tok) => tok.id !== token.id));
      setRevoking(null);
      toast.done(tp("tokenRevoked"));
    } catch {
      setRevoking(null);
      toast.failed(() => void revoke(token));
    } finally {
      setRevokeBusy(false);
    }
  }

  async function copySecret() {
    if (!newSecret) return;
    const ok = await copyToClipboard(newSecret);
    setCopied(ok ? "ok" : "fail");
    // Revert the button label after a moment so it reads as a confirmation, not a state. A
    // second copy restarts the full 2 s; a revert pending at unmount is dropped.
    revertCopied.schedule(() => setCopied("idle"), 2000);
  }

  const grid =
    "grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 tab:grid-cols-[2.5rem_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]";

  return (
    <SettingsGroup
      title={tp("tokensTitle")}
      action={
        <Button type="button" variant="outline" size="sm" onClick={openCreateModal}>
          <Plus aria-hidden />
          {tp("tokensCreateShort")}
        </Button>
      }
    >
      <p className="text-body-sm text-muted-foreground tab:hidden">{tp("tokensHintShort")}</p>

      {tokens.length === 0 ? (
        <p className="py-2.5 text-body-sm text-muted-foreground">{tp("tokensEmpty")}</p>
      ) : (
        <div className="grid">
          {/* Column labels for sighted users; each row names its own scope and last use. */}
          <div aria-hidden className={cn(grid, "hidden pb-1.5 tab:grid")}>
            <span />
            <span className="text-body-sm text-muted-foreground">{t("tokensName")}</span>
            <span className="text-body-sm text-muted-foreground">{t("tokensScope")}</span>
            <span className="text-body-sm text-muted-foreground">{t("tokensLastUsed")}</span>
            <span className="w-hit" />
          </div>
          <ul className="grid">
            {tokens.map((tok) => (
              <li key={tok.id} className={cn(grid, "min-h-hit border-t border-line py-2")}>
                <span className="flex justify-center text-muted-foreground max-tab:row-span-3">
                  <KeyRound className="size-[18px]" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-body font-medium">{tok.name}</span>
                  <span className="tabular block truncate text-body-sm text-muted-foreground">
                    {tok.tokenPrefix}…
                  </span>
                </span>
                {/* Phones: scope and last use stack under the name, the button stays at the right. */}
                <span className="max-tab:col-start-2 max-tab:pt-1">
                  <ScopeBadge scope={tok.scope} />
                </span>
                <span className="text-body-sm text-muted-foreground max-tab:col-start-2">
                  {lastUsed(tok)}
                </span>
                <span className="max-tab:col-start-3 max-tab:row-span-3 max-tab:row-start-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={tp("tokenRevokeName", { name: tok.name })}
                    onClick={() => setRevoking(tok)}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {children}

      <ConfirmActionDialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
        sheetOnMobile
        title={tp("tokenRevokeTitle", { name: revoking?.name ?? "" })}
        description={tp("tokenRevokeBody")}
        confirmLabel={t("tokensRevoke")}
        busy={revokeBusy}
        onConfirm={() => revoking && void revoke(revoking)}
      />

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent
          size="sm"
          mobileHeader={{ title: newSecret ? t("tokensCreatedTitle") : t("tokensCreateTitle") }}
        >
          <div className="grid gap-4 p-4 md:p-6">
            {newSecret ? (
              <>
                <DialogHeader>
                  <DialogTitle className="max-md:sr-only">{t("tokensCreatedTitle")}</DialogTitle>
                  <DialogDescription>{t("tokensCreatedWarning")}</DialogDescription>
                </DialogHeader>
                <div className="flex items-center gap-2">
                  <code className="flex min-h-hit flex-1 items-center overflow-x-auto rounded-tile bg-muted px-3 font-mono text-body-sm">
                    {newSecret}
                  </code>
                  <Button
                    type="button"
                    variant={copied === "ok" ? "default" : "outline"}
                    onClick={copySecret}
                    aria-live="polite"
                  >
                    {copied === "ok" ? <Check aria-hidden /> : <Copy aria-hidden />}
                    {copied === "ok"
                      ? t("tokensCopied")
                      : copied === "fail"
                        ? t("tokensCopyFailed")
                        : t("tokensCopy")}
                  </Button>
                </div>
                <Button type="button" onClick={() => setModalOpen(false)} className="w-full">
                  {t("tokensDone")}
                </Button>
              </>
            ) : (
              <>
                <DialogHeader>
                  <DialogTitle className="max-md:sr-only">{t("tokensCreateTitle")}</DialogTitle>
                  <DialogDescription>{t("tokensCreateSubtitle")}</DialogDescription>
                </DialogHeader>

                <form onSubmit={create} className="space-y-4">
                  {error && <ErrorBanner>{t("tokensError")}</ErrorBanner>}

                  <div className="space-y-1.5">
                    <Label htmlFor="token-name">{t("tokensName")}</Label>
                    <Input
                      id="token-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={t("tokensNamePlaceholder")}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label id="token-scope-label">{t("tokensScope")}</Label>
                    <div
                      ref={scopeSwitchRef}
                      role="radiogroup"
                      aria-labelledby="token-scope-label"
                      className={cn(SEGMENTED, "flex w-full")}
                    >
                      {(["read", "write"] as const).map((s) => (
                        <button
                          key={s}
                          type="button"
                          role="radio"
                          aria-checked={scope === s}
                          onClick={() => setScope(s)}
                          data-state={scope === s ? "on" : "off"}
                          className={cn(SEGMENT_ITEM, "flex-1 px-2")}
                        >
                          {s === "read" ? t("tokensScopeRead") : t("tokensScopeWrite")}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label id="token-expiry-label">{t("tokensExpiry")}</Label>
                    <div
                      ref={expirySwitchRef}
                      role="radiogroup"
                      aria-labelledby="token-expiry-label"
                      className="flex flex-wrap gap-2"
                    >
                      {EXPIRY_OPTIONS.map((o) => (
                        <button
                          key={o.labelKey}
                          type="button"
                          role="radio"
                          aria-checked={expiresInDays === o.value}
                          onClick={() => setExpiresInDays(o.value)}
                          data-state={expiresInDays === o.value ? "on" : "off"}
                          className={cn(
                            SEGMENT_ITEM,
                            "border-0 px-3.5 shadow-[inset_0_0_0_1px_var(--line-strong)] data-[state=on]:shadow-none",
                          )}
                        >
                          {t(o.labelKey)}
                        </button>
                      ))}
                    </div>
                    <p className="text-body-sm text-muted-foreground">
                      {expiresInDays
                        ? t("tokensExpiryNoteDays", { days: expiresInDays })
                        : t("tokensExpiryNoteNever")}
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-1">
                    <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                      {t("tokensCancel")}
                    </Button>
                    <Button type="submit" disabled={busy || !name.trim()}>
                      {busy && <Spinner size="sm" />}
                      {t("tokensCreate")}
                    </Button>
                  </div>
                </form>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </SettingsGroup>
  );

  function lastUsed(tok: ApiToken) {
    return tok.lastUsedAt
      ? t("tokensUsedOn", { date: formatDateTime(tok.lastUsedAt, locale) })
      : tp("tokensNeverUsed");
  }
}

/** Neutral scope badge (colour means gain or loss only); write is the ink outline. */
function ScopeBadge({ scope }: { scope: ApiToken["scope"] }) {
  const t = useTranslations("Settings");
  return (
    <span
      className={cn(
        "inline-flex shrink-0 rounded-pill px-2.5 text-micro font-semibold uppercase tracking-label",
        scope === "write"
          ? "text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]"
          : "text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)]",
      )}
    >
      {scope === "write" ? t("tokensScopeWrite") : t("tokensScopeRead")}
    </span>
  );
}
