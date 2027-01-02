"use client";

import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, ArrowLeftRight, Plus } from "lucide-react";
import { LOW_CONFIDENCE_THRESHOLD, transferNeedsCostBasis } from "@portfolio/api-client";
import { TypeIconChip } from "@/components/transactions-table/utils";
import { NumberField } from "@/components/ui/number-field";
import { stripTrailingDot } from "@/lib/number-format";
import { cn } from "@/lib/utils";
import type { ImportDraft, ReviewDraft } from "./types";

/** Box and column label: uppercase, letter-spaced, muted (DESIGN.md Boxes). */
export const LABEL = "text-body-sm font-semibold uppercase tracking-label text-muted-foreground";

/** A field's only boundary is its outline, so it is the >= 3:1 `line-strong` (DESIGN.md Neutral). */
export const OUTLINE = "shadow-[inset_0_0_0_1px_var(--line-strong)]";

export const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** An outlined tag on a row (the asset class). */
export const TAG =
  "inline-flex shrink-0 items-center whitespace-nowrap rounded-pill px-2 text-micro font-medium text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]";

/** A draft whose inbound transfer still has no purchase price: Confirm refuses it until one is
 *  entered. */
export function missingCostBasis(d: Pick<ImportDraft, "action" | "price">): boolean {
  // "45." is still being typed; the payload drops the trailing point, so judge the same value.
  return transferNeedsCostBasis({ ...d, price: stripTrailingDot(d.price) });
}

/** Show the inline cost-basis input: the price is still missing, or the parser asked for it
 *  (the input stays editable after a price is typed). */
export function wantsCostBasisInput(d: ImportDraft): boolean {
  return missingCostBasis(d) || (d.attention ?? []).includes("needs_cost_basis");
}

export function isLowConfidence(d: Pick<ImportDraft, "confidence">): boolean {
  return d.confidence < LOW_CONFIDENCE_THRESHOLD;
}

/**
 * What Confirm does with the drafts (the same predicate `useImportConfirm` sends): a plain
 * duplicate is left out, an enrichment is folded into the existing transaction, everything
 * else is added. A duplicate the user chose to "Add anyway" is added too, unless it is the very
 * same broker record (`sameRecord`, also counted apart: it cannot be added). A transfer without its
 * cost basis is added too, but only once the price is in:
 * until then the server refuses the whole confirm. Cost basis and attention count only the drafts
 * Confirm sends, so a skipped duplicate never claims to block it.
 */
export function confirmOutcome(
  drafts: readonly (ImportDraft & { uid?: string })[],
  addAnyway: ReadonlySet<string> = new Set(),
) {
  let added = 0;
  let addedAnyway = 0;
  let duplicates = 0;
  let sameRecords = 0;
  let enrichments = 0;
  let costBasis = 0;
  let lowConfidence = 0;
  let attention = 0;
  for (const d of drafts) {
    const kind = d.likelyDuplicate?.kind;
    // A plain duplicate is not sent, so it can neither block Confirm nor need attention —
    // unless the user chose "Add anyway": then it is added like any other draft.
    const sameRecord = d.likelyDuplicate?.sameRecord;
    if (kind === "duplicate" && (sameRecord || !(d.uid && addAnyway.has(d.uid)))) {
      duplicates++;
      if (sameRecord) sameRecords++;
      continue;
    }
    if (kind === "enrichment") enrichments++;
    else added++;
    if (kind === "duplicate") addedAnyway++;
    const cb = missingCostBasis(d);
    const low = isLowConfidence(d);
    if (cb) costBasis++;
    if (low) lowConfidence++;
    if (cb || low) attention++;
  }
  return {
    added,
    addedAnyway,
    duplicates,
    sameRecords,
    enrichments,
    costBasis,
    lowConfidence,
    attention,
  };
}

/** Quantity without trailing zeros, grouped for the locale. */
export function formatQty(s: string, locale: string): string {
  const n = Number(s);
  if (!Number.isFinite(n)) return s;
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(n);
}

/** An amount with two decimals, grouped for the locale. Display only: the draft keeps its string. */
export function formatAmount(s: string, locale: string): string {
  const n = Number(s);
  if (!Number.isFinite(n)) return s;
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

/** "28 Nov 2026" in every locale (day, short month, year, as Activity's rows), in UTC so a
 *  midnight timestamp keeps its day. */
export function formatDay(iso: string, locale: string, withYear = true): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const month = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(d);
  return `${d.getUTCDate()} ${month}${withYear ? ` ${d.getUTCFullYear()}` : ""}`;
}

/** Translate with a fallback to the raw value, for open sets (actions, asset classes). */
function useLabel(namespace: string) {
  const t = useTranslations(namespace);
  return (key: string) => (key && t.has(key) ? t(key) : key);
}

export function useActionLabel() {
  return useLabel("TxType");
}

export function useAssetClassLabel() {
  return useLabel("Import.review.assetClass");
}

/** The confidence of a parse: muted, or flagged and heavier below the review threshold. */
export function Confidence({ confidence }: { confidence: number }) {
  const t = useTranslations("Import");
  const pct = Math.round(confidence * 100);
  const low = confidence < LOW_CONFIDENCE_THRESHOLD;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap text-body-sm",
        low ? "font-semibold text-foreground" : "text-muted-foreground",
      )}
    >
      {low && <AlertTriangle aria-hidden className="size-3.5 shrink-0 text-warning" />}
      {t("confidence", { pct })}
    </span>
  );
}

/** The action with its neutral type icon (the shape carries the type, never a colour). */
export function ActionLabel({ action }: { action: string }) {
  const label = useActionLabel();
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <TypeIconChip type={action} className="size-8" />
      {label(action)}
    </span>
  );
}

/** "CSV · 28 Nov": where the matched transaction came from and its day. */
export function useMatchLabel() {
  const ts = useTranslations("Transactions.sources");
  const locale = useLocale();
  return (d: ReviewDraft) => {
    const source = d.likelyDuplicate?.source ?? "";
    const sourceLabel = source && ts.has(source) ? ts(source) : source || "—";
    const day = d.likelyDuplicate?.executedAt;
    return { source: sourceLabel, date: day ? formatDay(day, locale, false) : "—" };
  };
}

/** The flag's action as an inline text button with a 44px hit area (the row stays one line). */
const FLAG_ACTION =
  "relative -my-2 inline-flex min-h-hit items-center rounded-pill px-1 font-semibold text-foreground underline underline-offset-2 hover:no-underline " +
  FOCUS;

/**
 * The one-line flag under a draft's name in the table: duplicate, enrichment or cost basis,
 * with the duplicate's "Add anyway" (or its Undo) and the enrichment's "View".
 */
export function DraftFlag({
  draft,
  addAnyway = false,
  onToggleAddAnyway,
  onViewMatch,
}: {
  draft: ReviewDraft;
  /** The user chose to add this duplicate on Confirm. */
  addAnyway?: boolean;
  onToggleAddAnyway?: (uid: string) => void;
  onViewMatch?: (transactionId: string) => void;
}) {
  const t = useTranslations("Import.review");
  const tc = useTranslations("Import.review.card");
  const match = useMatchLabel();
  const sameRecord = draft.likelyDuplicate?.sameRecord;
  const kind = draft.likelyDuplicate?.kind;
  const matchedId = draft.likelyDuplicate?.matchedTransactionId;
  // Named per draft, as the row's Edit and Remove are, so two flagged rows stay apart.
  const label = draft.ticker ?? draft.name ?? "—";
  if (kind === "duplicate" || kind === "enrichment") {
    const Icon = kind === "duplicate" ? ArrowLeftRight : Plus;
    let action: ReactNode = null;
    if (kind === "duplicate" && sameRecord) {
      action = <span>{tc("duplicateSub")}</span>;
    } else if (kind === "duplicate" && onToggleAddAnyway) {
      action = (
        <button
          type="button"
          className={FLAG_ACTION}
          aria-pressed={addAnyway}
          aria-label={`${addAnyway ? t("undoAddAnyway") : t("addAnyway")}: ${label}`}
          onClick={() => onToggleAddAnyway(draft.uid)}
        >
          {addAnyway ? t("undoAddAnyway") : t("addAnyway")}
        </button>
      );
    } else if (kind === "enrichment" && onViewMatch && matchedId) {
      action = (
        <button
          type="button"
          className={FLAG_ACTION}
          aria-label={`${t("viewMatch")}: ${label}`}
          onClick={() => onViewMatch(matchedId)}
        >
          {t("viewMatch")}
        </button>
      );
    }
    return (
      <span className="inline-flex flex-wrap items-center gap-x-1.5 text-body-sm text-muted-foreground">
        <Icon aria-hidden className="size-3.5 shrink-0" />
        {t(kind === "duplicate" && sameRecord ? "sameRecord" : kind, match(draft))}
        {kind === "duplicate" && addAnyway ? (
          <>
            <span aria-hidden>·</span>
            <span className="font-medium text-foreground">{t("willAdd")}</span>
          </>
        ) : null}
        {action ? (
          <>
            <span aria-hidden>·</span>
            {action}
          </>
        ) : null}
      </span>
    );
  }
  if (missingCostBasis(draft)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-body-sm font-medium text-foreground">
        <AlertTriangle aria-hidden className="size-3.5 shrink-0 text-warning" />
        {t("needsCostBasis")}
      </span>
    );
  }
  return null;
}

/** The carried cost basis of an inbound transfer, typed per share. */
export function CostBasisInput({
  draft,
  onUpdate,
  showCurrency = false,
  className,
}: {
  draft: ReviewDraft;
  onUpdate: (uid: string, patch: Partial<ImportDraft>) => void;
  showCurrency?: boolean;
  className?: string;
}) {
  const t = useTranslations("Import.review");
  return (
    <label
      className={cn(
        "flex h-hit min-w-0 items-center gap-2 rounded-pill bg-card px-3.5 shadow-[inset_0_0_0_1.5px_var(--foreground)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring",
        className,
      )}
    >
      <NumberField
        aria-label={t("costBasisLabel")}
        placeholder={t("costBasisPlaceholder")}
        value={draft.price === "0" ? "" : draft.price}
        onValueChange={(raw) => onUpdate(draft.uid, { price: raw || "0" })}
        className="tabular h-full min-h-0 min-w-0 border-0 bg-transparent px-0 text-right font-normal shadow-none focus-visible:outline-none sm:text-body-sm"
      />
      {showCurrency && <span className="text-body-sm text-muted-foreground">{draft.currency}</span>}
    </label>
  );
}
