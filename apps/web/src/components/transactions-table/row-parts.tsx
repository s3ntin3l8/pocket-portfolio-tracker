"use client";

import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, AlertTriangle } from "lucide-react";
import { DepotCode } from "@/components/depot-code";
import { InfoTip } from "@/components/ui/tooltip";
import { anomalyLabel, cn, type AnomalyTranslator } from "@/lib/utils";
import { depotCode, type DepotCodePortfolio } from "@/lib/holdings-map/depot-code";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import type { Anomaly } from "@portfolio/api-client";
import type { DepotOption } from "@/components/add-transaction-form/depot-field";
import type { PickablePortfolio } from "@/components/portfolio-picker";
import type { TxRow } from "./types";

/** A tag on a row: an outlined pill (Draft, Archived, Cash-neutral). */
export const ROW_TAG =
  "inline-flex shrink-0 items-center whitespace-nowrap rounded-pill px-2 text-micro font-medium text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]";

/**
 * The flags a row carries after its title: the anomaly marker (error or warning), the
 * needs-review marker on a low-confidence draft, and the status tags. Shared by the desktop
 * table and the phone list so both always show the same set.
 */
export function TxFlags({
  tx,
  anomaly,
  only,
}: {
  tx: TxRow;
  anomaly?: Anomaly;
  /** One kind only: the icon markers (anomaly, needs review) or the status tags. The phone list
   *  puts the tags on its second line so the title keeps its width. */
  only?: "markers" | "tags";
}) {
  const markers = only !== "tags";
  const tags = only !== "markers";
  const tm = useTranslations("Manage");
  const ta = useTranslations("Anomalies");
  const locale = useLocale();
  const status = tx.status ?? "normal";
  const anomalyText = anomaly ? anomalyLabel(anomaly, ta as AnomalyTranslator, locale) : "";
  return (
    <>
      {markers && anomaly && (
        <InfoTip label={anomalyText} focusable>
          <span aria-label={anomalyText} className="inline-flex shrink-0 items-center">
            {anomaly.severity === "error" ? (
              <AlertCircle className="size-3.5 shrink-0 text-foreground" />
            ) : (
              <AlertTriangle className="size-3.5 shrink-0 text-warning" />
            )}
          </span>
        </InfoTip>
      )}
      {tags && status === "draft" && <span className={ROW_TAG}>{tm("status.badgeDraft")}</span>}
      {markers && status === "draft" && tx.needsReview && (
        <InfoTip label={tm("status.needsReview")} focusable>
          <span className="inline-flex shrink-0 items-center" aria-label={tm("status.needsReview")}>
            <AlertTriangle className="size-3.5 text-warning" />
          </span>
        </InfoTip>
      )}
      {tags && status === "archived" && (
        <span className={ROW_TAG}>{tm("status.badgeArchived")}</span>
      )}
      {tags && status === "cash_neutral" && (
        <span className={ROW_TAG}>{tm("status.badgeCashNeutral")}</span>
      )}
    </>
  );
}

/** The portfolio fields a depot code needs; present on the full portfolio list. */
export type CodedPortfolio = { id: string } & Partial<Omit<DepotCodePortfolio, "id">>;

/**
 * Depot codes by portfolio id, assigned over the FULL portfolio list so a depot keeps its code
 * whatever the scope. Empty when the list lacks the code fields (an embed that passes only
 * pickable portfolios), so callers fall back to the bare name.
 */
export function depotCodesById(portfolios: readonly CodedPortfolio[]): Map<string, DepotCodeValue> {
  const coded = portfolios.filter(
    (p): p is DepotCodePortfolio => p.accountHolderId !== undefined && p.country !== undefined,
  );
  const out = new Map<string, DepotCodeValue>();
  if (coded.length !== portfolios.length) return out;
  for (const p of coded) out.set(p.id, depotCode(p, coded));
  return out;
}

/** Build `DepotOption[]` with stable depot codes from a portfolio list. */
export function depotOptionsFor(
  portfolios: readonly (PickablePortfolio & CodedPortfolio)[],
): (DepotOption & Pick<CodedPortfolio, "accountHolderId">)[] {
  const codes = depotCodesById(portfolios);
  return portfolios.map((p) => ({
    id: p.id,
    name: p.name,
    brokerage: p.brokerage,
    accountHolder: p.accountHolder,
    accountHolderId: p.accountHolderId,
    country: p.country,
    depotCode: codes.get(p.id),
  }));
}

/** A depot named in a row: its code, then its name (DESIGN.md "The Blocks Only Rule"). */
export function DepotName({
  name,
  code,
  className,
}: {
  name: string;
  code?: DepotCodeValue;
  className?: string;
}) {
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5", className)}>
      {code && <DepotCode code={code} size="sm" />}
      <span className="truncate">{name}</span>
    </span>
  );
}
