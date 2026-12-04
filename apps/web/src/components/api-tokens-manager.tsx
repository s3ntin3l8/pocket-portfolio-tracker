"use client";

import { SEGMENTED, SEGMENT_ITEM } from "@/components/ui/toggle-group";
import { ErrorBanner } from "@/components/ui/error-banner";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Copy, KeyRound, Plus, Trash2 } from "lucide-react";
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
 * Design (`ProfileSettings.dc.html`, "Data & connections" → API access tokens): a
 * card-row list (key-icon square + name + monospace prefix/last-used line + a scope
 * pill), a "Create token" action, and a centered create-token modal with chip-style
 * scope/expiry pickers — not the previous sortable data table + inline form. Revoke
 * (a small trailing icon per row) isn't in the static mock, but is a real feature the
 * mock doesn't know about — kept per the "preserve real functionality" rule.
 */
export function ApiTokensManager({
  client,
  initialTokens,
}: {
  client: ApiTokensClient;
  initialTokens: ApiToken[];
}) {
  const t = useTranslations("Settings");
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
      setTokens(await client.listApiTokens());
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    try {
      await client.deleteApiToken(id);
      setTokens((prev) => prev.filter((tok) => tok.id !== id));
    } catch {
      setError(true);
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

  return (
    <div className="space-y-4">
      <p className="text-body-sm text-muted-foreground">{t("tokensHint")}</p>

      {error && <ErrorBanner>{t("tokensError")}</ErrorBanner>}

      {tokens.length > 0 && (
        <div className="divide-y divide-line border-y border-line">
          {tokens.map((tok) => (
            <div key={tok.id} className="flex items-center gap-3 py-2.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-tile bg-muted text-muted-foreground">
                <KeyRound className="size-[18px]" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-body font-medium">{tok.name}</p>
                <p className="tabular truncate text-body-sm text-muted-foreground">
                  {tok.tokenPrefix}…{" · "}
                  {tok.lastUsedAt
                    ? t("tokensUsedOn", { date: formatDateTime(tok.lastUsedAt, locale) })
                    : t("tokensNever")}
                </p>
              </div>
              {/* Neutral scope badge (colour means gain or loss only); write is the ink outline. */}
              <span
                className={cn(
                  "shrink-0 rounded-pill px-2.5 text-micro font-semibold uppercase tracking-label",
                  tok.scope === "write"
                    ? "text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]"
                    : "text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)]",
                )}
              >
                {tok.scope === "write" ? t("tokensScopeWrite") : t("tokensScopeRead")}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("tokensRevoke")}
                onClick={() => revoke(tok.id)}
                className="shrink-0"
              >
                <Trash2 aria-hidden />
              </Button>
            </div>
          ))}
        </div>
      )}

      <Button type="button" variant="outline" onClick={openCreateModal}>
        <Plus aria-hidden />
        {t("tokensCreate")}
      </Button>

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
    </div>
  );
}
