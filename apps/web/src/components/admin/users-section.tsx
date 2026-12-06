"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import {
  Check,
  Copy,
  History,
  KeyRound,
  MoreHorizontal,
  RotateCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserPlus,
} from "lucide-react";
import type { AdminUser, ApiClient } from "@portfolio/api-client";
import { apiErrorCode } from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { CreateDialog } from "@/components/ui/create-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useSaveToast } from "@/components/ui/save-toast";
import { cn } from "@/lib/utils";
import type { AdminFormat } from "./format";
import { StatusChip } from "./bits";

/** The slice of the API client this section needs (injectable for tests). */
export type AdminUsersClient = Pick<
  ApiClient,
  | "getAdminUsers"
  | "adminRevokeUserTokens"
  | "adminResetUserOnboarding"
  | "adminDeleteUser"
  | "adminCreateUser"
  | "adminSetUserPassword"
  | "adminSetUserAdmin"
>;

type Action = "revoke" | "reset" | "delete" | "password" | "admin";

export function usersSummary(users: AdminUser[]) {
  const stored = users.reduce((n, u) => n + u.storageBytes, 0);
  const newest = users.reduce<AdminUser | null>(
    (a, u) => (!a || u.createdAt > a.createdAt ? u : a),
    null,
  );
  return { count: users.length, stored, newest };
}

function RowMenu({
  user,
  you,
  onAction,
}: {
  user: AdminUser;
  you: boolean;
  onAction: (action: Action, user: AdminUser) => void;
}) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  const item = "min-h-hit gap-2.5 rounded-none px-3.5 py-2 text-body [&_svg]:size-4";
  // A picked action opens a dialog that owns focus next, so the menu does not hand focus back
  // to its trigger then; closing it any other way (Escape, outside click) still does.
  const picked = React.useRef(false);
  const pick = (action: Action) => () => {
    picked.current = true;
    onAction(action, user);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("usersActionsFor", { email: user.email })}
        >
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-[13rem] p-0"
        onCloseAutoFocus={(e) => {
          if (picked.current) e.preventDefault();
          picked.current = false;
        }}
      >
        <DropdownMenuItem onSelect={pick("revoke")} className={item}>
          <History aria-hidden />
          {ta("revokeTokens")}
        </DropdownMenuItem>
        {user.onboardingCompletedAt !== null && (
          <DropdownMenuItem onSelect={pick("reset")} className={cn(item, "border-t border-line")}>
            <RotateCw aria-hidden />
            {ta("resetOnboarding")}
          </DropdownMenuItem>
        )}
        {user.localLogin && (
          <DropdownMenuItem
            onSelect={pick("password")}
            className={cn(item, "border-t border-line")}
          >
            <KeyRound aria-hidden />
            {t("setPassword")}
          </DropdownMenuItem>
        )}
        {user.localLogin && (
          <DropdownMenuItem onSelect={pick("admin")} className={cn(item, "border-t border-line")}>
            {user.isAdmin ? <ShieldOff aria-hidden /> : <ShieldCheck aria-hidden />}
            {user.isAdmin ? t("removeAdmin") : t("makeAdmin")}
          </DropdownMenuItem>
        )}
        {!you && (
          <DropdownMenuItem
            onSelect={pick("delete")}
            className={cn(item, "border-t border-line text-destructive focus:text-destructive")}
          >
            <Trash2 aria-hidden />
            {ta("deleteUser")}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Shown once after Add user or Set password: the temporary password, with Copy. */
function TempPasswordDialog({
  shown,
  onClose,
}: {
  shown: { email: string; password: string } | null;
  onClose: () => void;
}) {
  const t = useTranslations("AdminView");
  const [copied, setCopied] = React.useState(false);
  const inputId = React.useId();
  return (
    <Dialog
      open={shown !== null}
      onOpenChange={(open) => {
        if (!open) {
          setCopied(false);
          onClose();
        }
      }}
    >
      <DialogContent size="sm">
        <div className="grid gap-4 p-4 md:p-6">
          <DialogHeader>
            <DialogTitle className="text-heading font-medium">{t("tempPasswordTitle")}</DialogTitle>
            <DialogDescription>
              {shown && t("tempPasswordBody", { email: shown.email })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <label htmlFor={inputId} className="sr-only">
              {t("tempPasswordTitle")}
            </label>
            <Input
              id={inputId}
              readOnly
              value={shown?.password ?? ""}
              className="tabular"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (!shown) return;
                if (navigator.clipboard) {
                  void navigator.clipboard.writeText(shown.password).then(() => setCopied(true));
                } else {
                  // Plain-HTTP self-hosting has no Clipboard API: copy the selected field instead.
                  const input = document.getElementById(inputId) as HTMLInputElement | null;
                  input?.select();
                  if (document.execCommand?.("copy")) setCopied(true);
                }
              }}
            >
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              {copied ? t("tempPasswordCopied") : t("tempPasswordCopy")}
            </Button>
          </div>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                setCopied(false);
                onClose();
              }}
            >
              {t("tempPasswordDone")}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AddUserDialog({
  open,
  onOpenChange,
  client,
  localAuth,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: AdminUsersClient;
  localAuth: boolean;
  onCreated: (email: string, password: string) => void;
}) {
  const t = useTranslations("AdminView");
  const [email, setEmail] = React.useState("");
  const [name, setName] = React.useState("");
  const [admin, setAdmin] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const emailId = React.useId();
  const nameId = React.useId();
  const adminId = React.useId();

  const close = (next: boolean) => {
    if (!next) {
      setEmail("");
      setName("");
      setAdmin(false);
      setError(null);
    }
    onOpenChange(next);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await client.adminCreateUser({
        email: email.trim(),
        ...(name.trim() ? { name: name.trim() } : {}),
        isAdmin: admin,
      });
      close(false);
      onCreated(res.email, res.tempPassword);
    } catch (err) {
      setError(
        apiErrorCode(err) === "email_already_exists" ? t("addUserEmailExists") : t("addUserFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <CreateDialog
      open={open}
      onOpenChange={close}
      title={t("addUserTitle")}
      submitLabel={t("addUserCreate")}
      busy={busy}
      submitDisabled={!/^\S+@\S+\.\S+$/.test(email.trim())}
      onSubmit={() => void submit()}
    >
      <p className="text-body-sm text-muted-foreground">{t("addUserHint")}</p>
      {!localAuth && (
        <p role="note" className="rounded-tile bg-muted px-3 py-2 text-body-sm">
          {t("addUserLocalOff")}
        </p>
      )}
      <div className="grid gap-1.5">
        <label htmlFor={emailId} className="text-body-sm text-muted-foreground">
          {t("addUserEmail")}
        </label>
        <Input
          id={emailId}
          type="email"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={error === t("addUserEmailExists") || undefined}
        />
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={nameId} className="text-body-sm text-muted-foreground">
          {t("addUserName")}
        </label>
        <Input
          id={nameId}
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <label htmlFor={adminId} className="flex min-h-hit items-center gap-3 text-body">
        <Checkbox
          id={adminId}
          aria-labelledby={`${adminId}-label`}
          checked={admin}
          onCheckedChange={(v) => setAdmin(v === true)}
        />
        <span id={`${adminId}-label`}>{t("addUserAdmin")}</span>
      </label>
      {error && (
        <p role="alert" className="text-body-sm text-destructive">
          {error}
        </p>
      )}
    </CreateDialog>
  );
}

/**
 * Users: a table from 760px, one card per user on phones. Row actions sit in a menu: Revoke
 * tokens, Reset onboarding, Set password and Make / Remove admin (local-login users only: an OIDC
 * user's password and admin group live in the IdP) and Delete user (type to confirm; never your
 * own account). Every action confirms first, then shows the save toast; Add user and Set password
 * show the temporary password once.
 */
export function UsersSection({
  client,
  initial,
  meId,
  meIsAdmin,
  localAuth,
  fmt,
}: {
  client: AdminUsersClient;
  initial: AdminUser[];
  meId: string;
  meIsAdmin: boolean;
  /** AUTH_LOCAL_SECRET is set on this deployment: local passwords can sign in. */
  localAuth: boolean;
  fmt: AdminFormat;
}) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  const toast = useSaveToast();
  const [users, setUsers] = React.useState(initial);
  const [pending, setPending] = React.useState<{ action: Action; user: AdminUser } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [typed, setTyped] = React.useState("");
  const [adding, setAdding] = React.useState(false);
  const [password, setPassword] = React.useState<{ email: string; password: string } | null>(null);
  const typeId = React.useId();
  const confirmWord = ta("confirmActionInputPlaceholder");

  const summary = usersSummary(users);
  const largest = users.reduce((n, u) => Math.max(n, u.storageBytes), 0);
  const isAdmin = (u: AdminUser) => u.isAdmin || (u.id === meId && meIsAdmin);

  const refresh = async () => {
    try {
      setUsers(await client.getAdminUsers());
    } catch {
      // The action itself succeeded; the list catches up on the next load.
    }
  };

  const closeConfirm = (open: boolean) => {
    if (open || busy) return;
    setPending(null);
    setError(null);
    setTyped("");
  };

  const confirm = async () => {
    if (!pending) return;
    const { action, user } = pending;
    setBusy(true);
    setError(null);
    try {
      if (action === "revoke") {
        const { revoked } = await client.adminRevokeUserTokens(user.id);
        toast.done(t("revokeTokensDone", { count: revoked, email: user.email }));
      } else if (action === "reset") {
        await client.adminResetUserOnboarding(user.id);
        toast.done(t("resetOnboardingDone", { email: user.email }));
      } else if (action === "delete") {
        await client.adminDeleteUser(user.id);
        toast.done(t("deleteUserDone", { email: user.email }));
      } else if (action === "password") {
        const res = await client.adminSetUserPassword(user.id);
        toast.done(t("passwordSet", { email: user.email }));
        setPassword({ email: user.email, password: res.tempPassword });
      } else {
        const next = !user.isAdmin;
        await client.adminSetUserAdmin(user.id, next);
        toast.done(
          next
            ? t("adminGranted", { email: user.email })
            : t("adminRemoved", { email: user.email }),
        );
      }
      setBusy(false);
      closeConfirm(false);
      setPending(null);
      setTyped("");
      void refresh();
    } catch (err) {
      setBusy(false);
      setError(
        apiErrorCode(err) === "cannot_demote_last_admin" ? t("lastAdmin") : ta("updateError"),
      );
    }
  };

  const dialog =
    pending &&
    {
      revoke: {
        title: ta("revokeTokens"),
        body: ta("revokeTokensConfirm", { email: pending.user.email }),
        label: ta("revokeTokens"),
        variant: "default" as const,
      },
      reset: {
        title: ta("resetOnboarding"),
        body: ta("resetOnboardingConfirm", { email: pending.user.email }),
        label: ta("resetOnboarding"),
        variant: "default" as const,
      },
      delete: {
        title: ta("deleteUser"),
        body: ta("deleteUserConfirm", { email: pending.user.email }),
        label: ta("deleteUser"),
        variant: "destructive" as const,
      },
      password: {
        title: t("setPassword"),
        body: t("setPasswordBody", { email: pending.user.email }),
        label: t("setPassword"),
        variant: "default" as const,
      },
      admin: {
        title: pending.user.isAdmin ? t("removeAdmin") : t("makeAdmin"),
        body: pending.user.isAdmin
          ? t("removeAdminBody", { email: pending.user.email })
          : t("makeAdminBody", { email: pending.user.email }),
        label: pending.user.isAdmin ? t("removeAdmin") : t("makeAdmin"),
        variant: "default" as const,
      },
    }[pending.action];

  const onAction = (action: Action, user: AdminUser) => setPending({ action, user });
  const chips = (u: AdminUser) => (
    <>
      {u.id === meId && <StatusChip>{t("usersYou")}</StatusChip>}
      {isAdmin(u) && <StatusChip>{t("usersAdmin")}</StatusChip>}
    </>
  );

  return (
    <BentoBox
      title={t("usersTitle")}
      wrapTitle
      aside={
        <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>
          <UserPlus aria-hidden />
          {t("addUser")}
        </Button>
      }
    >
      <p className="-mt-2 text-body text-muted-foreground">
        {t("usersSummary", {
          count: summary.count,
          stored: fmt.bytes(summary.stored),
          newest: summary.newest ? fmt.date(new Date(summary.newest.createdAt)) : "none",
        })}
      </p>

      {users.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">{ta("usersNoUsers")}</p>
      ) : (
        <>
          {/* From 760px: a table. */}
          <div className="hidden overflow-x-auto tab:block">
            <table className="w-full text-body-sm">
              <thead>
                <tr className="text-left text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    {t("usersEmail")}
                  </th>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    {ta("usersName")}
                  </th>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    {ta("usersSignupDate")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-semibold">
                    {ta("usersPortfolios")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-semibold">
                    {ta("usersTransactions")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-semibold">
                    {ta("usersDocuments")}
                  </th>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    {ta("usersStorage")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-semibold">
                    {ta("usersTokens")}
                  </th>
                  <th scope="col" className="w-12 py-2">
                    <span className="sr-only">{ta("usersActions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-t border-line">
                    <th scope="row" className="py-2 pr-3 text-left font-normal">
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <span className="text-body font-semibold">{u.email}</span>
                        {chips(u)}
                      </span>
                    </th>
                    <td className="py-2 pr-3">{u.name ?? "—"}</td>
                    <td className="tabular py-2 pr-3">{fmt.date(new Date(u.createdAt))}</td>
                    <td className="tabular py-2 pr-3 text-right">{fmt.count(u.portfolioCount)}</td>
                    <td className="tabular py-2 pr-3 text-right">
                      {fmt.count(u.transactionCount)}
                    </td>
                    <td className="tabular py-2 pr-3 text-right">{fmt.count(u.documentCount)}</td>
                    <td className="py-2 pr-3">
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className="block h-1 w-28 shrink-0 overflow-hidden rounded-pill bg-muted"
                        >
                          <span
                            className="block h-full rounded-pill bg-foreground/70"
                            style={{ width: largest ? `${(u.storageBytes / largest) * 100}%` : 0 }}
                          />
                        </span>
                        <span className="tabular whitespace-nowrap">
                          {fmt.bytes(u.storageBytes)}
                        </span>
                      </span>
                    </td>
                    <td className="tabular py-2 pr-3 text-right">{fmt.count(u.tokenCount)}</td>
                    <td className="py-2 text-right">
                      <RowMenu user={u} you={u.id === meId} onAction={onAction} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Phones: one card per user. */}
          <ul className="grid tab:hidden">
            {users.map((u) => (
              <li key={u.id} className="grid gap-2 border-t border-line py-3">
                <div className="flex items-start gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    <span className="truncate text-body font-semibold">{u.email}</span>
                    {chips(u)}
                  </div>
                  <RowMenu user={u} you={u.id === meId} onAction={onAction} />
                </div>
                <p className="text-body-sm text-muted-foreground">
                  {u.name ?? "—"} · {t("usersJoined", { date: fmt.date(new Date(u.createdAt)) })} ·{" "}
                  {t("usersTokenCount", { count: u.tokenCount })}
                </p>
                <dl className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      [fmt.count(u.portfolioCount), t("usersCellPortfolios")],
                      [fmt.count(u.transactionCount), t("usersCellTransactions")],
                      [fmt.count(u.documentCount), t("usersCellDocuments")],
                      [fmt.bytes(u.storageBytes), t("usersCellStored")],
                    ] as const
                  ).map(([value, label]) => (
                    <div
                      key={label}
                      className="flex min-w-0 flex-col-reverse rounded-tile bg-muted px-2 py-1.5"
                    >
                      <dt className="truncate text-micro text-muted-foreground">{label}</dt>
                      <dd className="tabular truncate text-body font-semibold">{value}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="flex flex-wrap gap-x-6 gap-y-1 border-t border-line pt-3 text-body-sm text-muted-foreground">
        <span>{t("usersFootRevoke")}</span>
        <span>{t("usersFootSelf")}</span>
      </p>

      <ConfirmActionDialog
        open={pending !== null}
        onOpenChange={closeConfirm}
        sheetOnMobile
        title={dialog?.title ?? ""}
        subject={pending?.user.email}
        description={dialog?.body ?? ""}
        confirmLabel={dialog?.label}
        variant={dialog?.variant}
        busy={busy}
        confirmDisabled={pending?.action === "delete" && typed.trim() !== confirmWord}
        onConfirm={() => void confirm()}
      >
        {pending?.action === "delete" && (
          <div className="grid gap-1.5">
            <label className="text-body-sm text-muted-foreground" htmlFor={typeId}>
              {ta("confirmActionTypeToConfirm", { word: confirmWord })}
            </label>
            <Input
              id={typeId}
              placeholder={confirmWord}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
            />
          </div>
        )}
        {error && (
          <p role="alert" className="text-body-sm text-destructive">
            {error}
          </p>
        )}
      </ConfirmActionDialog>
      <AddUserDialog
        open={adding}
        onOpenChange={setAdding}
        client={client}
        localAuth={localAuth}
        onCreated={(email, pw) => {
          toast.done(t("userCreated", { email }));
          setPassword({ email, password: pw });
          void refresh();
        }}
      />
      <TempPasswordDialog shown={password} onClose={() => setPassword(null)} />
    </BentoBox>
  );
}
