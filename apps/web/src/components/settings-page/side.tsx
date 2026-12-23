"use client";

import * as React from "react";
import { useId } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronRight, LogOut, ShieldCheck, TriangleAlert } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { useAutoSaveField } from "@/lib/use-auto-save";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useSaveToast } from "@/components/ui/save-toast";
import { signOutAndClearCaches } from "@/components/sign-out-button";
import { ChangePassword } from "@/components/change-password";
import { SettingRow, SideBox } from "@/components/settings-page/parts";
import { useCheckedDate, useIntegrityReport } from "@/components/settings-page/integrity-store";

export const ACCOUNTS_HREF = "/accounts?from=settings";

/** The two-letter monogram of the login (name, else email). */
export function initialsOf(name: string | null, email: string) {
  return (name?.trim() || email || "").slice(0, 2).toUpperCase() || "?";
}

/** The status line with the alert mark (ink, no colour) when it needs attention. */
export function StatusLine({
  alert,
  className,
  children,
}: {
  alert: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <p className={cn("flex items-start gap-2 text-body-sm", className)}>
      {alert && <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** "Accounts": counts, what needs attention, and the way to people and depots. */
export function AccountsBox({
  counts,
  attention,
}: {
  /** "2 people · 7 depots". */
  counts: string;
  /** "2 need attention", or null when nothing does. */
  attention: string | null;
}) {
  const tp = useTranslations("SettingsPage");
  return (
    <SideBox title={tp("accountsTitle")}>
      <p className="text-body">{counts}</p>
      {attention && <StatusLine alert>{attention}</StatusLine>}
      <Link
        href={ACCOUNTS_HREF}
        className={cn(
          buttonVariants({ variant: "outline" }),
          "mt-1 h-auto w-full whitespace-normal text-center",
        )}
      >
        {tp("manageAccounts")}
      </Link>
    </SideBox>
  );
}

/** "Server" (admins only): the Admin overview's status line and "Open admin". */
export function ServerBox({ line, alert }: { line: string | null; alert: boolean }) {
  const tp = useTranslations("SettingsPage");
  return (
    <SideBox title={tp("serverTitle")}>
      {line && <StatusLine alert={alert}>{line}</StatusLine>}
      <Link href="/admin" className={cn(buttonVariants({ variant: "outline" }), "mt-1 w-full")}>
        <ShieldCheck aria-hidden />
        {tp("openAdmin")}
      </Link>
    </SideBox>
  );
}

/** The icon-only sign-out button (named for screen readers). */
export function SignOutIconButton() {
  const t = useTranslations("Settings");
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={t("signOut")}
      onClick={() => void signOutAndClearCaches()}
    >
      <LogOut aria-hidden />
    </Button>
  );
}

/** Monogram, login name and email, with Sign out (unless `signOut` is off). */
export function Identity({
  name,
  email,
  className,
  signOut = true,
}: {
  name: string | null;
  email: string;
  className?: string;
  /** Off where the page has its own Sign out row (the phone menu). */
  signOut?: boolean;
}) {
  return (
    <div className={cn("flex min-w-0 items-center gap-3", className)}>
      <span
        aria-hidden
        className="flex size-11 shrink-0 items-center justify-center rounded-pill text-body-sm font-semibold tracking-label shadow-[inset_0_0_0_1px_var(--line-strong)]"
      >
        {initialsOf(name, email)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-body font-medium">{name || email}</p>
        <p className="truncate text-body-sm text-muted-foreground">{email}</p>
      </div>
      {signOut && <SignOutIconButton />}
    </div>
  );
}

/**
 * "Sign-in": the login record only. The login name saves on Enter or blur (the save rule); the
 * password is a form in a dialog ("Password changed" toast). People's names are edited on their
 * own page in Accounts, never here.
 */
export function SignInBox({
  name,
  email,
  authLine,
  passwordAvailable,
}: {
  name: string | null;
  email: string;
  /** "Signed in with email and password · …". */
  authLine: string;
  passwordAvailable: boolean;
}) {
  const tp = useTranslations("SettingsPage");
  const t = useTranslations("Settings");
  const api = useApiClient();
  const router = useRouter();
  const toast = useSaveToast();
  const nameId = useId();
  const errorId = useId();
  const [passwordOpen, setPasswordOpen] = React.useState(false);
  const field = useAutoSaveField({
    value: name ?? "",
    save: (next) => api.updateMe({ name: next.trim() }),
    validate: (draft) => (draft.trim() === "" ? tp("loginNameRequired") : null),
    onSaved: () => router.refresh(),
  });

  return (
    <SideBox title={tp("signInTitle")} className="max-tab:bg-card">
      <Identity name={name} email={email} className="py-1" />
      <div className="grid divide-y divide-line">
        <SettingRow label={tp("loginName")} htmlFor={nameId}>
          <div className="grid justify-items-end gap-1">
            <input
              id={nameId}
              autoComplete="name"
              aria-describedby={field.error ? errorId : undefined}
              className="h-hit w-40 rounded-tile bg-muted px-3 text-body text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring tab:w-36 desk:w-40"
              {...field.inputProps}
            />
            {field.error && (
              <p id={errorId} className="text-body-sm text-muted-foreground">
                {field.error}
              </p>
            )}
          </div>
        </SettingRow>
        {passwordAvailable && (
          <SettingRow label={t("password")}>
            <Button type="button" variant="outline" size="sm" onClick={() => setPasswordOpen(true)}>
              {tp("changeAction")}
            </Button>
          </SettingRow>
        )}
      </div>
      <p className="text-body-sm text-muted-foreground">{authLine}</p>
      {passwordAvailable && (
        <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}>
          <DialogContent
            size="sm"
            mobileHeader={{ title: t("changePassword") }}
            aria-describedby={undefined}
          >
            <div className="grid gap-4 p-4 md:p-6">
              <DialogHeader className="max-md:sr-only">
                <DialogTitle className="pr-8 text-heading font-medium">
                  {t("changePassword")}
                </DialogTitle>
              </DialogHeader>
              <ChangePassword
                email={email}
                onCancel={() => setPasswordOpen(false)}
                onDone={() => {
                  setPasswordOpen(false);
                  toast.done(t("passwordChanged"));
                }}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </SideBox>
  );
}

/** The last data-check summary, shared by the side row and the phone tile. */
export function useDataCheckStatus() {
  const tp = useTranslations("SettingsPage");
  const locale = useLocale();
  const report = useIntegrityReport();
  const checkedDate = useCheckedDate(locale);
  if (!report) return { title: tp("checksNotRun"), detail: tp("checksNotRunHint"), alert: false };
  const failed = report.findings.length;
  // An abstention is not a pass: "all clear" only when nothing was skipped, the same rule as the
  // Maintenance panel's shield (an older API that reports no skips is "no mismatch found").
  const skipped = report.abstentions?.length;
  let title: string;
  if (failed > 0) title = tp("checksFailed", { count: failed });
  else if (skipped === 0) title = tp("checksClear");
  else if (skipped === undefined) title = tp("checksNoMismatch");
  else title = tp("checksSkipped", { count: skipped });
  return {
    title,
    detail: tp("checksCheckedAt", { when: checkedDate(report.checkedAt) }),
    alert: failed > 0,
  };
}

/** "Data checks: 2 failed · Checked …", one row linking to Maintenance. */
export function DataChecksRow() {
  const tp = useTranslations("SettingsPage");
  const status = useDataCheckStatus();
  return (
    <section aria-label={tp("checksRegion")}>
      <a
        href="#maintenance"
        className="flex min-h-hit items-center gap-3 rounded-box p-3.5 text-card-foreground shadow-[inset_0_0_0_1px_var(--line)] transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring tab:px-[1.125rem]"
      >
        <span className="min-w-0 flex-1">
          <StatusLine alert={status.alert} className="font-medium">
            {status.title}
          </StatusLine>
          <span className="block text-body-sm text-muted-foreground">{status.detail}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      </a>
    </section>
  );
}
