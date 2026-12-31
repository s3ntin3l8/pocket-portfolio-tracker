"use client";

import { TEXT_HIT_AREA } from "@/lib/a11y";
import { cn } from "@/lib/utils";
import { ErrorBanner } from "@/components/ui/error-banner";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw, Plug, Unplug } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "sonner";
import { apiErrorCode } from "@portfolio/api-client";
import type { ApiClient, IbkrConnection } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { ConnectedCompactRow } from "@/components/broker/connected-compact-row";
import { BrokerDisconnectDialog } from "@/components/broker/disconnect-dialog";
import { LocalDateTime } from "@/components/broker/local-date-time";
import { ReconcileSummary } from "@/components/broker/reconcile-summary";

export type IbkrConnectClient = Pick<
  ApiClient,
  "connectIbkr" | "syncIbkr" | "disconnectIbkr" | "getIbkrConnection" | "reimportIbkr"
>;

type Phase = "form" | "connected";

function phaseFor(status: IbkrConnection["status"]): Phase {
  return status === "connected" ? "connected" : "form";
}

export function IbkrConnectFlow({
  client,
  portfolioId,
  initial,
  onChanged,
  compact = false,
  boundElsewhere = false,
  connectionSettings,
}: {
  client: IbkrConnectClient;
  portfolioId: string;
  initial: IbkrConnection;
  onChanged?: () => void;
  /** Collapse the connected state to a single row (last sync, Sync, ⋯ menu). Every other
   *  status keeps the full flow. */
  compact?: boolean;
  boundElsewhere?: boolean;
  /** Connection settings rendered below the state while the connection is connected or expired. */
  connectionSettings?: React.ReactNode;
}) {
  const t = useTranslations("InteractiveBrokers");
  const [phase, setPhase] = useState<Phase>(phaseFor(initial.status));
  const [token, setToken] = useState("");
  const [queryId, setQueryId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingReimport, setConfirmingReimport] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);

  const expired = initial.status === "expired";

  function messageForError(err: unknown): string {
    const code = apiErrorCode(err);
    if (code && t.has(`errors.${code}`)) return t(`errors.${code}`);
    return t("error");
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(messageForError(err));
    } finally {
      setBusy(false);
    }
  }

  const connect = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !token || !queryId || !portfolioId) return;
    void run(async () => {
      await client.connectIbkr({ token, queryId, portfolioId });
      setToken("");
      // Wait for the refreshed connection to confirm the new depot binding.
      if (!boundElsewhere) setPhase("connected");
      onChanged?.();
    });
  };

  const sync = async () => {
    await client.syncIbkr();
    toast.success(t("syncQueued"));
    onChanged?.();
  };

  const doSync = () => {
    void sync().catch((err: unknown) => {
      toast.error(messageForError(err));
    });
  };

  const disconnect = () =>
    void run(async () => {
      await client.disconnectIbkr();
      setConfirmingDisconnect(false);
      setPhase("form");
      onChanged?.();
    });

  const reimport = () =>
    void run(async () => {
      await client.reimportIbkr();
      setConfirmingReimport(false);
      onChanged?.();
    });

  return (
    <div className="max-w-md space-y-4">
      {error && <ErrorBanner>{error}</ErrorBanner>}

      {phase === "form" && initial.status === "error" && (
        <div className="space-y-2">
          <p className="text-body-sm text-muted-foreground">{t("errorHint")}</p>
          {initial.lastError && (
            <p className="text-body-sm text-muted-foreground">{initial.lastError}</p>
          )}
          <Button type="button" variant="outline" onClick={() => void run(sync)} disabled={busy}>
            {busy ? <Spinner size="sm" /> : <RefreshCw className="size-4" />}
            {t("retry")}
          </Button>
        </div>
      )}

      {phase === "form" && (
        <form onSubmit={connect} className="space-y-4">
          {expired && <p className="text-body-sm text-muted-foreground">{t("expiredHint")}</p>}
          <p className="text-body-sm text-muted-foreground">{t("setupHint")}</p>
          <div className="space-y-1.5">
            <Label htmlFor="ibkr-token">{t("flexToken")}</Label>
            <Input
              id="ibkr-token"
              type="password"
              placeholder={t("flexTokenPlaceholder")}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              autoComplete="off"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ibkr-query-id">{t("queryId")}</Label>
            <Input
              id="ibkr-query-id"
              type="text"
              inputMode="numeric"
              placeholder={t("queryIdPlaceholder")}
              value={queryId}
              onChange={(e) => setQueryId(e.target.value)}
            />
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={busy || !token || !queryId || !portfolioId}>
              {busy ? <Spinner size="sm" /> : <Plug className="size-4" />}
              {t("connect")}
            </Button>
          </div>
        </form>
      )}

      {phase === "connected" && compact && initial.status === "connected" && (
        <>
          <ConnectedCompactRow
            lastSyncAt={initial.lastSyncAt}
            syncLabel={t("syncNow")}
            onSync={doSync}
            busy={busy}
            menuItems={[
              {
                key: "reimport",
                label: t("reimport.action"),
                onSelect: () => setConfirmingReimport(true),
              },
              {
                key: "disconnect",
                label: t("disconnect"),
                icon: Unplug,
                separated: true,
                onSelect: () => setConfirmingDisconnect(true),
              },
            ]}
            details={
              <>
                {initial.flexAccountId && (
                  <p className="text-body-sm text-muted-foreground">
                    {t("accountId")}: <span className="font-mono">{initial.flexAccountId}</span>
                  </p>
                )}
                <ReconcileSummary
                  recon={initial.lastReconciliation}
                  namespace="InteractiveBrokers"
                />
              </>
            }
          />
          <ConfirmActionDialog
            open={confirmingReimport}
            onOpenChange={setConfirmingReimport}
            title={t("reimport.action")}
            description={t("reimport.warning")}
            confirmLabel={t("reimport.confirm")}
            busy={busy}
            onConfirm={reimport}
          />
        </>
      )}

      {/* One confirm for both connected layouts: the ⋯ menu row and the full body's button. */}
      {phase === "connected" && (
        <BrokerDisconnectDialog
          broker="Interactive Brokers"
          confirmLabel={t("disconnect")}
          open={confirmingDisconnect}
          onOpenChange={setConfirmingDisconnect}
          busy={busy}
          onConfirm={disconnect}
        />
      )}

      {phase === "connected" && !(compact && initial.status === "connected") && (
        <div className="space-y-4">
          <p className="text-body-sm text-muted-foreground">{t("connectedHint")}</p>

          {initial.flexAccountId && (
            <p className="text-body-sm text-muted-foreground">
              {t("accountId")}: <span className="font-mono">{initial.flexAccountId}</span>
            </p>
          )}

          {initial.lastSyncAt && (
            <p className="text-body-sm text-muted-foreground">
              {t("lastSync")}: <LocalDateTime iso={initial.lastSyncAt} />
            </p>
          )}

          <ReconcileSummary recon={initial.lastReconciliation} namespace="InteractiveBrokers" />

          <div className="flex items-center justify-end gap-3">
            <Button onClick={doSync} disabled={busy}>
              {busy ? <Spinner size="sm" /> : <RefreshCw className="size-4" />}
              {t("syncNow")}
            </Button>
            <Button variant="outline" onClick={() => setConfirmingDisconnect(true)} disabled={busy}>
              <Unplug className="size-4" />
              {t("disconnect")}
            </Button>
          </div>

          <div className="border-t pt-3">
            {confirmingReimport ? (
              <div className="flex flex-wrap items-center gap-2 text-body-sm">
                <span className="text-muted-foreground">{t("reimport.warning")}</span>
                <Button variant="destructive" size="sm" onClick={reimport} disabled={busy}>
                  {busy && <Spinner size="xs" />}
                  {t("reimport.confirm")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmingReimport(false)}
                  disabled={busy}
                >
                  {t("cancel")}
                </Button>
              </div>
            ) : (
              <button
                type="button"
                className={cn(TEXT_HIT_AREA, "text-body-sm text-muted-foreground underline")}
                onClick={() => setConfirmingReimport(true)}
              >
                {t("reimport.action")}
              </button>
            )}
          </div>
        </div>
      )}

      {phase === "connected" && connectionSettings}
      {phase === "form" && initial.status === "expired" && connectionSettings}
    </div>
  );
}
