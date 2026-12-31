"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FileText, Plus } from "lucide-react";
import type { DocumentKind, InboxDocument } from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { Button } from "@/components/ui/button";
import { showSaveToast, useSaveToast } from "@/components/ui/save-toast";
import { EmptyState } from "@/components/empty-state";
import { DepotName, depotCodesById } from "@/components/transactions-table/row-parts";
import { ReportDetailLink, refreshFromDetail } from "@/components/reports/frame/report-detail";
import { ReportLeadBox, ReportLedger, ReportStrip } from "@/components/reports/frame/report-slots";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import {
  byStoredAtDesc,
  documentsCoverage,
  documentsSummary,
  uploadParam,
} from "@/lib/reports/documents-coverage";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import type { DocumentsDepot } from "./depots";
import { CoverageGrid } from "./coverage-grid";
import { DocumentsLedgerList } from "./documents-ledger";
import {
  DeleteDocumentOverlay,
  DocumentDetailOverlay,
  UploadDocumentOverlay,
  failureToast,
  type DocumentFiling,
} from "./document-overlays";

/** How long the "File it under …" offer stays: longer than a plain confirmation, it asks for a decision. */
const FILE_OFFER_MS = 8000;

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** The header's Upload action: opens the upload sheet (`?upload=1`). */
export function DocumentsUploadAction() {
  const t = useTranslations("TaxReports");
  return (
    <Button asChild>
      <ReportDetailLink param="upload" value="1">
        <Plus aria-hidden />
        {t("upload")}
      </ReportDetailLink>
    </Button>
  );
}

/**
 * The Documents report (`/reports/documents`, STRUCTURE-reports "Documents"): the strip, the
 * coverage grid by depot and tax year (dropped for a one-depot scope, where it would be one
 * row), what is missing for the last completed year and where reports come from, then all
 * documents. Details, upload and the delete confirm open in the report overlay (`?doc=`,
 * `?upload=`, `?delete=`).
 */
export function DocumentsReport({
  initialDocuments,
  scopeDepots,
  depots: depotList,
  withCodes = true,
  scopedPortfolioIds,
  currentYear,
}: {
  initialDocuments: InboxDocument[];
  /** The scope's depots in list order: the grid's rows and where an upload may go. */
  scopeDepots: DocumentsDepot[];
  /** Every depot (codes are assigned over the full list), to name a document's depot. */
  depots: DocumentsDepot[];
  /** False when `depots` is not the full list (it failed to load): codes would differ from
   *  every other page, so names stand alone. */
  withCodes?: boolean;
  /** `null`: all portfolios. Otherwise the ids a refresh asks for, one by one (#1155). */
  scopedPortfolioIds: string[] | null;
  currentYear: number;
}) {
  const t = useTranslations("TaxReports");
  const tToast = useTranslations("SaveToast");
  const locale = useLocale();
  const api = useApiClient();
  const router = useRouter();
  const toast = useSaveToast();
  const [documents, setDocuments] = useState(initialDocuments);

  // Codes over the FULL depot list, so a depot keeps its code whatever the scope.
  const depots = useMemo(() => {
    const codes = withCodes ? depotCodesById(depotList) : new Map();
    return new Map(depotList.map((d) => [d.id, { ...d, code: codes.get(d.id) }]));
  }, [depotList, withCodes]);
  const coverage = useMemo(
    () => documentsCoverage(scopeDepots, documents, currentYear),
    [scopeDepots, documents, currentYear],
  );
  const summary = documentsSummary(documents);
  const showGrid = coverage.rows.length > 1;
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  // Upload years: the grid's years plus the year in progress, newest first.
  const uploadYears = useMemo(() => {
    const from = Math.min(coverage.years[0] ?? coverage.latestYear, coverage.latestYear - 4);
    return Array.from({ length: currentYear - from + 1 }, (_, i) => currentYear - i);
  }, [coverage, currentYear]);
  const ledgerDepots = useMemo(() => {
    const ids = new Set(documents.map((d) => d.portfolioId));
    return scopeDepots.filter((d) => ids.has(d.id));
  }, [documents, scopeDepots]);

  async function refresh() {
    try {
      const lists =
        scopedPortfolioIds == null
          ? [await api.listDocuments("tax_report")]
          : await Promise.all(scopedPortfolioIds.map((id) => api.listDocuments("tax_report", id)));
      setDocuments(lists.flat().sort(byStoredAtDesc));
    } catch {
      // Keep the current list: the page still works from its server-rendered snapshot.
    }
  }

  async function handleUpload(
    file: File,
    portfolioId: string,
    taxYear: number | null,
    kind: DocumentKind,
  ) {
    try {
      const res = await api.uploadDocument(file, {
        category: "tax_report",
        kind,
        portfolioId,
        ...(taxYear == null ? {} : { taxYear }),
      });
      // The API keeps one copy per file: the same PDF again stores nothing and keeps the depot
      // and year it was filed under, so say that instead of "uploaded", and offer to file it
      // where the sheet pointed (the response carries the stored copy's depot and year).
      if (res.duplicate) {
        const known = documents.find((d) => d.id === res.id);
        // The list's own copy of the row when this scope has it, else what the API says.
        const storedDepotId = known ? known.portfolioId : res.portfolioId;
        const storedYear = known ? known.taxYear : res.taxYear;
        const placeOf = (depotId: string | null, year: number | null) =>
          [
            (depotId && depots.get(depotId)?.name) ??
              (depotId === known?.portfolioId ? known?.portfolioLabel : null),
            year ?? t("noYear"),
          ]
            .filter(Boolean)
            .join(" · ");
        const moves = storedDepotId !== portfolioId || (taxYear != null && storedYear !== taxYear);
        const message =
          storedDepotId || known
            ? t("uploadDuplicateAt", { place: placeOf(storedDepotId, storedYear) })
            : t("uploadDuplicate");
        if (moves) {
          showSaveToast({
            message,
            duration: FILE_OFFER_MS,
            action: {
              label: t("fileUnder", { place: placeOf(portfolioId, taxYear ?? storedYear) }),
              onAction: () =>
                void handleUpdate(
                  res.id,
                  { portfolioId: storedDepotId, taxYear: storedYear },
                  { portfolioId, taxYear: taxYear ?? storedYear },
                ),
            },
          });
        } else {
          toast.done(message);
        }
        return true;
      }
      toast.done(t("uploadSuccess"));
      await refresh();
      refreshFromDetail(router);
      return true;
    } catch {
      failureToast(
        t("uploadError"),
        tToast("retry"),
        () => void handleUpload(file, portfolioId, taxYear, kind),
      );
      return false;
    }
  }

  /**
   * Files a document under another depot, year and/or kind, then offers Undo (which files it
   * back where it was). `from` is the filing to restore.
   */
  async function handleUpdate(
    id: string,
    from: { portfolioId?: string | null; taxYear: number | null; kind?: DocumentKind | null },
    to: DocumentFiling,
    withUndo = true,
  ) {
    try {
      const updated = await api.updateDocument(id, {
        portfolioId: to.portfolioId ?? undefined,
        taxYear: to.taxYear,
        ...(to.kind === undefined ? {} : { kind: to.kind }),
      });
      const inScope =
        scopedPortfolioIds == null ||
        (updated.portfolioId != null && scopedPortfolioIds.includes(updated.portfolioId));
      setDocuments((prev) => {
        const rest = prev.filter((d) => d.id !== id);
        return inScope ? [...rest, updated].sort(byStoredAtDesc) : rest;
      });
      toast.saved(
        // A depot can't be cleared, so Undo only exists when the depot is restorable or untouched.
        withUndo && (from.portfolioId || to.portfolioId === undefined)
          ? () =>
              void handleUpdate(
                id,
                to,
                {
                  portfolioId: from.portfolioId ?? undefined,
                  taxYear: from.taxYear,
                  ...(from.kind == null ? {} : { kind: from.kind }),
                },
                false,
              )
          : undefined,
      );
      refreshFromDetail(router);
      return true;
    } catch {
      failureToast(
        t("updateError"),
        tToast("retry"),
        () => void handleUpdate(id, from, to, withUndo),
      );
      return false;
    }
  }

  const handleEdit = (doc: InboxDocument, filing: DocumentFiling) =>
    handleUpdate(
      doc.id,
      { portfolioId: doc.portfolioId, taxYear: doc.taxYear, kind: doc.kind },
      filing,
    );

  async function handleDelete(doc: InboxDocument) {
    try {
      await api.deleteDocument(doc.id);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      toast.done(t("deleteSuccess"));
      refreshFromDetail(router);
      return true;
    } catch {
      failureToast(t("deleteError"), tToast("retry"), () => void handleDelete(doc));
      return false;
    }
  }

  async function handleDownload(doc: InboxDocument) {
    try {
      const { url } = await api.getDocumentUrl(doc.id);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      failureToast(t("downloadError"), tToast("retry"), () => void handleDownload(doc));
    }
  }

  const overlays = (
    <>
      <DocumentDetailOverlay
        documents={documents}
        depots={depots}
        years={uploadYears}
        onDownload={handleDownload}
        onUpdate={handleEdit}
      />
      <DeleteDocumentOverlay documents={documents} depots={depots} onDelete={handleDelete} />
      <UploadDocumentOverlay
        portfolios={scopeDepots}
        depots={depots}
        years={uploadYears}
        defaultYear={coverage.latestYear}
        onUpload={handleUpload}
      />
    </>
  );

  if (documents.length === 0) {
    return (
      <>
        <EmptyState
          headingLevel={2}
          icon={FileText}
          title={t("emptyTitle")}
          description={t("emptyBody")}
          action={
            scopeDepots.length > 0 ? (
              <DocumentsUploadAction />
            ) : (
              <p className="text-body-sm text-muted-foreground">{t("noPortfolio")}</p>
            )
          }
        />
        {overlays}
      </>
    );
  }

  const latest = coverage.latestYear;
  const newest = summary.newest;
  // Depots with a report due for `latest`, in or not. None (all gold-only, or opened since) is
  // neither complete nor missing.
  const due = coverage.latestIn + coverage.latestMissing.length;

  const missingBox = (
    <BentoBox title={t("missingTitle", { year: latest })} tone="side" wrapTitle>
      {coverage.latestMissing.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">
          {t(due === 0 ? "missingNotExpected" : "missingNone", { year: latest })}
        </p>
      ) : (
        <ul className="grid" data-testid="missing-list">
          {coverage.latestMissing.map((d) => (
            <li key={d.id} className="border-t border-line first:border-t-0">
              <ReportDetailLink
                param="upload"
                value={uploadParam(d.id, latest)}
                className={cn(
                  "flex min-h-hit min-w-0 items-center justify-between gap-3 rounded-sm text-body hover:bg-muted/60",
                  FOCUS,
                )}
              >
                <DepotName name={depots.get(d.id)?.name ?? d.name} code={depots.get(d.id)?.code} />
                <span className="shrink-0 text-body-sm font-semibold uppercase tracking-label">
                  {t("cellUpload")}
                </span>
              </ReportDetailLink>
            </li>
          ))}
        </ul>
      )}
    </BentoBox>
  );

  const sourcesBox = (
    <BentoBox title={t("sourcesTitle")} tone="side" wrapTitle>
      <p className="text-body-sm text-muted-foreground">{t("sourcesBody")}</p>
    </BentoBox>
  );

  return (
    <>
      <ReportStrip
        label={t("stripLabel")}
        lead={{
          key: "documents",
          label: t("figDocuments"),
          value: summary.total,
          sub: [
            t("figDocumentsSub", { depots: summary.depots }),
            newest ? t("lastAdded", { date: df.format(new Date(newest.storedAt)) }) : null,
            summary.other > 0 ? t("figOther", { count: summary.other }) : null,
          ]
            .filter(Boolean)
            .join(" · "),
        }}
        figures={[
          {
            key: "coverage",
            label: t("figCoverage", { year: latest }),
            value: due === 0 ? "—" : t("coverageValue", { in: coverage.latestIn, total: due }),
            sub: t(due === 0 ? "coverageNotExpected" : "coverageSub"),
          },
          {
            key: "missing",
            label: t("figMissing"),
            value: due === 0 ? "—" : coverage.latestMissing.length,
            sub: t(due === 0 ? "coverageNotExpected" : "missingSub", { year: latest }),
          },
          {
            key: "sync",
            label: t("figSync"),
            value: summary.fromSync,
            sub: t("figSyncSub"),
          },
          { key: "uploaded", label: t("figUploaded"), value: summary.uploaded },
        ]}
      />

      {showGrid ? (
        <SettingsColumns
          sideTwoUp
          main={
            <ReportLeadBox title={t("coverageTitle")} description={t("coverageDesc")}>
              <CoverageGrid coverage={coverage} depots={depots} />
            </ReportLeadBox>
          }
          side={
            <>
              {missingBox}
              {sourcesBox}
            </>
          }
        />
      ) : (
        <div className="grid min-w-0 items-start gap-3 tab:grid-cols-2">
          {missingBox}
          {sourcesBox}
        </div>
      )}

      <ReportLedger id="documents" title={t("ledgerTitle")}>
        <p className="-mt-2 text-body-sm text-muted-foreground">
          {t("ledgerSummary", {
            count: summary.total,
            sync: summary.fromSync,
            uploaded: summary.uploaded,
          })}
        </p>
        <DocumentsLedgerList
          documents={documents}
          depots={depots}
          depotOrder={ledgerDepots}
          onDownload={handleDownload}
        />
      </ReportLedger>
      {overlays}
    </>
  );
}
