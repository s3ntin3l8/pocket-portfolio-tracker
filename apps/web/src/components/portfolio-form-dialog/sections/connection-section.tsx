"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Spinner } from "@/components/ui/spinner";
import { BentoBox } from "@/components/holdings/bento-box";
import { SettingRow } from "@/components/settings-page/parts";
import { Switch } from "@/components/ui/switch";
import { TrConnectFlow, type TrConnectClient } from "@/components/tr-connect-flow";
import { IbkrConnectFlow, type IbkrConnectClient } from "@/components/ibkr-connect-flow";
import { useAutoSave } from "@/lib/use-auto-save";
import type { ApiClient, Portfolio, TrConnection, IbkrConnection } from "@portfolio/api-client";

type ConnectionStatus = "connected" | "awaiting_2fa" | "expired" | "error" | "disconnected";

type TrSectionClient = TrConnectClient & Pick<ApiClient, "updateTrConnection">;
type IbkrSectionClient = IbkrConnectClient & Pick<ApiClient, "updateIbkrConnection">;

/**
 * The per-connection "Book synced transactions automatically" switch. Off unless the connection
 * says otherwise; flipping it saves at once through the save rule (toast with Undo, failure rolls
 * back, a read-only token's 403 is the ordinary failure path).
 */
function AutoBookSyncedSetting({
  value,
  save,
  onSaved,
}: {
  value: boolean;
  save: (next: boolean) => Promise<unknown>;
  onSaved: () => void;
}) {
  const t = useTranslations("BrokerConnection");
  const labelId = useId();
  const auto = useAutoSave({ value, save, onSaved });
  return (
    <SettingRow
      label={t("autoBookSynced")}
      labelId={labelId}
      hint={t("autoBookSyncedHint")}
      hintAlways
    >
      <Switch
        checked={auto.value}
        aria-labelledby={labelId}
        onCheckedChange={(next) => void auto.commit(next)}
      />
    </SettingRow>
  );
}

/**
 * The state pill: a micro label, neutral in every state (colour means gain or loss only,
 * DESIGN.md "The Two Jobs Rule"). Three steps tell the states apart without colour: a state that
 * needs the user's action is ink in an outline, "connected" muted in an outline, and "not
 * connected" muted with no outline (nothing is there).
 */
const OUTLINE = "shadow-[inset_0_0_0_1px_var(--line-strong)]";
const PILL_TONE: Record<"ok" | "pending" | "bad" | "idle", string> = {
  ok: `text-muted-foreground ${OUTLINE}`,
  pending: `text-foreground ${OUTLINE}`,
  bad: `text-foreground ${OUTLINE}`,
  idle: "text-muted-foreground",
};

/**
 * The broker connection is its own thing, not a field of the portfolio form — so it's a
 * box (with its state at a glance) that sits ABOVE the form, not a section trailing the
 * Save button as if it were part of what Save saves.
 */
function ConnectionCard({
  title,
  status,
  children,
}: {
  title: string;
  /** Omitted while loading / unavailable (no connection object to read a state from). */
  status?: ConnectionStatus;
  children: React.ReactNode;
}) {
  const t = useTranslations("PortfolioForm");
  const pill =
    status === undefined
      ? null
      : status === "connected"
        ? { tone: "ok" as const, label: t("connectionConnected") }
        : status === "awaiting_2fa"
          ? { tone: "pending" as const, label: t("connectionAwaiting") }
          : status === "expired" || status === "error"
            ? { tone: "bad" as const, label: t("connectionAttention") }
            : { tone: "idle" as const, label: t("connectionNotConnected") };
  return (
    <BentoBox
      title={title}
      // A truncated title is nowrap, so its full width set the card's minimum: on a phone the
      // card grew past the screen and the status pill was cut off. Wrapping keeps it in view.
      wrapTitle
      aside={
        pill && (
          <span
            className={`shrink-0 rounded-pill px-2.5 py-0.5 text-micro font-semibold uppercase tracking-label ${PILL_TONE[pill.tone]}`}
          >
            {pill.label}
          </span>
        )
      }
    >
      {children}
    </BentoBox>
  );
}

export function TrConnectionSection({
  trConnection,
  effectivePortfolio,
  cashCounted,
  boundElsewhere,
  trInitForFlow,
  client,
  onRefresh,
  onFetchTrigger,
  wide,
}: {
  trConnection: TrConnection | null | false;
  effectivePortfolio: Pick<Portfolio, "id">;
  cashCounted: boolean;
  boundElsewhere: boolean;
  trInitForFlow: TrConnection | null;
  client: TrSectionClient;
  onRefresh: () => void;
  onFetchTrigger: () => void;
  /** The depot page's card: use its full width on desktop (the form dialog stays narrow). */
  wide?: boolean;
}) {
  const t = useTranslations("PortfolioForm");
  const ttr = useTranslations("TradeRepublic");
  const te = useTranslations("Empty");

  return (
    <ConnectionCard
      title={t("trSectionTitle")}
      // The flow renders from `trInitForFlow` (rewritten to "disconnected" when the account is
      // bound to another portfolio) — the pill must read the same value or it says "Connected"
      // above a connect form.
      status={trConnection ? (trInitForFlow ?? trConnection).status : undefined}
    >
      {trConnection === null ? (
        <div className="flex items-center gap-2 text-body-sm text-muted-foreground">
          <Spinner size="sm" />
          <span>{t("trLoading")}</span>
        </div>
      ) : trConnection === false ? (
        <p className="text-body-sm text-muted-foreground">{te("unavailableBody")}</p>
      ) : (
        <>
          {boundElsewhere && (
            <div
              role="note"
              className="mb-3 rounded-tile px-3 py-2 text-body-sm text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]"
            >
              {ttr("boundElsewhere")}
            </div>
          )}
          <TrConnectFlow
            client={client}
            portfolioId={effectivePortfolio.id}
            cashCounted={cashCounted}
            initial={trInitForFlow!}
            compact
            wide={wide}
            onChanged={() => {
              onRefresh();
              onFetchTrigger();
            }}
            connectionSettings={
              <AutoBookSyncedSetting
                value={trConnection.autoBookSynced}
                save={(next) => client.updateTrConnection({ autoBookSynced: next })}
                onSaved={() => {
                  onRefresh();
                  onFetchTrigger();
                }}
              />
            }
          />
        </>
      )}
    </ConnectionCard>
  );
}

export function IbkrConnectionSection({
  ibkrConnection,
  boundElsewhere,
  effectivePortfolio,
  client,
  onRefresh,
  onFetchTrigger,
}: {
  ibkrConnection: IbkrConnection | null | false;
  boundElsewhere: boolean;
  effectivePortfolio: Pick<Portfolio, "id">;
  client: IbkrSectionClient;
  onRefresh: () => void;
  onFetchTrigger: () => void;
}) {
  const t = useTranslations("PortfolioForm");
  const tibkr = useTranslations("InteractiveBrokers");
  const te = useTranslations("Empty");

  return (
    <ConnectionCard
      title={tibkr("sectionTitle")}
      status={ibkrConnection ? ibkrConnection.status : undefined}
    >
      {ibkrConnection === null ? (
        <div className="flex items-center gap-2 text-body-sm text-muted-foreground">
          <Spinner size="sm" />
          <span>{t("trLoading")}</span>
        </div>
      ) : ibkrConnection === false ? (
        <p className="text-body-sm text-muted-foreground">{te("unavailableBody")}</p>
      ) : (
        <>
          {boundElsewhere && (
            <div
              role="note"
              className="mb-3 rounded-tile px-3 py-2 text-body-sm text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]"
            >
              {tibkr("boundElsewhere")}
            </div>
          )}
          <IbkrConnectFlow
            key={boundElsewhere ? "bound-elsewhere" : "local"}
            boundElsewhere={boundElsewhere}
            client={client}
            portfolioId={effectivePortfolio.id}
            initial={ibkrConnection}
            compact
            onChanged={() => {
              onRefresh();
              onFetchTrigger();
            }}
            connectionSettings={
              <AutoBookSyncedSetting
                value={ibkrConnection.autoBookSynced}
                save={(next) => client.updateIbkrConnection({ autoBookSynced: next })}
                onSaved={() => {
                  onRefresh();
                  onFetchTrigger();
                }}
              />
            }
          />
        </>
      )}
    </ConnectionCard>
  );
}
