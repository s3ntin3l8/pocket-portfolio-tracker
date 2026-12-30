"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ApiError, apiErrorCode, type ApiClient } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SettingsGroup } from "@/components/settings-page/parts";
import { signOutAndClearCaches } from "@/components/sign-out-button";

/** The slice of the API client this panel needs (injectable for tests). */
export type DeleteAccountClient = Pick<ApiClient, "deleteMe">;

type Failure = "mismatch" | "lastAdmin" | "rateLimited" | "session" | "other";

function failureOf(err: unknown): Failure {
  if (err instanceof ApiError && err.status === 429) return "rateLimited";
  const code = apiErrorCode(err);
  if (code === "confirmation_mismatch") return "mismatch";
  if (code === "last_admin") return "lastAdmin";
  if (code === "interactive_session_required") return "session";
  return "other";
}

/**
 * Settings › Maintenance › Delete account: the whole account, after a confirmation the API
 * checks. A local account types its current password, a single sign-on account its e-mail
 * address (and is told that signing in again creates a new, empty account). On success the
 * app signs out and drops its caches.
 */
export function DeleteAccountPanel({
  client,
  email,
  local,
}: {
  client: DeleteAccountClient;
  email: string;
  /** A local email/password account, as opposed to a single sign-on one. */
  local: boolean;
}) {
  const t = useTranslations("Settings");
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const filled = local ? value.length > 0 : value.trim().length > 0;

  function changeOpen(next: boolean) {
    // A delete in flight cannot be called off, so the dialog stays until it answers.
    if (busy) return;
    setOpen(next);
    setValue("");
    setFailure(null);
  }

  async function confirm() {
    if (busy || !filled) return;
    setBusy(true);
    setFailure(null);
    try {
      await client.deleteMe(local ? { password: value } : { email: value.trim() });
    } catch (err) {
      setFailure(failureOf(err));
      setBusy(false);
      return;
    }
    // Stays busy: the account is gone and the page is about to leave.
    await signOutAndClearCaches();
  }

  const failureText: Record<Failure, string> = {
    mismatch: local ? t("deleteAccountWrongPassword") : t("deleteAccountWrongEmail"),
    lastAdmin: t("deleteAccountLastAdmin"),
    rateLimited: t("deleteAccountRateLimited"),
    session: t("deleteAccountSessionRequired"),
    other: t("deleteAccountError"),
  };

  return (
    <SettingsGroup
      title={t("deleteAccountTitle")}
      wrapAction
      action={
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          {t("deleteAccountOpen")}
        </Button>
      }
    >
      <p className="text-body-sm text-muted-foreground">{t("deleteAccountHint")}</p>
      <ConfirmActionDialog
        open={open}
        onOpenChange={changeOpen}
        title={t("deleteAccountTitle")}
        subject={email}
        description={t("deleteAccountDescription")}
        confirmLabel={t("deleteAccountConfirm")}
        busy={busy}
        confirmDisabled={!filled}
        onConfirm={() => void confirm()}
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          {!local && <p className="text-sm text-muted-foreground">{t("deleteAccountRecreated")}</p>}
          {failure && <ErrorBanner>{failureText[failure]}</ErrorBanner>}
          <div className="space-y-1.5">
            <Label htmlFor="delete-account-confirmation">
              {local ? t("currentPasswordLabel") : t("deleteAccountEmailLabel")}
            </Label>
            <Input
              id="delete-account-confirmation"
              type={local ? "password" : "email"}
              autoComplete={local ? "current-password" : "off"}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
        </form>
      </ConfirmActionDialog>
    </SettingsGroup>
  );
}
