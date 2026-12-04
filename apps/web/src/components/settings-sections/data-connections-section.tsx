import { BentoBox } from "@/components/holdings/bento-box";
import { getTranslations } from "next-intl/server";
import type { ApiToken, IbkrConnection, TrConnection } from "@portfolio/api-client";
import { FileInput } from "lucide-react";
import { ApiTokens } from "@/components/api-tokens";
import { BrokerageIcon } from "@/components/brokerage-icon";
import { HistoryRecheck } from "@/components/history-recheck";
import { IntegrityCheck } from "@/components/integrity-check";
import { McpConnectCard } from "@/components/mcp-connect-card";
import { cn } from "@/lib/utils";

/**
 * The Settings "Data & connections" section: the existing API-tokens manager, plus a
 * "connected sources" list scoped to what's real — screenshot/CSV import (always on) and
 * the account-wide Trade Republic / IBKR sync connections (only shown once configured;
 * both are single account-wide connections, not per-portfolio, so there's nothing to
 * invent here beyond surfacing their existing status).
 */
export async function DataConnectionsSection({
  apiTokens,
  trConnection,
  ibkrConnection,
}: {
  apiTokens: ApiToken[];
  trConnection: TrConnection | null;
  ibkrConnection: IbkrConnection | null;
}) {
  const t = await getTranslations("Settings");
  const ttr = await getTranslations("TradeRepublic");
  const tibkr = await getTranslations("InteractiveBrokers");

  const sources = [
    {
      key: "import",
      label: t("dataSourceImport"),
      hint: t("dataSourceImportHint"),
      on: true,
    },
    ...(trConnection && trConnection.status !== "disconnected"
      ? [
          {
            key: "tr",
            label: t("dataSourceTr"),
            // A status the catalogue doesn't know yet must not render the key path
            // (or throw) — fall back to a real, translatable label (R4-F7).
            hint: ttr.has(`status.${trConnection.status}`)
              ? ttr(`status.${trConnection.status}`)
              : ttr("statusOther"),
            on: trConnection.status === "connected",
          },
        ]
      : []),
    ...(ibkrConnection && ibkrConnection.status !== "disconnected"
      ? [
          {
            key: "ibkr",
            label: t("dataSourceIbkr"),
            hint: tibkr.has(`status.${ibkrConnection.status}`)
              ? tibkr(`status.${ibkrConnection.status}`)
              : tibkr("statusOther"),
            on: ibkrConnection.status === "connected",
          },
        ]
      : []),
  ];

  return (
    <div className="grid gap-3">
      <BentoBox title={t("tokens")}>
        <ApiTokens initialTokens={apiTokens} />
      </BentoBox>

      <BentoBox title={t("mcpTitle")}>
        <McpConnectCard />
      </BentoBox>

      <BentoBox title={t("integrityTitle")}>
        <IntegrityCheck />
      </BentoBox>

      <BentoBox title={t("historyRecheckTitle")}>
        <HistoryRecheck />
      </BentoBox>

      <BentoBox title={t("dataSourcesLabel")}>
        <ul className="divide-y divide-line">
          {sources.map((s) => (
            <li
              key={s.key}
              className="flex min-h-hit items-center gap-3 py-2.5 first:pt-0 last:pb-0"
            >
              {s.key === "import" ? (
                <span className="flex size-10 shrink-0 items-center justify-center rounded-tile bg-muted text-muted-foreground">
                  <FileInput className="size-5" aria-hidden />
                </span>
              ) : (
                <BrokerageIcon
                  brokerage={s.key === "tr" ? "Trade Republic" : "Interactive Brokers"}
                  className="size-10 rounded-tile"
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-body font-medium">{s.label}</p>
                <p className="truncate text-body-sm text-muted-foreground">{s.hint}</p>
              </div>
              {/* Neutral status (colour means gain or loss only): "on" is an ink outline, "off" muted. */}
              <span
                className={cn(
                  "shrink-0 rounded-pill px-2.5 text-micro font-semibold uppercase tracking-label",
                  s.on
                    ? "text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]"
                    : "text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)]",
                )}
              >
                {s.on ? t("dataSourceOn") : t("dataSourceOff")}
              </span>
            </li>
          ))}
        </ul>
      </BentoBox>
    </div>
  );
}
