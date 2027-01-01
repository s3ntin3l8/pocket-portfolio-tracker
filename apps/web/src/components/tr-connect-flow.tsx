"use client";

import { TEXT_HIT_AREA } from "@/lib/a11y";
import { cn } from "@/lib/utils";
import { ErrorBanner } from "@/components/ui/error-banner";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { KeyRound, RefreshCw, Plug, Smartphone, Unplug } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "sonner";
import { apiErrorCode } from "@portfolio/api-client";
import type { ApiClient, TrConnection } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { Collapsible } from "@/components/ui/collapsible";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { ConnectedCompactRow } from "@/components/broker/connected-compact-row";
import { BrokerDisconnectDialog } from "@/components/broker/disconnect-dialog";
import { ReconcileSummary } from "@/components/broker/reconcile-summary";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useInterval } from "@/lib/use-interval";

/** The slice of the API client this flow needs (injectable for tests). */
export type TrConnectClient = Pick<
  ApiClient,
  | "connectTr"
  | "renewTr"
  | "cancelTrPairing"
  | "verifyTr"
  | "syncTr"
  | "disconnectTr"
  | "getTrConnection"
  | "reimportTr"
  | "reprocessTrDocuments"
>;

// How long the awaiting phase waits for the approval to resolve before giving up, and
// how often it re-checks the authoritative connection status. The window matches the
// runner's pairing timeout (pairingTimeoutMs, 210s) so the UI doesn't give up first.
const APPROVAL_WINDOW_MS = 210_000;
const STATUS_POLL_INTERVAL_MS = 2500;
const STATUS_POLL_INITIAL_DELAY_MS = 1500;

type Phase = "form" | "code" | "awaiting" | "connected";

// An authenticator-app account first asks for the code; a push account goes straight to
// waiting for the approval in the TR app.
function phaseFor(status: TrConnection["status"], method?: TrConnection["pairingMethod"]): Phase {
  if (status === "connected") return "connected";
  if (status === "awaiting_2fa") return method === "authenticator" ? "code" : "awaiting";
  return "form";
}

export function TrConnectFlow({
  client,
  portfolioId,
  cashCounted,
  initial,
  onChanged,
  compact = false,
  wide = false,
  connectionSettings,
}: {
  client: TrConnectClient;
  /**
   * The portfolio this connection binds to. TrConnectFlow is only ever launched from a
   * single portfolio's edit/create dialog, so the target is implicit — there's no picker.
   */
  portfolioId: string;
  /**
   * The linked portfolio's cash boundary. Drives what the sync imports (issue #326): a
   * cash-inside (savings) portfolio imports everything; a cash-outside (invest-only) one
   * excludes cash movements. This is derived, not chosen here — we only explain it.
   */
  cashCounted: boolean;
  initial: TrConnection;
  onChanged?: () => void;
  /** Collapse the connected state to a single row (last sync, Sync, ⋯ menu). Every other
   *  status keeps the full flow. */
  compact?: boolean;
  /** Use the whole width of a wide card at `desk` (the depot page): the renew explanation
   *  beside its action. Dialogs, panels and onboarding leave it off and stay narrow. */
  wide?: boolean;
  /** Connection settings rendered below the state (connected or expired without the credentials
   *  form open). The connection card passes the auto-book switch; other callers pass nothing. */
  connectionSettings?: React.ReactNode;
}) {
  const t = useTranslations("TradeRepublic");
  const [phase, setPhase] = useState<Phase>(phaseFor(initial.status, initial.pairingMethod));
  const [authenticator, setAuthenticator] = useState(initial.pairingMethod === "authenticator");
  const [code, setCode] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [wafToken, setWafToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingReimport, setConfirmingReimport] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  // True while the pairing in flight is a renew: backing out must keep the saved credentials.
  const [renewing, setRenewing] = useState(false);

  // A connection that stopped working keeps its stored credentials: offer the one-tap renew
  // alone, with the full form behind a disclosure.
  const renewable = initial.status === "expired" || initial.status === "error";
  const [otherCredentials, setOtherCredentials] = useState(false);
  const showForm = !renewable || otherCredentials;
  const formId = useId();
  const advancedId = useId();

  // Map the API's machine-readable error code (e.g. `pytr_not_available`) to a specific
  // translated message, falling back to the generic one for unknown / non-API errors.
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

  // Both a first pairing and a renew answer `{ method }`; this moves the UI into the matching
  // waiting phase and re-arms the awaiting effect so the fresh login fires its own verify.
  function enterPairing(method: "push" | "authenticator") {
    windowStartRef.current = Date.now();
    verifyFiredRef.current = false;
    if (method === "authenticator") {
      // The code has to be typed first; submitCode fires the verify with it.
      setAuthenticator(true);
      setCode("");
      setPhase("code");
    } else {
      setAuthenticator(false);
      setPhase("awaiting");
    }
  }

  const connect = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !phone || !pin || !portfolioId) return;
    void run(async () => {
      const res = await client.connectTr({
        phone,
        pin,
        portfolioId,
        ...(showAdvanced && wafToken ? { wafToken } : {}),
      });
      setPin("");
      setRenewing(false);
      enterPairing(res.method);
    });
  };

  // One tap: the server reuses the stored phone + PIN, so only the in-app approval is left.
  const renew = () => {
    if (busy) return;
    void run(async () => {
      let res: Awaited<ReturnType<typeof client.renewTr>>;
      try {
        res = await client.renewTr();
      } catch (err) {
        // The stored phone + PIN can't start a login on their own (an account that only gets
        // through with a pasted WAF token): retrying Renew never helps, so point at the form.
        if (apiErrorCode(err) === "tr_pairing_failed") {
          setOtherCredentials(true);
          setShowAdvanced(true);
          setError(t("renewNeedsWafToken"));
          return;
        }
        throw err;
      }
      setRenewing(true);
      enterPairing(res.method);
    });
  };

  // Backing out of the waiting phase. A first pairing is simply discarded; a renew only stops
  // the login, so the Renew button (and the stored phone + PIN behind it) is still there.
  const cancelPairing = () =>
    void run(async () => {
      if (renewing) {
        await client.cancelTrPairing();
        setRenewing(false);
        setPhase("form");
        onChanged?.();
      } else {
        await client.disconnectTr();
        setConfirmingDisconnect(false);
        setPhase("form");
        onChanged?.();
      }
    });

  // Authenticator-app pairing: send the code, then wait for the login to be confirmed in the
  // TR app. A refused code (code_invalid) brings the user back here to try again; any other
  // failure is left to the status poll, which owns the outcome.
  const submitCode = (e: React.FormEvent) => {
    e.preventDefault();
    // verifyFiredRef doubles as the single-flight guard: a second submit while a code is in
    // flight would write another code to the same login. It is cleared on a refused code.
    if (!/^\d{6}$/.test(code) || verifyFiredRef.current) return;
    setError(null);
    verifyFiredRef.current = true;
    setPhase("awaiting");
    void client.verifyTr({ code }).catch((err: unknown) => {
      const apiCode = apiErrorCode(err);
      if (apiCode === "code_invalid" || apiCode === "code_required") {
        verifyFiredRef.current = false;
        setError(messageForError(err));
        setCode("");
        setPhase("code");
      }
    });
  };

  // Drives the `awaiting` phase. verifyTr() is the request that completes the pairing
  // server-side (it runs awaitApproval and persists the session); we fire it exactly once
  // per pairing and do NOT trust its client-side promise. Under React StrictMode (dev
  // double-mount), an access-token rotation re-creating the client mid-flight, HMR, or a
  // transient network drop, the client request can fail even though Fastify finished the
  // pairing — so we treat GET /tr/connection as the source of truth and poll it until the
  // status leaves `awaiting_2fa`. This is robust to those hiccups and resumes correctly
  // after a page refresh mid-pairing (the fresh mount re-fires verify; the server resumes
  // via hasPendingPairing).
  const verifyFiredRef = useRef(false);
  const windowStartRef = useRef(0);
  useEffect(() => {
    if (phase !== "awaiting" && phase !== "code") return;
    // connect() starts the approval window; a pairing resumed on mount starts it here.
    if (!windowStartRef.current) windowStartRef.current = Date.now();
    // Authenticator pairings fire their verify from submitCode, with the code.
    if (phase !== "awaiting" || verifyFiredRef.current || authenticator) return;
    verifyFiredRef.current = true;
    // Fire-and-forget: this kicks off server-side completion; the poll observes it.
    void client.verifyTr().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // The status poll runs only while `awaiting` and the tab is visible (`useInterval`
  // pauses on `document.hidden`); the approval window is wall-clock, so a long
  // backgrounding correctly times the pairing out when the tab returns — on the first
  // tick after the tab is shown again (up to STATUS_POLL_INTERVAL_MS later, by design).
  useInterval(
    async ({ isCancelled }) => {
      try {
        const conn = await client.getTrConnection();
        if (isCancelled()) return;
        if (conn.status === "connected") {
          setError(null);
          setPhase("connected");
          onChanged?.();
          return;
        }
        if (
          conn.status !== "awaiting_2fa" ||
          // The server forgot the pairing (restart / timeout) while we still wait for a code.
          (phase === "code" && conn.pairingMethod === null)
        ) {
          // error / expired / disconnected — the pairing did not complete.
          setError(t("approvalError"));
          setPhase("form");
          return;
        }
      } catch {
        // Transient status read (e.g. token mid-rotation) — keep waiting.
      }
      if (isCancelled()) return;
      if (Date.now() - windowStartRef.current > APPROVAL_WINDOW_MS) {
        setError(t("approvalError"));
        setPhase("form");
      }
    },
    phase === "awaiting" || phase === "code" ? STATUS_POLL_INTERVAL_MS : null,
    { initialDelayMs: STATUS_POLL_INITIAL_DELAY_MS },
  );

  const doSync = () => {
    void client
      .syncTr()
      .then(() => {
        toast.success(t("syncQueued"));
        onChanged?.();
      })
      .catch((err: unknown) => {
        toast.error(messageForError(err));
      });
  };

  const disconnect = () =>
    void run(async () => {
      await client.disconnectTr();
      setConfirmingDisconnect(false);
      setPhase("form");
      onChanged?.();
    });

  const reimport = () =>
    void run(async () => {
      await client.reimportTr();
      setConfirmingReimport(false);
      onChanged?.();
    });

  const [reprocessDone, setReprocessDone] = useState(false);
  const reprocess = () =>
    void run(async () => {
      await client.reprocessTrDocuments();
      setReprocessDone(true);
    });

  const textButton = cn(
    TEXT_HIT_AREA,
    "text-body-sm text-muted-foreground underline pointer-coarse:inline-flex pointer-coarse:min-h-hit pointer-coarse:items-center",
  );
  // The pairing phases are a short exchange and stay a narrow column everywhere.
  const fullWidth = wide && (phase === "form" || phase === "connected");

  return (
    <div className={cn("max-w-md space-y-4", fullWidth && "desk:max-w-none")}>
      {error && <ErrorBanner>{error}</ErrorBanner>}

      {phase === "form" && (
        <div
          className={cn(
            "space-y-4",
            wide && renewable && "desk:grid desk:grid-cols-2 desk:gap-6 desk:space-y-0",
          )}
        >
          {renewable && (
            <div className="space-y-2">
              {initial.status === "error" && initial.lastError && (
                <p className="text-body-sm text-muted-foreground">{initial.lastError}</p>
              )}
              <p className="text-body-sm text-muted-foreground">{t("renewHint")}</p>
            </div>
          )}
          <div className={cn(wide && renewable && "desk:max-w-md")}>
            {renewable && (
              <div className="flex flex-col items-start gap-3">
                <Button type="button" onClick={renew} disabled={busy}>
                  {busy ? <Spinner size="sm" /> : <RefreshCw className="size-4" />}
                  {t("renew")}
                </Button>
                <button
                  type="button"
                  className={textButton}
                  aria-expanded={otherCredentials}
                  aria-controls={formId}
                  onClick={() => setOtherCredentials((v) => !v)}
                >
                  {t("useOtherCredentials")}
                </button>
              </div>
            )}
            <Collapsible open={showForm} id={formId}>
              <div className={cn(renewable && "pt-4")}>
                <form
                  onSubmit={connect}
                  className={cn("space-y-4", wide && !renewable && "desk:max-w-2xl")}
                >
                  <div
                    className={cn(
                      "space-y-4",
                      wide && !renewable && "desk:grid desk:grid-cols-2 desk:gap-4 desk:space-y-0",
                    )}
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor="tr-phone">{t("phone")}</Label>
                      <Input
                        id="tr-phone"
                        type="tel"
                        placeholder="+49…"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="tr-pin">{t("pin")}</Label>
                      <Input
                        id="tr-pin"
                        type="password"
                        inputMode="numeric"
                        value={pin}
                        onChange={(e) => setPin(e.target.value)}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    className={textButton}
                    aria-expanded={showAdvanced}
                    aria-controls={advancedId}
                    onClick={() => setShowAdvanced((v) => !v)}
                  >
                    {t("advanced")}
                  </button>
                  <Collapsible open={showAdvanced} id={advancedId}>
                    <div className="space-y-1.5">
                      <Label htmlFor="tr-waf">{t("wafToken")}</Label>
                      <Input
                        id="tr-waf"
                        value={wafToken}
                        onChange={(e) => setWafToken(e.target.value)}
                      />
                      <p className="text-body-sm text-muted-foreground">{t("wafTokenHint")}</p>
                    </div>
                  </Collapsible>

                  <div className="flex justify-end">
                    <Button type="submit" disabled={busy || !phone || !pin || !portfolioId}>
                      {busy ? <Spinner size="sm" /> : <Plug className="size-4" />}
                      {t("connect")}
                    </Button>
                  </div>
                </form>
              </div>
            </Collapsible>
          </div>
        </div>
      )}

      {phase === "code" && (
        <form onSubmit={submitCode} className="space-y-4">
          <div className="flex items-start gap-3 rounded-tile bg-muted px-3 py-3">
            <KeyRound className="size-5 shrink-0 text-muted-foreground" />
            <div className="space-y-1">
              <p className="text-body-sm font-medium">{t("codeTitle")}</p>
              <p className="text-body-sm text-muted-foreground">{t("codeHint")}</p>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tr-code">{t("codeLabel")}</Label>
            <Input
              id="tr-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={cancelPairing} disabled={busy}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={code.length !== 6}>
              {t("submitCode")}
            </Button>
          </div>
        </form>
      )}

      {phase === "awaiting" && (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-tile bg-muted px-3 py-3">
            <Smartphone className="size-5 shrink-0 text-muted-foreground" />
            <div className="space-y-1">
              <p className="text-body-sm font-medium">{t("approveTitle")}</p>
              <p className="text-body-sm text-muted-foreground">{t("approveHint")}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-body-sm text-muted-foreground">
            <Spinner size="sm" />
            {t("approveWaiting")}
          </div>
          <div className="flex justify-end">
            <Button variant="outline" onClick={cancelPairing} disabled={busy}>
              {t("cancel")}
            </Button>
          </div>
        </div>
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
                key: "reprocess",
                label: reprocessDone ? t("reprocess.done") : t("reprocess.action"),
                onSelect: reprocess,
              },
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
                <p className="text-body-sm text-muted-foreground">{t("connectedHint")}</p>
                <ReconcileSummary recon={initial.lastReconciliation} namespace="TradeRepublic" />
                <div className="space-y-1 rounded-tile px-3 py-3 shadow-[inset_0_0_0_1px_var(--line-strong)]">
                  <p className="text-body-sm font-medium">{t("scope.title")}</p>
                  <p className="text-body-sm text-muted-foreground">
                    {cashCounted ? t("scope.cashInside") : t("scope.cashOutside")}
                  </p>
                </div>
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
          broker="Trade Republic"
          confirmLabel={t("disconnect")}
          open={confirmingDisconnect}
          onOpenChange={setConfirmingDisconnect}
          busy={busy}
          onConfirm={disconnect}
        />
      )}

      {phase === "connected" && !(compact && initial.status === "connected") && (
        // Right after a renew on a wide card: the prose and its buttons keep a readable width.
        <div className={cn("space-y-4", wide && "desk:max-w-2xl")}>
          <p className="text-body-sm text-muted-foreground">{t("connectedHint")}</p>

          <ReconcileSummary recon={initial.lastReconciliation} namespace="TradeRepublic" />

          <div className="space-y-1 rounded-tile px-3 py-3 shadow-[inset_0_0_0_1px_var(--line-strong)]">
            <p className="text-body-sm font-medium">{t("scope.title")}</p>
            <p className="text-body-sm text-muted-foreground">
              {cashCounted ? t("scope.cashInside") : t("scope.cashOutside")}
            </p>
          </div>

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

          {/* Re-process retained settlement PDFs: enriches tax/fee/price on confirmed
              transactions from stored PDFs without wiping any data. */}
          <div className="border-t pt-3">
            {reprocessDone ? (
              <p className="text-body-sm text-muted-foreground">{t("reprocess.done")}</p>
            ) : (
              <button
                type="button"
                className={cn(TEXT_HIT_AREA, "text-body-sm text-muted-foreground underline")}
                onClick={reprocess}
                disabled={busy}
              >
                {t("reprocess.action")}
              </button>
            )}
          </div>

          {/* Re-import: clears the resolved-events ledger + pytr transactions and re-stages
              the whole timeline fresh. Destructive, so it asks for confirmation. */}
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

      {/* Settings belong on a working or expired connection, not on a fresh pairing or
          credentials entry: while the alternate credentials form is open the expired state
          stays a setup. */}
      {phase === "connected" && connectionSettings}
      {phase === "form" && initial.status === "expired" && !showForm && connectionSettings}
    </div>
  );
}
