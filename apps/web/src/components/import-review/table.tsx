"use client";

import { useTranslations } from "next-intl";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import { Checkbox } from "@/components/ui/checkbox";
import { ROW_CHECKBOX } from "@/components/transactions-table/desktop";
import type { SortDir } from "@/lib/table-sort";
import type { ImportDraft, ReviewDraft, ImportIssue } from "./types";
import { DraftRow } from "./draft-row";
import { IssueRow } from "./issue-row";

export const TABLE_COL_COUNT = 13;

export interface ImportTableProps {
  view: ReviewDraft[];
  visibleIssueRows: ImportIssue[];
  selected: Set<string>;
  onToggle: (uid: string) => void;
  selectAllState: boolean | "indeterminate";
  onToggleAll: () => void;
  sortKey: string | null;
  sortDir: SortDir;
  onToggleSort: (key: string) => void;
  onEdit: (uid: string) => void;
  onRemove: (uid: string) => void;
  showRemove: boolean;
  /** Inline row edits (e.g. a transfer's carried cost basis). */
  onUpdate?: (uid: string, patch: Partial<ImportDraft>) => void;
  onMapIssue?: (issue: ImportIssue) => void;
  /** Duplicates the user chose to add on Confirm. */
  addAnyway?: ReadonlySet<string>;
  onToggleAddAnyway?: (uid: string) => void;
  onViewMatch?: (transactionId: string) => void;
  className?: string;
}

/**
 * The drafts as a table, from the list box's own 1216px width (cards below it). Every column
 * sorts; ISIN and WKN share one column (sorted by ISIN). Events that need mapping follow the
 * drafts, dimmed, with their Map button.
 */
export function ImportTable({
  view,
  visibleIssueRows,
  selected,
  onToggle,
  selectAllState,
  onToggleAll,
  sortKey,
  sortDir,
  onToggleSort,
  onEdit,
  onRemove,
  showRemove,
  onUpdate,
  onMapIssue,
  addAnyway,
  onToggleAddAnyway,
  onViewMatch,
  className,
}: ImportTableProps) {
  const t = useTranslations("Import");
  const tm = useTranslations("Manage");
  const sortable = { sortKey, sortDir, onToggle: onToggleSort };

  return (
    <div className={className}>
      <Table
        caption={t("draftsTable")}
        className="[&_td]:px-1.5 [&_th]:px-1.5 [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-label [&_th_button:not([role=checkbox])]:min-h-hit"
      >
        <TableHeader>
          <TableRow>
            <TableHead className="w-11 pr-0">
              <Checkbox
                className={ROW_CHECKBOX}
                aria-label={t("review.selectAll")}
                checked={selectAllState}
                onCheckedChange={() => onToggleAll()}
              />
            </TableHead>
            <SortableTableHead colKey="confidence" {...sortable}>
              {t("review.columns.confidence")}
            </SortableTableHead>
            <SortableTableHead colKey="assetClass" {...sortable}>
              {t("review.columns.assetClass")}
            </SortableTableHead>
            <SortableTableHead colKey="action" {...sortable}>
              {t("review.columns.action")}
            </SortableTableHead>
            <SortableTableHead colKey="name" {...sortable}>
              {t("fields.name")}
            </SortableTableHead>
            <SortableTableHead colKey="isin" {...sortable}>
              {t("review.columns.isinWkn")}
            </SortableTableHead>
            <SortableTableHead colKey="executedAt" {...sortable}>
              {t("fields.executedAt")}
            </SortableTableHead>
            <SortableTableHead colKey="quantity" align="right" {...sortable}>
              {t("fields.quantity")}
            </SortableTableHead>
            <SortableTableHead colKey="price" align="right" {...sortable}>
              {t("fields.price")}
            </SortableTableHead>
            <SortableTableHead colKey="total" align="right" {...sortable}>
              {t("fields.total")}
            </SortableTableHead>
            <SortableTableHead colKey="fees" align="right" {...sortable}>
              {t("fields.fees")}
            </SortableTableHead>
            <TableHead>{t("review.columns.currency")}</TableHead>
            <TableHead className="text-right">
              <span className="sr-only">{tm("actions")}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {view.map((d) => (
            <TableRow
              key={d.uid}
              data-state={selected.has(d.uid) ? "selected" : undefined}
              className="data-[state=selected]:bg-card-2"
            >
              <DraftRow
                draft={d}
                isSelected={selected.has(d.uid)}
                onToggle={onToggle}
                onEdit={onEdit}
                onRemove={onRemove}
                onUpdate={onUpdate}
                showRemove={showRemove}
                addAnyway={addAnyway?.has(d.uid) ?? false}
                onToggleAddAnyway={onToggleAddAnyway}
                onViewMatch={onViewMatch}
              />
            </TableRow>
          ))}
          {visibleIssueRows.map((issue) => (
            <TableRow key={issue.eventId ?? issue.eventType}>
              <IssueRow issue={issue} onMap={onMapIssue} />
            </TableRow>
          ))}
          {view.length === 0 && visibleIssueRows.length === 0 && (
            <TableRow>
              <TableCell
                colSpan={TABLE_COL_COUNT}
                className="py-8 text-center text-body-sm text-muted-foreground"
              >
                {t("review.empty")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
