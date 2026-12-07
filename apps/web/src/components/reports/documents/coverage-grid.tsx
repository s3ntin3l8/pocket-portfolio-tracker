"use client";

import type * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import { FileText, Plus } from "lucide-react";
import { DepotCode } from "@/components/depot-code";
import { ReportDetailLink } from "@/components/reports/frame/report-detail";
import { uploadParam, type DocumentsCoverage } from "@/lib/reports/documents-coverage";
import { cn, formatBytes } from "@/lib/utils";
import type { DocumentsDepot } from "./depots";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const CELL =
  "flex min-h-hit min-w-0 flex-col items-center justify-center gap-0.5 rounded-sm px-1 text-xs leading-4";

/**
 * Coverage by tax year: depots down, tax years across. A cell is the report (opens `?doc=`), a
 * dashed "Upload" where it is missing (opens `?upload=` with depot and year preset), or a quiet
 * dot where no report is expected. Neutral throughout: coverage is neither a gain nor a loss.
 */
export function CoverageGrid({
  coverage,
  depots,
}: {
  coverage: DocumentsCoverage;
  depots: Map<string, DocumentsDepot>;
}) {
  const t = useTranslations("TaxReports");
  const locale = useLocale();
  const { years, rows } = coverage;

  return (
    <div className="grid min-w-0 gap-3">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-xs bg-foreground" />
          {t("legendIn")}
        </li>
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="size-2.5 rounded-xs border border-dashed border-line-strong"
          />
          {t("legendMissing")}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-xs bg-muted" />
          {t("legendNone")}
        </li>
      </ul>
      <div
        role="table"
        aria-label={t("coverageTitle")}
        data-testid="coverage-grid"
        className="grid min-w-0 grid-cols-[auto_repeat(var(--years),minmax(0,1fr))] items-center gap-1 tab:grid-cols-[minmax(6rem,1.2fr)_repeat(var(--years),minmax(0,1fr))]"
        style={{ "--years": years.length } as React.CSSProperties}
      >
        <div role="row" className="contents">
          <span role="columnheader">
            <span className="sr-only">{t("kvPortfolio")}</span>
          </span>
          {years.map((y) => (
            <span
              key={y}
              role="columnheader"
              className="tabular text-center text-body-sm text-muted-foreground"
            >
              {y}
            </span>
          ))}
        </div>
        {rows.map((row) => {
          const depot = depots.get(row.depot.id);
          const name = row.depot.name;
          return (
            <div key={row.depot.id} role="row" className="contents">
              <span
                role="rowheader"
                className="flex min-w-0 items-center gap-1.5 text-body-sm font-medium"
              >
                {depot?.code && <DepotCode code={depot.code} size="sm" />}
                {/* Phones: the code alone, the names in the legend under the grid. */}
                <span
                  className={cn("truncate", depot?.code && "sr-only tab:not-sr-only")}
                  title={name}
                >
                  {name}
                </span>
              </span>
              {row.cells.map((cell) => (
                <span key={cell.year} role="cell" className="min-w-0">
                  {cell.kind === "in" ? (
                    <ReportDetailLink
                      param="doc"
                      value={cell.doc.id}
                      data-cell="in"
                      className={cn(CELL, "bg-muted text-foreground hover:bg-muted/70", FOCUS)}
                    >
                      {/* Named by text, not aria-label, so the visible size stays part of the
                          link's name (axe label-content-name-mismatch). */}
                      <span className="sr-only">
                        {t("cellIn", { depot: name, year: cell.year })}
                      </span>
                      <FileText aria-hidden className="size-4" />
                      <span className="tabular hidden truncate text-muted-foreground tab:block">
                        {cell.doc.sizeBytes == null
                          ? "PDF"
                          : formatBytes(cell.doc.sizeBytes, locale)}
                      </span>
                    </ReportDetailLink>
                  ) : cell.kind === "missing" ? (
                    <ReportDetailLink
                      param="upload"
                      value={uploadParam(row.depot.id, cell.year)}
                      aria-label={t("cellMissing", { depot: name, year: cell.year })}
                      data-cell="missing"
                      className={cn(
                        CELL,
                        "border border-dashed border-line-strong text-muted-foreground hover:text-foreground",
                        FOCUS,
                      )}
                    >
                      <Plus aria-hidden className="size-4" />
                      <span className="hidden truncate tab:block">{t("cellUpload")}</span>
                    </ReportDetailLink>
                  ) : (
                    <span data-cell="none" className={cn(CELL, "text-muted-foreground")}>
                      <span aria-hidden>·</span>
                      <span className="sr-only">
                        {t("cellNone", { depot: name, year: cell.year })}
                      </span>
                    </span>
                  )}
                </span>
              ))}
            </div>
          );
        })}
      </div>
      {rows.some((r) => depots.get(r.depot.id)?.code) && (
        <ul
          aria-hidden
          data-testid="coverage-depot-legend"
          className="grid gap-1 text-body-sm text-muted-foreground tab:hidden"
        >
          {rows.map((r) => {
            const code = depots.get(r.depot.id)?.code;
            return code ? (
              <li key={r.depot.id} className="flex min-w-0 items-center gap-1.5">
                <DepotCode code={code} size="sm" />
                <span className="truncate">{r.depot.name}</span>
              </li>
            ) : null;
          })}
        </ul>
      )}
      <p className="text-body-sm text-muted-foreground">
        {t("coverageNote", { next: coverage.latestYear + 1 })}
      </p>
    </div>
  );
}
