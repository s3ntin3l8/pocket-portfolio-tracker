"use client";

import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle } from "lucide-react";
import { TableCell } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ROW_CHECKBOX } from "@/components/transactions-table/desktop";
import type { ImportIssue } from "./types";
import { formatAmount, formatQty } from "./parts";

/** An event the parser could not turn into a draft: dimmed, unselectable, with its Map button. */
export function IssueRow({
  issue,
  onMap,
}: {
  issue: ImportIssue;
  onMap?: (issue: ImportIssue) => void;
}) {
  const t = useTranslations("Import");
  const locale = useLocale();
  const raw = issue.raw;
  const name = raw?.name ?? issue.eventType ?? "—";
  const dim = "text-muted-foreground";
  return (
    <>
      <TableCell className="pr-0">
        <Checkbox
          className={`${ROW_CHECKBOX} opacity-40`}
          disabled
          aria-label={`${t("review.selectRow")}: ${name}`}
          checked={false}
        />
      </TableCell>
      <TableCell className={dim}>—</TableCell>
      <TableCell className={dim}>—</TableCell>
      <TableCell className={dim}>—</TableCell>
      {/* max-w-0 + w-full: the name takes the width the other columns leave and truncates,
          instead of its full text setting the table's minimum width. */}
      <TableCell className="w-full max-w-0">
        <div className="flex min-w-44 flex-col">
          <span className="truncate text-muted-foreground">{name}</span>
          <span className="inline-flex items-center gap-1.5 text-body-sm font-medium text-foreground">
            <AlertTriangle aria-hidden className="size-3.5 shrink-0 text-warning" />
            {t("review.issues.flag")}
          </span>
        </div>
      </TableCell>
      <TableCell className="tabular whitespace-nowrap text-body-sm text-muted-foreground">
        <span className="block">{raw?.isin ?? "—"}</span>
        <span className="block">{raw?.wkn ?? "—"}</span>
      </TableCell>
      <TableCell className="tabular whitespace-nowrap text-muted-foreground">
        {raw?.executedAt?.slice(0, 10) ?? "—"}
      </TableCell>
      <TableCell numeric className="whitespace-nowrap text-muted-foreground">
        {raw?.shares != null ? formatQty(String(raw.shares), locale) : "—"}
      </TableCell>
      <TableCell numeric className="whitespace-nowrap text-muted-foreground">
        {raw?.amount != null ? formatAmount(String(Math.abs(raw.amount)), locale) : "—"}
      </TableCell>
      <TableCell numeric className={dim}>
        —
      </TableCell>
      <TableCell numeric className={dim}>
        —
      </TableCell>
      <TableCell className="text-body-sm text-muted-foreground">{raw?.currency ?? "—"}</TableCell>
      <TableCell className="text-right">
        {onMap && (
          <Button variant="outline" onClick={() => onMap(issue)}>
            {t("review.issues.map")}
          </Button>
        )}
      </TableCell>
    </>
  );
}
