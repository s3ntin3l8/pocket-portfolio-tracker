"use client";

import { useLocale, useTranslations } from "next-intl";
import { Pencil, X } from "lucide-react";
import { TableCell } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ROW_CHECKBOX } from "@/components/transactions-table/desktop";
import type { ImportDraft, ReviewDraft } from "./types";
import {
  ActionLabel,
  Confidence,
  CostBasisInput,
  DraftFlag,
  TAG,
  formatAmount,
  formatQty,
  missingCostBasis,
  useAssetClassLabel,
  wantsCostBasisInput,
} from "./parts";

export function DraftRow({
  draft,
  isSelected,
  onToggle,
  onEdit,
  onRemove,
  onUpdate,
  showRemove,
  addAnyway = false,
  onToggleAddAnyway,
  onViewMatch,
}: {
  draft: ReviewDraft;
  isSelected: boolean;
  onToggle: (uid: string) => void;
  onEdit: (uid: string) => void;
  onRemove: (uid: string) => void;
  /** Inline edits (the carried cost basis of an inbound transfer). Read-only when omitted. */
  onUpdate?: (uid: string, patch: Partial<ImportDraft>) => void;
  showRemove: boolean;
  addAnyway?: boolean;
  onToggleAddAnyway?: (uid: string) => void;
  onViewMatch?: (transactionId: string) => void;
}) {
  const t = useTranslations("Import");
  const locale = useLocale();
  const classLabel = useAssetClassLabel();
  const name = draft.name ?? "—";
  // The symbol names the draft in its controls, as on the card (`DraftCards`).
  const label = draft.ticker ?? name;
  return (
    <>
      <TableCell className="pr-0">
        <Checkbox
          className={ROW_CHECKBOX}
          aria-label={`${t("review.selectRow")}: ${label}`}
          checked={isSelected}
          onCheckedChange={() => onToggle(draft.uid)}
        />
      </TableCell>
      <TableCell>
        <Confidence confidence={draft.confidence} />
      </TableCell>
      <TableCell>
        <span className={TAG}>{classLabel(draft.assetClass)}</span>
      </TableCell>
      <TableCell>
        <ActionLabel action={draft.action} />
      </TableCell>
      {/* max-w-0 + w-full: the name takes the width the other columns leave and truncates,
          instead of its full text setting the table's minimum width. */}
      <TableCell className="w-full max-w-0">
        <div className="flex min-w-44 flex-col">
          <span className="flex min-w-0 items-baseline gap-1.5">
            {draft.ticker ? <b className="shrink-0 font-semibold">{draft.ticker}</b> : null}
            <span className="truncate text-muted-foreground">{name}</span>
          </span>
          <DraftFlag
            draft={draft}
            addAnyway={addAnyway}
            onToggleAddAnyway={onToggleAddAnyway}
            onViewMatch={onViewMatch}
          />
          {missingCostBasis(draft) && (
            <span className="max-w-[34rem] text-body-sm text-muted-foreground">
              {t("review.needsCostBasisHint")}
            </span>
          )}
        </div>
      </TableCell>
      <TableCell className="tabular whitespace-nowrap text-body-sm text-muted-foreground">
        <span className="block">{draft.isin ?? "—"}</span>
        <span className="block">{draft.wkn ?? "—"}</span>
      </TableCell>
      <TableCell className="tabular whitespace-nowrap text-muted-foreground">
        {draft.executedAt.slice(0, 10)}
      </TableCell>
      <TableCell numeric className="whitespace-nowrap">
        {formatQty(draft.quantity, locale)}
      </TableCell>
      <TableCell numeric className="whitespace-nowrap">
        {wantsCostBasisInput(draft) && onUpdate ? (
          <CostBasisInput draft={draft} onUpdate={onUpdate} className="ml-auto w-28" />
        ) : (
          formatAmount(draft.price, locale)
        )}
      </TableCell>
      <TableCell numeric className="whitespace-nowrap">
        {draft.total && !missingCostBasis(draft) ? (
          formatAmount(draft.total, locale)
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell numeric className="whitespace-nowrap text-muted-foreground">
        {draft.fees ? formatAmount(draft.fees, locale) : "—"}
      </TableCell>
      <TableCell className="text-body-sm text-muted-foreground">{draft.currency}</TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end">
          <Button
            variant="ghost"
            size="icon"
            aria-label={`${t("review.edit.open")}: ${label}`}
            onClick={() => onEdit(draft.uid)}
          >
            <Pencil />
          </Button>
          {showRemove && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${t("remove")}: ${label}`}
              onClick={() => onRemove(draft.uid)}
            >
              <X />
            </Button>
          )}
        </div>
      </TableCell>
    </>
  );
}
