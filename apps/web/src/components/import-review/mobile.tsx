"use client";

import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, ArrowLeftRight, Plus, SearchX } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ROW_CHECKBOX } from "@/components/transactions-table/desktop";
import { cn } from "@/lib/utils";
import type { ImportDraft, ImportIssue, ReviewDraft } from "./types";
import {
  CostBasisInput,
  FOCUS,
  LABEL,
  formatAmount,
  formatDay,
  formatQty,
  isLowConfidence,
  missingCostBasis,
  useActionLabel,
  useAssetClassLabel,
  useMatchLabel,
  wantsCostBasisInput,
} from "./parts";

/** The card grid: checkbox column, then header and value, name, facts, note, identifiers. */
const CARD =
  "relative grid grid-cols-[2.75rem_minmax(0,1fr)_auto] gap-x-2.5 gap-y-0.5 rounded-strip border-t border-line py-3 pl-0.5 pr-2.5 [&.is-selected]:border-transparent [&.is-selected]:bg-card-2 [&.is-selected+*]:border-transparent";

/** One labelled fact. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className={cn(LABEL, "text-micro")}>{label}</dt>
      <dd className="tabular truncate">{children}</dd>
    </div>
  );
}

/** A flag on a card as one notice with its single action. */
function Note({
  warn = false,
  icon,
  title,
  sub,
  action,
  selected,
}: {
  warn?: boolean;
  icon: React.ReactNode;
  title: string;
  sub: string;
  action?: React.ReactNode;
  selected?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative z-10 col-span-2 col-start-2 mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2.5 gap-y-2 rounded-strip px-3 py-2.5 @2xl:grid-cols-[auto_minmax(0,1fr)_auto] @2xl:items-center",
        selected ? "bg-card" : "bg-card-2",
        warn && "shadow-[inset_0_0_0_1.5px_var(--foreground)]",
      )}
    >
      <span aria-hidden className="flex pt-0.5 @2xl:pt-0 [&_svg]:size-4">
        {icon}
      </span>
      <span className="flex min-w-0 flex-col text-body-sm">
        <b className="text-body font-semibold">{title}</b>
        <span className="text-muted-foreground">{sub}</span>
      </span>
      {action ? <span className="col-start-2 flex @2xl:col-start-3">{action}</span> : null}
    </div>
  );
}

function DraftCard({
  draft,
  selected,
  onToggle,
  onEdit,
  onUpdate,
  addAnyway = false,
  onToggleAddAnyway,
  onViewMatch,
}: {
  draft: ReviewDraft;
  selected: boolean;
  onToggle: (uid: string) => void;
  onEdit: (uid: string) => void;
  onUpdate?: (uid: string, patch: Partial<ImportDraft>) => void;
  addAnyway?: boolean;
  onToggleAddAnyway?: (uid: string) => void;
  onViewMatch?: (transactionId: string) => void;
}) {
  const t = useTranslations("Import");
  const tc = useTranslations("Import.review.card");
  const locale = useLocale();
  const actionLabel = useActionLabel();
  const classLabel = useAssetClassLabel();
  const match = useMatchLabel();
  const name = draft.name ?? "—";
  const symbol = draft.ticker ?? name;
  const day = formatDay(draft.executedAt, locale);
  const low = isLowConfidence(draft);
  const pct = Math.round(draft.confidence * 100);
  const kind = draft.likelyDuplicate?.kind;

  // A match note (duplicate or enrichment) and the cost-basis notice are independent: a transfer
  // can be both, and the desktop row shows both, so the card does too.
  let note: React.ReactNode = null;
  const matchedId = draft.likelyDuplicate?.matchedTransactionId;
  if (kind === "duplicate" && draft.likelyDuplicate?.sameRecord) {
    note = (
      <Note
        icon={<ArrowLeftRight />}
        title={t("review.sameRecord", match(draft))}
        sub={tc("duplicateSub")}
        selected={selected}
        action={null}
      />
    );
  } else if (kind === "duplicate") {
    note = (
      <Note
        icon={<ArrowLeftRight />}
        title={addAnyway ? t("review.willAdd") : t("review.duplicate", match(draft))}
        sub={addAnyway ? t("review.duplicate", match(draft)) : tc("duplicateSub")}
        selected={selected}
        action={
          onToggleAddAnyway ? (
            <Button
              variant="outline"
              aria-pressed={addAnyway}
              aria-label={`${addAnyway ? t("review.undoAddAnyway") : t("review.addAnyway")}: ${symbol}`}
              onClick={() => onToggleAddAnyway(draft.uid)}
            >
              {addAnyway ? t("review.undoAddAnyway") : t("review.addAnyway")}
            </Button>
          ) : null
        }
      />
    );
  } else if (kind === "enrichment") {
    note = (
      <Note
        icon={<Plus />}
        title={t("review.enrichment", match(draft))}
        sub={tc("enrichSub")}
        selected={selected}
        action={
          onViewMatch && matchedId ? (
            <Button
              variant="outline"
              aria-label={`${t("review.viewMatch")}: ${symbol}`}
              onClick={() => onViewMatch(matchedId)}
            >
              {t("review.viewMatch")}
            </Button>
          ) : null
        }
      />
    );
  }
  let costNote: React.ReactNode = null;
  if (wantsCostBasisInput(draft) && (missingCostBasis(draft) || onUpdate)) {
    costNote = (
      <Note
        warn={missingCostBasis(draft)}
        icon={<AlertTriangle className="text-warning" />}
        title={t("review.needsCostBasis")}
        sub={tc("costBasisSub")}
        selected={selected}
        action={
          onUpdate ? (
            <CostBasisInput
              draft={draft}
              onUpdate={onUpdate}
              showCurrency
              className="w-full @2xl:w-52"
            />
          ) : null
        }
      />
    );
  }

  return (
    <li className={cn(CARD, selected && "is-selected")}>
      <button
        type="button"
        onClick={() => onEdit(draft.uid)}
        aria-label={tc("edit", { name: symbol, date: day })}
        className={cn("absolute inset-0 z-0 cursor-pointer rounded-[inherit]", FOCUS)}
      />
      <span className="relative z-10 row-span-2 -mt-2.5 flex justify-center pt-2.5">
        <Checkbox
          className={ROW_CHECKBOX}
          aria-label={`${t("review.selectRow")}: ${symbol}`}
          checked={selected}
          onCheckedChange={() => onToggle(draft.uid)}
        />
      </span>
      <span className="pointer-events-none flex min-w-0 flex-wrap items-baseline gap-x-1.5">
        <span className="text-muted-foreground">{actionLabel(draft.action)}</span>
        <b className="font-semibold">{symbol}</b>
        {low ? (
          <span className="inline-flex items-center gap-1 self-center rounded-pill px-2 text-body-sm font-semibold shadow-[inset_0_0_0_1.5px_var(--foreground)]">
            <AlertTriangle aria-hidden className="size-3.5 text-warning" />
            {t("confidence", { pct })}
          </span>
        ) : (
          <span className="text-body-sm text-muted-foreground">
            <span aria-hidden>{pct}%</span>
            <span className="sr-only">{t("confidence", { pct })}</span>
          </span>
        )}
      </span>
      <b className="tabular pointer-events-none whitespace-nowrap text-right font-medium">
        {draft.total && !missingCostBasis(draft) ? (
          <>
            {formatAmount(draft.total, locale)}{" "}
            <span className="text-body-sm font-normal text-muted-foreground">{draft.currency}</span>
          </>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </b>
      <span className="pointer-events-none col-span-2 col-start-2 truncate text-muted-foreground">
        {name}
      </span>
      <dl className="pointer-events-none col-span-2 col-start-2 mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] gap-x-4 gap-y-1.5 @2xl:grid-cols-4">
        <Fact label={tc("date")}>{day}</Fact>
        <Fact label={tc("qtyPrice")}>
          {formatQty(draft.quantity, locale)} ×{" "}
          {missingCostBasis(draft) ? "—" : formatAmount(draft.price, locale)}
        </Fact>
        <Fact label={t("fields.fees")}>{draft.fees ? formatAmount(draft.fees, locale) : "—"}</Fact>
        <Fact label={t("review.columns.assetClass")}>{classLabel(draft.assetClass) || "—"}</Fact>
      </dl>
      {note}
      {costNote}
      {draft.isin || draft.wkn ? (
        <span className="tabular pointer-events-none col-span-2 col-start-2 mt-1.5 truncate text-body-sm text-muted-foreground">
          {[draft.isin, draft.wkn].filter(Boolean).join(" · ")}
        </span>
      ) : null}
    </li>
  );
}

function IssueCard({ issue, onMap }: { issue: ImportIssue; onMap?: (issue: ImportIssue) => void }) {
  const t = useTranslations("Import");
  const tc = useTranslations("Import.review.card");
  const locale = useLocale();
  const raw = issue.raw;
  const name = raw?.name ?? issue.eventType ?? "—";
  return (
    <li className={cn(CARD, "opacity-90")}>
      <span className="row-span-2 -mt-2.5 flex justify-center pt-2.5">
        <Checkbox
          className={cn(ROW_CHECKBOX, "opacity-40")}
          disabled
          aria-label={`${t("review.selectRow")}: ${name}`}
          checked={false}
        />
      </span>
      <b className="truncate font-semibold">{name}</b>
      <span className="text-right text-muted-foreground">—</span>
      <dl className="col-span-2 col-start-2 mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] gap-x-4 gap-y-1.5 @2xl:grid-cols-4">
        <Fact label={tc("date")}>{raw?.executedAt ? formatDay(raw.executedAt, locale) : "—"}</Fact>
        <Fact label={tc("qtyPrice")}>
          {raw?.shares != null ? formatQty(String(raw.shares), locale) : "—"} ×{" "}
          {raw?.amount != null ? formatAmount(String(Math.abs(raw.amount)), locale) : "—"}
        </Fact>
        <Fact label={t("fields.fees")}>—</Fact>
        <Fact label={t("review.columns.assetClass")}>—</Fact>
      </dl>
      <Note
        warn
        icon={<AlertTriangle className="text-warning" />}
        title={t("review.issues.mapTitleShort")}
        sub={tc("mappingSub")}
        action={
          onMap ? (
            <Button variant="outline" onClick={() => onMap(issue)}>
              {t("review.issues.map")}
            </Button>
          ) : null
        }
      />
      {raw?.isin || raw?.wkn ? (
        <span className="tabular col-span-2 col-start-2 mt-1.5 truncate text-body-sm text-muted-foreground">
          {[raw?.isin, raw?.wkn].filter(Boolean).join(" · ")}
        </span>
      ) : null}
    </li>
  );
}

export interface DraftCardsProps {
  view: ReviewDraft[];
  visibleIssueRows: ImportIssue[];
  selected: Set<string>;
  onToggle: (uid: string) => void;
  onEdit: (uid: string) => void;
  onUpdate?: (uid: string, patch: Partial<ImportDraft>) => void;
  onMapIssue?: (issue: ImportIssue) => void;
  /** Duplicates the user chose to add on Confirm. */
  addAnyway?: ReadonlySet<string>;
  onToggleAddAnyway?: (uid: string) => void;
  onViewMatch?: (transactionId: string) => void;
  className?: string;
}

/**
 * The drafts as cards, below the table's width. Tapping a card opens the editor (a stretched
 * button under the checkbox and the notice); a draft's flag is one notice with its single
 * action (Add anyway or its Undo, View, the cost-basis field, Map). Removing goes through the editor or the selection.
 */
export function DraftCards({
  view,
  visibleIssueRows,
  selected,
  onToggle,
  onEdit,
  onUpdate,
  onMapIssue,
  addAnyway,
  onToggleAddAnyway,
  onViewMatch,
  className,
}: DraftCardsProps) {
  const t = useTranslations("Import");
  if (view.length === 0 && visibleIssueRows.length === 0) {
    return (
      <div className={className}>
        <EmptyState compact icon={SearchX} title={t("review.empty")} />
      </div>
    );
  }
  return (
    <ul aria-label={t("draftsTable")} className={className}>
      {view.map((d) => (
        <DraftCard
          key={d.uid}
          draft={d}
          selected={selected.has(d.uid)}
          onToggle={onToggle}
          onEdit={onEdit}
          onUpdate={onUpdate}
          addAnyway={addAnyway?.has(d.uid) ?? false}
          onToggleAddAnyway={onToggleAddAnyway}
          onViewMatch={onViewMatch}
        />
      ))}
      {visibleIssueRows.map((issue) => (
        <IssueCard key={issue.eventId ?? issue.eventType} issue={issue} onMap={onMapIssue} />
      ))}
    </ul>
  );
}
