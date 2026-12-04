"use client";

import { useMemo, useRef, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { FileText, Upload, Download, Trash2 } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "sonner";
import type { InboxDocument } from "@portfolio/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import { useTableSort, type ColDef } from "@/lib/table-sort";
import { EmptyState } from "@/components/empty-state";
import { PortfolioPicker, type PickablePortfolio } from "@/components/portfolio-picker";
import { DepotOwnerLine } from "@/components/depot-code";
import {
  DepotName,
  depotCodesById,
  type CodedPortfolio,
} from "@/components/transactions-table/row-parts";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { formatBytes as formatBytesLocale } from "@/lib/utils";

const INBOX_COLS: ColDef<InboxDocument>[] = [
  { key: "document", get: (d) => d.originalFilename ?? "", type: "text" },
  { key: "year", get: (d) => d.taxYear ?? 0, type: "numeric" },
  { key: "source", get: (d) => d.source ?? "", type: "text" },
  { key: "account", get: (d) => d.portfolioLabel ?? "", type: "text" },
  { key: "size", get: (d) => d.sizeBytes ?? 0, type: "numeric" },
  { key: "date", get: (d) => d.storedAt, type: "date" },
];

/** Source badge: "pytr" (fetched from Trade Republic) vs "upload" (user-provided). */
function SourceBadge({ source }: { source: string | null }) {
  const t = useTranslations("TaxReports");
  // Where a report came from is a fact, not a gain: neutral (colour means gain or loss only).
  if (source === "pytr") return <Badge variant="default">{t("sourcePytr")}</Badge>;
  return <Badge variant="outline">{t("sourceUpload")}</Badge>;
}

const NO_CODED_PORTFOLIOS: never[] = [];

/** What the inbox knows about a depot to name it: its code, owner and country. */
type DepotInfo = {
  code?: DepotCodeValue;
  accountHolder: string | null;
  country: string | null;
};

/**
 * The depot a document belongs to, as every page names a depot (DESIGN.md "The Blocks Only
 * Rule"): its code, then its name, with owner and country on the line below. A document with no
 * portfolio reads "—"; without the full portfolio list there is no code and no owner line.
 */
function DocumentDepot({ label, depot }: { label: string | null; depot?: DepotInfo }) {
  if (!label) return <>—</>;
  return (
    <span className="grid min-w-0">
      <DepotName name={label} code={depot?.code} />
      {depot && (
        <span className="truncate text-body-sm text-muted-foreground">
          <DepotOwnerLine depot={depot} />
        </span>
      )}
    </span>
  );
}

/**
 * The tax-reports inbox list + upload — account-level documents (the annual TR tax report,
 * plus user uploads) that don't belong to any single transaction. Mirrors the visual
 * language of ImportHistory (badges, table + mobile cards) at a much smaller scope: no
 * batching/multi-select, since inbox docs are independent rows, not a parse-review flow.
 *
 * portfolioId is required on every uploaded document (see routes/documents.ts) — the same
 * rich {@link PortfolioPicker} used by new-entry-tabs.tsx picks the target, hidden when
 * there's only one portfolio (matching that component's convention).
 */
export function TaxReportsInbox({
  initialDocuments,
  portfolios,
  initialPortfolioId,
  scopedPortfolioIds = null,
  codedPortfolios = NO_CODED_PORTFOLIOS,
}: {
  initialDocuments: InboxDocument[];
  portfolios: PickablePortfolio[];
  initialPortfolioId: string;
  /**
   * Portfolios the current scope may show and upload into. `null` is the
   * all-portfolios view. A refresh asks the API per id, so a holder scope does
   * not download every portfolio's inbox and then drop rows in the browser (#1155).
   */
  scopedPortfolioIds?: string[] | null;
  /**
   * EVERY portfolio with its owner and country, not only the scope's: depot codes are assigned
   * over the full list so a depot keeps its code on every page. Empty: bare names.
   */
  codedPortfolios?: (CodedPortfolio & {
    accountHolder?: string | null;
    country?: string | null;
  })[];
}) {
  const t = useTranslations("TaxReports");
  const locale = useLocale();
  const api = useApiClient();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [documents, setDocuments] = useState(initialDocuments);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [portfolioId, setPortfolioId] = useState(initialPortfolioId);
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const depotCodes = useMemo(() => depotCodesById(codedPortfolios), [codedPortfolios]);
  const depots = useMemo(
    () =>
      new Map<string, DepotInfo>(
        codedPortfolios.map((p) => [
          p.id,
          {
            code: depotCodes.get(p.id),
            accountHolder: p.accountHolder ?? null,
            country: p.country ?? null,
          },
        ]),
      ),
    [codedPortfolios, depotCodes],
  );
  const depotOf = (doc: InboxDocument) =>
    doc.portfolioId ? depots.get(doc.portfolioId) : undefined;
  const formatBytes = (n: number | null) => (n == null ? "—" : formatBytesLocale(n, locale));
  const canUpload = Boolean(portfolioId) && !uploading;
  const { sortKey, sortDir, toggle, sort } = useTableSort<InboxDocument>(INBOX_COLS);
  const sortedDocs = useMemo(() => sort(documents), [documents, sort]);

  async function refresh() {
    try {
      if (scopedPortfolioIds == null) {
        setDocuments(await api.listDocuments("tax_report"));
        return;
      }
      const lists = await Promise.all(
        scopedPortfolioIds.map((id) => api.listDocuments("tax_report", id)),
      );
      setDocuments(
        lists
          .flat()
          .sort((a, b) => (a.storedAt < b.storedAt ? 1 : a.storedAt > b.storedAt ? -1 : 0)),
      );
    } catch {
      // Keep the current list — the page still works from its server-rendered snapshot.
    }
  }

  async function handleUpload(file: File) {
    if (!portfolioId) return;
    setUploading(true);
    try {
      await api.uploadDocument(file, { category: "tax_report", portfolioId });
      toast.success(t("uploadSuccess"));
      await refresh();
      router.refresh();
    } catch {
      toast.error(t("uploadError"));
    } finally {
      setUploading(false);
    }
  }

  async function handleDownload(doc: InboxDocument) {
    try {
      const { url } = await api.getDocumentUrl(doc.id);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      toast.error(t("downloadError"));
    }
  }

  async function handleDelete(doc: InboxDocument) {
    if (typeof window !== "undefined" && !window.confirm(t("deleteConfirm"))) return;
    setBusyId(doc.id);
    try {
      await api.deleteDocument(doc.id);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      toast.success(t("deleteSuccess"));
    } catch {
      toast.error(t("deleteError"));
    } finally {
      setBusyId(null);
    }
  }

  // Only shown with more than one portfolio (matches new-entry-tabs.tsx's convention) —
  // with exactly one, portfolioId is already set from initialPortfolioId and stays fixed.
  // A coded depot label (code, name, owner, country) is longer than a phone's column. The
  // empty state centres its action at its content's width, and the label never wraps, so the
  // trigger is capped to what fits the box at each width and truncates inside it.
  const portfolioPicker =
    portfolios.length > 1 ? (
      <PortfolioPicker
        portfolios={portfolios}
        value={portfolioId}
        onChange={setPortfolioId}
        ariaLabel={t("portfolioPicker")}
        depotCodes={depotCodes.size > 0 ? depotCodes : undefined}
        triggerClassName="h-hit min-w-0 max-w-[18rem] tab:max-w-[32rem] rounded-pill bg-transparent px-4 text-body-sm font-medium shadow-[inset_0_0_0_1px_var(--line-strong)]!"
      />
    ) : null;

  const uploadButton = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        aria-label={t("upload")}
        disabled={!canUpload}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void handleUpload(file);
        }}
      />
      <Button disabled={!canUpload} onClick={() => fileInputRef.current?.click()}>
        {uploading ? <Spinner size="sm" /> : <Upload />}
        {t("upload")}
      </Button>
      {portfolios.length === 0 && (
        <p className="text-body-sm text-muted-foreground">{t("noPortfolio")}</p>
      )}
    </>
  );

  if (documents.length === 0) {
    return (
      <div className="space-y-4">
        <EmptyState
          icon={FileText}
          title={t("emptyTitle")}
          description={t("emptyBody")}
          action={
            <div className="flex min-w-0 flex-wrap items-center justify-center gap-3">
              {portfolioPicker}
              {uploadButton}
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        {portfolioPicker}
        {uploadButton}
      </div>

      {/* Desktop table */}
      <Card className="hidden overflow-hidden lg:block">
        <Table caption={t("title")} className="[&_th]:uppercase [&_th]:tracking-label">
          <TableHeader>
            <TableRow>
              <SortableTableHead
                colKey="document"
                sortKey={sortKey}
                sortDir={sortDir}
                onToggle={toggle}
              >
                {t("colDocument")}
              </SortableTableHead>
              <SortableTableHead
                colKey="year"
                sortKey={sortKey}
                sortDir={sortDir}
                onToggle={toggle}
              >
                {t("colYear")}
              </SortableTableHead>
              <SortableTableHead
                colKey="source"
                sortKey={sortKey}
                sortDir={sortDir}
                onToggle={toggle}
              >
                {t("colSource")}
              </SortableTableHead>
              <SortableTableHead
                colKey="account"
                sortKey={sortKey}
                sortDir={sortDir}
                onToggle={toggle}
              >
                {t("colAccount")}
              </SortableTableHead>
              <SortableTableHead
                colKey="size"
                sortKey={sortKey}
                sortDir={sortDir}
                onToggle={toggle}
                align="right"
              >
                {t("colSize")}
              </SortableTableHead>
              <SortableTableHead
                colKey="date"
                sortKey={sortKey}
                sortDir={sortDir}
                onToggle={toggle}
              >
                {t("colDate")}
              </SortableTableHead>
              <TableHead className="text-right">{t("colActions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedDocs.map((doc) => (
              <TableRow key={doc.id}>
                <TableCell className="flex min-h-hit items-center gap-2 font-medium">
                  <FileText className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{doc.originalFilename ?? t("untitled")}</span>
                </TableCell>
                <TableCell>{doc.taxYear ?? "—"}</TableCell>
                <TableCell>
                  <SourceBadge source={doc.source} />
                </TableCell>
                <TableCell>
                  <DocumentDepot label={doc.portfolioLabel} depot={depotOf(doc)} />
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatBytes(doc.sizeBytes)}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {df.format(new Date(doc.storedAt))}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t("download")}
                      onClick={() => void handleDownload(doc)}
                    >
                      <Download />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t("delete")}
                      disabled={busyId === doc.id}
                      onClick={() => void handleDelete(doc)}
                    >
                      {busyId === doc.id ? <Spinner size="sm" /> : <Trash2 />}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {/* Mobile cards */}
      <Card className="divide-y divide-line overflow-hidden lg:hidden">
        {sortedDocs.map((doc) => (
          <div key={doc.id} className="flex items-center gap-3 px-3.5 py-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-tile bg-muted text-muted-foreground">
              <FileText className="size-[18px]" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-body font-medium">
                {doc.originalFilename ?? t("untitled")}
              </p>
              <p className="text-body-sm text-muted-foreground">
                {doc.taxYear ?? "—"} · {formatBytes(doc.sizeBytes)} ·{" "}
                {df.format(new Date(doc.storedAt))}
              </p>
              <div className="mt-1 flex min-w-0 items-start gap-2">
                <SourceBadge source={doc.source} />
                {doc.portfolioLabel && (
                  <DocumentDepot label={doc.portfolioLabel} depot={depotOf(doc)} />
                )}
              </div>
            </div>
            <div className="flex shrink-0 gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("download")}
                onClick={() => void handleDownload(doc)}
              >
                <Download />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("delete")}
                disabled={busyId === doc.id}
                onClick={() => void handleDelete(doc)}
              >
                {busyId === doc.id ? <Spinner size="sm" /> : <Trash2 />}
              </Button>
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}
