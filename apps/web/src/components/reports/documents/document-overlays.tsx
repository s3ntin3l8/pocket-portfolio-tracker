"use client";

import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FileText, Download, Upload } from "lucide-react";
import type { DocumentKind, InboxDocument } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { showSaveToast } from "@/components/ui/save-toast";
import { DepotName } from "@/components/transactions-table/row-parts";
import {
  ReportDetailLink,
  ReportDetailOverlay,
  useReportDetail,
} from "@/components/reports/frame/report-detail";
import { parseUploadParam } from "@/lib/reports/documents-coverage";
import { cn, formatBytes } from "@/lib/utils";
import type { DocumentsDepot } from "./depots";
import { depotOptionLabel, sourceLabel } from "./documents-ledger";

/** The API's upload limit (`routes/documents/upload.ts`, 413 above it). */
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const NOTE = "rounded-box bg-muted px-3.5 py-3 text-body-sm text-muted-foreground";

function KeyValues({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-body">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="flex min-w-0 justify-end text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function depotNode(doc: InboxDocument, depots: Map<string, DocumentsDepot>) {
  const d = doc.portfolioId ? depots.get(doc.portfolioId) : undefined;
  const name = d?.name ?? doc.portfolioLabel;
  return name ? <DepotName name={name} code={d?.code} /> : "—";
}

/** The filing a document can be moved to: any depot of the user, a tax year or none, and a
 *  kind for a document that has one. */
export interface DocumentFiling {
  /** Omitted to leave the depot untouched (a legacy document without one). */
  portfolioId?: string;
  taxYear: number | null;
  /** Omitted to leave the kind untouched (a document without one, kind null). */
  kind?: DocumentKind;
}

/** The label key of every document kind: a new DocumentKind fails typecheck here and in
 *  the edit and upload pickers, which iterate this map. */
const KIND_LABELS = {
  annual_tax_report: "kindAnnual",
  other: "kindOther",
} satisfies Record<DocumentKind, "kindAnnual" | "kindOther">;

type KindLabelKey = (typeof KIND_LABELS)[DocumentKind];
const KIND_OPTIONS = Object.entries(KIND_LABELS) as [DocumentKind, KindLabelKey][];

/** "Annual tax report" / "Other document", the label for a document kind. */
function kindLabel(kind: DocumentKind, t: (key: KindLabelKey) => string) {
  return t(KIND_LABELS[kind]);
}

/**
 * One document's details (`?doc=<id>`): file, depot, year, kind, source, added; Edit (depot,
 * tax year and kind, saved through the shared save toast), Download and Delete.
 */
export function DocumentDetailOverlay({
  documents,
  depots,
  years,
  onDownload,
  onUpdate,
}: {
  documents: InboxDocument[];
  depots: Map<string, DocumentsDepot>;
  /** Tax years offered when editing, newest first. */
  years: number[];
  onDownload: (doc: InboxDocument) => void;
  /** Files the document under another depot, year and/or kind; resolves true when saved. */
  onUpdate: (doc: InboxDocument, filing: DocumentFiling) => Promise<boolean>;
}) {
  const t = useTranslations("TaxReports");
  const locale = useLocale();
  const { value } = useReportDetail("doc");
  const [edit, setEdit] = useState<{
    id: string;
    portfolioId: string;
    year: string;
    kind: DocumentKind | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  // A closed overlay forgets its edit, so reopening a document starts on its details.
  if (value === null && edit !== null) setEdit(null);
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const find = (id: string) => documents.find((d) => d.id === id);
  const depotName = (doc: InboxDocument) =>
    (doc.portfolioId ? depots.get(doc.portfolioId)?.name : undefined) ?? doc.portfolioLabel;

  async function save(
    doc: InboxDocument,
    e: { portfolioId: string; year: string; kind: DocumentKind | null },
  ) {
    setBusy(true);
    const filing: DocumentFiling = {
      portfolioId: e.portfolioId || undefined,
      taxYear: e.year === "none" ? null : Number(e.year),
    };
    // A document without a kind (a legacy receipt) has no picker and sends none.
    if (e.kind !== null) filing.kind = e.kind;
    const ok = await onUpdate(doc, filing);
    setBusy(false);
    if (ok) setEdit(null);
  }

  return (
    <ReportDetailOverlay
      param="doc"
      title={(id) => find(id)?.originalFilename ?? t("untitled")}
      description={(id) => {
        const doc = find(id);
        if (!doc) return null;
        return [depotName(doc), doc.taxYear ?? t("noYear")].filter(Boolean).join(" · ");
      }}
      footer={(id) => {
        const doc = find(id);
        if (!doc) return null;
        if (edit?.id === id) {
          return (
            <>
              <Button variant="outline" onClick={() => setEdit(null)}>
                {t("cancel")}
              </Button>
              <Button
                // A document with no depot can only change its year or kind: nothing otherwise.
                disabled={
                  busy ||
                  (!edit.portfolioId &&
                    !doc.portfolioId &&
                    edit.year === (doc.taxYear == null ? "none" : String(doc.taxYear)) &&
                    edit.kind === doc.kind)
                }
                onClick={() => void save(doc, edit)}
              >
                {busy && <Spinner size="sm" />}
                {t("saveFiling")}
              </Button>
            </>
          );
        }
        return (
          <>
            <Button asChild variant="outline">
              <ReportDetailLink param="delete" value={doc.id}>
                {t("delete")}
              </ReportDetailLink>
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                setEdit({
                  id: doc.id,
                  portfolioId: doc.portfolioId ?? "",
                  year: doc.taxYear == null ? "none" : String(doc.taxYear),
                  kind: doc.kind,
                })
              }
            >
              {t("edit")}
            </Button>
            <Button onClick={() => onDownload(doc)}>
              <Download aria-hidden />
              {t("download")}
            </Button>
          </>
        );
      }}
    >
      {(id) => {
        const doc = find(id);
        if (!doc) return null;
        if (edit?.id === id) {
          const options = new Set(years);
          if (doc.taxYear != null) options.add(doc.taxYear);
          const yearList = [...options].sort((a, b) => b - a);
          // The document's own depot stays listed even when it is no longer among the depots.
          const depotList = [...depots.values()];
          return (
            <>
              <label className="grid gap-1.5 text-body-sm font-medium">
                {t("kvPortfolio")}
                <Select
                  value={edit.portfolioId}
                  onChange={(ev) => setEdit({ ...edit, portfolioId: ev.target.value })}
                >
                  {edit.portfolioId === "" && (
                    <option value="" disabled>
                      {t("pickDepot")}
                    </option>
                  )}
                  {depotList.map((d) => (
                    <option key={d.id} value={d.id}>
                      {depotOptionLabel(d)}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="grid gap-1.5 text-body-sm font-medium">
                {t("kvYear")}
                <Select
                  value={edit.year}
                  onChange={(ev) => setEdit({ ...edit, year: ev.target.value })}
                >
                  {yearList.map((y) => (
                    <option key={y} value={String(y)}>
                      {y}
                    </option>
                  ))}
                  <option value="none">{t("noYear")}</option>
                </Select>
              </label>
              {doc.kind !== null && (
                <label className="grid gap-1.5 text-body-sm font-medium">
                  {t("kind")}
                  <Select
                    value={edit.kind ?? doc.kind}
                    onChange={(ev) => setEdit({ ...edit, kind: ev.target.value as DocumentKind })}
                  >
                    {KIND_OPTIONS.map(([kind, labelKey]) => (
                      <option key={kind} value={kind}>
                        {t(labelKey)}
                      </option>
                    ))}
                  </Select>
                </label>
              )}
              <p className={NOTE}>{t("editNote")}</p>
            </>
          );
        }
        const rows: [string, ReactNode][] = [
          [t("kvPortfolio"), depotNode(doc, depots)],
          [t("kvYear"), doc.taxYear ?? t("noYear")],
        ];
        if (doc.kind !== null) rows.push([t("kind"), kindLabel(doc.kind, t)]);
        rows.push(
          [t("kvSource"), doc.source === "pytr" ? t("sourceSync") : t("sourceUpload")],
          [t("kvAdded"), df.format(new Date(doc.storedAt))],
        );
        return (
          <>
            <div
              aria-hidden
              className="flex h-28 flex-col items-center justify-center gap-2 rounded-box bg-muted text-muted-foreground"
            >
              <FileText className="size-8" />
              <span className="text-body-sm">
                {t("pdfSize", {
                  size: doc.sizeBytes == null ? "—" : formatBytes(doc.sizeBytes, locale),
                })}
              </span>
            </div>
            <KeyValues rows={rows} />
            <p className={NOTE}>{t("detailNote")}</p>
          </>
        );
      }}
    </ReportDetailOverlay>
  );
}

/** The delete confirm (`?delete=<id>`), replacing `window.confirm`. */
export function DeleteDocumentOverlay({
  documents,
  depots,
  onDelete,
}: {
  documents: InboxDocument[];
  depots: Map<string, DocumentsDepot>;
  /** Deletes the document; resolves true when it is gone. */
  onDelete: (doc: InboxDocument) => Promise<boolean>;
}) {
  const t = useTranslations("TaxReports");
  const { close } = useReportDetail("delete");
  const [busy, setBusy] = useState(false);
  const find = (id: string) => documents.find((d) => d.id === id);

  async function confirm(doc: InboxDocument) {
    setBusy(true);
    const ok = await onDelete(doc);
    setBusy(false);
    if (ok) close();
  }

  return (
    <ReportDetailOverlay
      param="delete"
      title={() => t("deleteTitle")}
      description={(id) => find(id)?.originalFilename ?? t("untitled")}
      footer={(id) => {
        const doc = find(id);
        if (!doc) return null;
        return (
          <>
            <Button variant="outline" onClick={close}>
              {t("cancel")}
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void confirm(doc)}>
              {busy && <Spinner size="sm" />}
              {t("delete")}
            </Button>
          </>
        );
      }}
    >
      {(id) => {
        const doc = find(id);
        if (!doc) return null;
        return (
          <>
            <KeyValues
              rows={[
                [t("kvPortfolio"), depotNode(doc, depots)],
                [t("kvYear"), doc.taxYear ?? t("noYear")],
                [t("kvSource"), sourceLabel(doc.source, t)],
              ]}
            />
            <p className={NOTE}>
              {t("deleteNote")}
              {doc.source === "pytr" && <> {t("deleteNoteSync")}</>}
            </p>
          </>
        );
      }}
    </ReportDetailOverlay>
  );
}

const EMPTY_UPLOAD = {
  key: null,
  portfolioId: "",
  year: "",
  kind: "annual_tax_report" as const,
  file: null,
};

/**
 * The upload sheet (`?upload=1`, or `?upload=<portfolioId>~<year>` from a missing cell, which
 * presets depot and year). Picks a depot of the current scope, a tax year and a kind, then one PDF.
 */
export function UploadDocumentOverlay({
  portfolios,
  depots,
  years,
  defaultYear,
  onUpload,
}: {
  /** The scope's depots, the only ones an upload may go to (#1155). */
  portfolios: DocumentsDepot[];
  depots: Map<string, DocumentsDepot>;
  /** Tax years offered, newest first. */
  years: number[];
  defaultYear: number;
  /** Uploads the file; resolves true when the sheet may close (stored, or already in). */
  onUpload: (
    file: File,
    portfolioId: string,
    taxYear: number | null,
    kind: DocumentKind,
  ) => Promise<boolean>;
}) {
  const t = useTranslations("TaxReports");
  const { value, close } = useReportDetail("upload");
  const [form, setForm] = useState<{
    key: string | null;
    portfolioId: string;
    year: string;
    kind: DocumentKind;
    file: File | null;
  }>(EMPTY_UPLOAD);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  // A new `?upload=` value starts a fresh form with its preset (render-time reset, no effect),
  // and a closed sheet forgets its form, so reopening the same `?upload=1` starts empty.
  if (value === null && form.key !== null) {
    setForm(EMPTY_UPLOAD);
  }
  if (value !== null && value !== form.key) {
    const preset = parseUploadParam(value);
    // A preset depot outside the scope (a link copied before the scope changed) is dropped, not
    // swapped for another depot: the user picks. With no preset, the first depot is the default.
    const portfolioId = preset.portfolioId
      ? portfolios.some((p) => p.id === preset.portfolioId)
        ? preset.portfolioId
        : ""
      : (portfolios[0]?.id ?? "");
    setForm({
      key: value,
      portfolioId,
      year: String(preset.year ?? defaultYear),
      kind: "annual_tax_report",
      file: null,
    });
  }

  // What the sheet promises ("PDF only, up to 25 MB") is checked here, before the API refuses it.
  const fileProblem = !form.file
    ? null
    : form.file.type !== "application/pdf"
      ? t("fileNotPdf")
      : form.file.size > MAX_UPLOAD_BYTES
        ? t("fileTooLarge")
        : null;
  const canUpload = Boolean(form.file && form.portfolioId) && !fileProblem && !busy;

  async function submit() {
    if (!form.file || !form.portfolioId) return;
    setBusy(true);
    const ok = await onUpload(
      form.file,
      form.portfolioId,
      form.year === "none" ? null : Number(form.year),
      form.kind,
    );
    setBusy(false);
    if (ok) close();
  }

  const pickFile = (file: File | undefined) => {
    if (file) setForm((f) => ({ ...f, file }));
  };

  const yearOptions =
    years.includes(Number(form.year)) || form.year === "none"
      ? years
      : [...years, Number(form.year)].sort((a, b) => b - a);

  return (
    <ReportDetailOverlay
      param="upload"
      title={() => t("uploadTitle")}
      description={() => t("uploadSub")}
      footer={() => (
        <>
          <Button variant="outline" onClick={close}>
            {t("cancel")}
          </Button>
          <Button disabled={!canUpload} onClick={() => void submit()}>
            {busy ? <Spinner size="sm" /> : <Upload aria-hidden />}
            {t("upload")}
          </Button>
        </>
      )}
    >
      {() =>
        portfolios.length === 0 ? (
          <p className={NOTE}>{t("noPortfolio")}</p>
        ) : (
          <>
            <label className="grid gap-1.5 text-body-sm font-medium">
              {t("kvPortfolio")}
              <Select
                value={form.portfolioId}
                onChange={(e) => setForm((f) => ({ ...f, portfolioId: e.target.value }))}
              >
                {form.portfolioId === "" && (
                  <option value="" disabled>
                    {t("pickDepot")}
                  </option>
                )}
                {portfolios.map((p) => (
                  <option key={p.id} value={p.id}>
                    {depotOptionLabel(depots.get(p.id) ?? p)}
                  </option>
                ))}
              </Select>
            </label>
            <label className="grid gap-1.5 text-body-sm font-medium">
              {t("kvYear")}
              <Select
                value={form.year}
                onChange={(e) => setForm((f) => ({ ...f, year: e.target.value }))}
              >
                {yearOptions.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
                <option value="none">{t("noYear")}</option>
              </Select>
            </label>
            <label className="grid gap-1.5 text-body-sm font-medium">
              {t("kind")}
              <Select
                value={form.kind}
                onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as DocumentKind }))}
              >
                {KIND_OPTIONS.map(([kind, labelKey]) => (
                  <option key={kind} value={kind}>
                    {t(labelKey)}
                  </option>
                ))}
              </Select>
            </label>
            <label
              data-testid="upload-drop"
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                pickFile(e.dataTransfer.files?.[0]);
              }}
              className={cn(
                "flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1 rounded-box border border-dashed border-line-strong px-4 py-4 text-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring",
                dragging && "bg-muted",
              )}
            >
              <FileText aria-hidden className="size-6 text-muted-foreground" />
              <span className="font-medium">{t("choose")}</span>
              <span className="text-body-sm text-muted-foreground">
                {form.file ? t("chosen", { name: form.file.name }) : t("chooseHint")}
              </span>
              {fileProblem && (
                <span role="alert" className="text-body-sm font-medium text-foreground">
                  {fileProblem}
                </span>
              )}
              <input
                type="file"
                accept="application/pdf"
                className="sr-only"
                aria-label={t("choose")}
                onChange={(e) => {
                  pickFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <p className={NOTE}>{t("uploadNote")}</p>
          </>
        )
      }
    </ReportDetailOverlay>
  );
}

/** A failure toast with Retry, in the one toast's look (the save rule, 5e). */
export function failureToast(message: string, retryLabel: string, retry: () => void) {
  showSaveToast({ message, tone: "failure", action: { label: retryLabel, onAction: retry } });
}
