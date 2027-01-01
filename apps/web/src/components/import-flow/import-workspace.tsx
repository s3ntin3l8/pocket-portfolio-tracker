"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useFormatter, useTranslations } from "next-intl";
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  Copy,
  FileText,
  Image as ImageIcon,
  Sheet,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useSheetFooter } from "@/components/ui/sheet";
import { DepotCode } from "@/components/depot-code";
import { PortfolioPicker } from "@/components/portfolio-picker";
import { AddFooter, AddHeaderLine, AddSideColumn, useAddShell } from "@/components/add-flow/slots";
import { useRouter } from "@/i18n/navigation";
import { useApiClient } from "@/lib/api";
import { suppressNextHistoryBack } from "@/lib/back-to-close-stack";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { cn } from "@/lib/utils";
import { FlowReview } from "./flow-review";
import { BrokerSync, WaitingForReview, type SidePortfolio } from "./import-side";
import { useImportFlow } from "./use-import-flow";
import {
  attentionCount,
  costBasisCount,
  useImportQueue,
  type QueueFileKind,
  type QueueRow,
} from "./use-import-queue";
import type { ImportClient, ImportResult, ImportTask } from "./types";

const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp";
const ACCEPT_ALL = `.csv,text/csv,${IMAGE_ACCEPT},application/pdf`;
const ACCEPT_FILES = ".csv,text/csv,application/pdf";

const KIND_ICON = { image: ImageIcon, pdf: FileText, csv: Sheet } as const;
const KIND_KEY = { image: "kind.image", pdf: "kind.pdf", csv: "kind.csv" } as const;

/** Files a drag carries, or `null` while the browser hides them (it only counts `items`). */
function draggedFiles(e: DragEvent): number | null {
  const items = e.dataTransfer?.items;
  if (!items) return null;
  return [...items].filter((i) => i.kind === "file").length;
}

function hasFiles(e: DragEvent): boolean {
  return [...(e.dataTransfer?.types ?? [])].includes("Files");
}

/**
 * The Import body of the "+" overlay (STRUCTURE-add §C): the whole body is the drop target,
 * a screenshot can be pasted, and every file becomes a row in a queue that says truthfully
 * what happened to it. Nothing is booked here: "Review N drafts" hands the drafts to the
 * existing review (the review page for one file, the batch page for several; the inline review
 * for gold contracts, which the pages do not show, for a batch without a batch id, and for one
 * with a file that reused an earlier import, which kept that import's own batch). Earlier drafts ("Waiting for
 * review") and the broker connections ("Broker sync") sit in the side column from 1400px and
 * below the queue otherwise.
 *
 * Every row has its own depot: the batch's "New files go into" depot when the file was added, the
 * one the parse matched by its account number ("detected"), or the row's own pick, which moves
 * the draft import (`PATCH /imports/:id`). A batch of several files opens the batch review page;
 * it stays inline only for the cases above.
 */
export function ImportWorkspace({
  client,
  portfolios,
  defaultPortfolioId,
  initialFiles,
  onSubmit,
  onClose,
  onBusyChange,
}: {
  client: ImportClient;
  portfolios: SidePortfolio[];
  defaultPortfolioId: string;
  initialFiles?: File[];
  onSubmit?: (task: ImportTask) => void;
  onClose?: () => void;
  /** True while a file is being read or the drafts are being reviewed: the overlay then keeps
   *  Escape and an outside click from closing it. */
  onBusyChange?: (busy: boolean) => void;
}) {
  const t = useTranslations("Import.workspace");
  const tImport = useTranslations("Import");
  const shell = useAddShell();
  const api = useApiClient();
  const router = useRouter();
  const footerEl = useSheetFooter();

  const [selectedDepot, setTarget] = useState<string | null>(null);
  const target =
    portfolios.find((p) => p.id === selectedDepot)?.id ??
    portfolios.find((p) => p.id === defaultPortfolioId)?.id ??
    portfolios[0]?.id ??
    "";
  const targetRef = useRef(target);
  useEffect(() => {
    targetRef.current = target;
  }, [target]);

  const flow = useImportFlow({
    client,
    portfolios,
    defaultPortfolioId: target,
    onSubmit,
    onClose,
  });
  const queue = useImportQueue({
    client,
    getTargetPortfolioId: () => targetRef.current,
    updateImportPortfolio: (id, portfolioId) => api.updateImportPortfolio(id, portfolioId),
    discardImport: (id) => api.discardImport(id),
    onAdded: () => router.refresh(),
  });
  const { addFiles } = queue;

  const byId = useMemo(() => new Map(portfolios.map((p) => [p.id, p])), [portfolios]);
  const depotCodes = useMemo(() => {
    const m = new Map<string, DepotCodeValue>();
    for (const p of portfolios) if (p.depotCode) m.set(p.id, p.depotCode);
    return m;
  }, [portfolios]);
  const ownImports = useMemo(
    () => new Set(queue.rows.flatMap((r) => (r.result?.importId ? [r.result.importId] : []))),
    [queue.rows],
  );

  // Files shared into the app (`?shared=1`) join the queue once.
  const sharedTaken = useRef(false);
  useEffect(() => {
    if (!initialFiles || initialFiles.length === 0 || sharedTaken.current) return;
    sharedTaken.current = true;
    addFiles(initialFiles);
  }, [initialFiles, addFiles]);

  const reviewing = flow.step === "review";
  const busy = queue.reading > 0 || reviewing;
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  // Paste a screenshot (or any file) while the body is open.
  useEffect(() => {
    if (reviewing) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length === 0) return;
      e.preventDefault();
      addFiles(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [reviewing, addFiles]);

  // The whole body is the drop target (its padding too), not just the dropzone.
  const rootRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ count: number | null } | null>(null);
  useEffect(() => {
    if (reviewing) return;
    const root = rootRef.current;
    const zone = (root?.closest("[data-add-body]") as HTMLElement | null) ?? root;
    if (!zone) return;
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      const count = draggedFiles(e);
      setDrag((d) => (d && d.count === count ? d : { count }));
    };
    const leave = (e: DragEvent) => {
      if (!zone.contains(e.relatedTarget as Node | null)) setDrag(null);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDrag(null);
      addFiles([...(e.dataTransfer?.files ?? [])]);
    };
    zone.addEventListener("dragover", over);
    zone.addEventListener("dragleave", leave);
    zone.addEventListener("drop", drop);
    return () => {
      zone.removeEventListener("dragover", over);
      zone.removeEventListener("dragleave", leave);
      zone.removeEventListener("drop", drop);
    };
  }, [reviewing, addFiles]);

  const pickRef = useRef<HTMLInputElement>(null);
  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    addFiles(files);
  }

  /** Leave the overlay for a page: close it without its history Back (which would cancel the
   *  navigation), then navigate. */
  function leave(href: string) {
    suppressNextHistoryBack();
    shell?.close();
    router.push(href);
  }

  // A depot picked for a file that has since been deleted falls back to the batch default.
  const liveDepot = (id: string | undefined) => (id && byId.has(id) ? id : target);
  const depotFor = (result: ImportResult) => liveDepot(queue.depotOf(result.importId));

  function review() {
    const rows = queue.reviewRows;
    const only = rows.length === 1 ? rows[0]! : null;
    const hasContracts = rows.some((r) => (r.result!.contracts ?? []).length > 0);
    // Gold contracts are not shown by the review pages: they stay in the inline review.
    if (hasContracts) {
      flow.loadOutcomes(queue.outcomes(), depotFor);
      return;
    }
    // One file opens its review page; a batch opens the batch's page (read by `batchId`).
    if (only) {
      const pid = depotFor(only.result!);
      leave(
        `/transactions/import/${only.result!.importId}${pid ? `?portfolio=${encodeURIComponent(pid)}` : ""}`,
      );
      return;
    }
    // The batch page reads `batchId`: without one, or with a row that reused an earlier import
    // (it kept that import's own batch), it would miss drafts, so review inline instead.
    const batch = queue.batchId();
    if (!batch || rows.some((r) => r.result!.alreadyExists)) {
      flow.loadOutcomes(queue.outcomes(), depotFor);
      return;
    }
    leave(`/transactions/import/batch/${encodeURIComponent(batch)}`);
  }

  const line = [
    t("line.files", { count: queue.rows.length }),
    t("line.drafts", { count: queue.drafts }),
    queue.reading > 0 ? t("line.reading", { count: queue.reading }) : null,
    queue.duplicates > 0 ? t("line.duplicates", { count: queue.duplicates }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  if (reviewing) {
    return (
      <div ref={rootRef}>
        <AddHeaderLine>{line}</AddHeaderLine>
        <FlowReview flow={flow} portfolios={portfolios} />
      </div>
    );
  }

  const releaseText =
    drag?.count != null && drag.count > 0
      ? t("dropRelease", { count: drag.count })
      : tImport("dropzone.dropHere");
  const empty = queue.rows.length === 0;

  const chooseInput = (
    <input
      ref={pickRef}
      type="file"
      accept={ACCEPT_ALL}
      multiple
      className="sr-only"
      tabIndex={-1}
      aria-hidden
      aria-label={t("choose")}
      onChange={onPick}
    />
  );

  return (
    <div ref={rootRef} className="grid gap-5">
      {!empty && <AddHeaderLine>{line}</AddHeaderLine>}
      {chooseInput}

      {empty ? (
        <>
          {/* From 760px: the drop target with one button. */}
          <div
            data-drop-zone
            data-over={drag ? "" : undefined}
            className={cn(
              "hidden flex-col items-center gap-1.5 rounded-box px-5 pb-6 pt-7 text-center outline-dashed outline-[1.5px] -outline-offset-[1.5px] outline-line-strong tab:flex",
              drag && "bg-muted outline-solid outline-2 -outline-offset-2 outline-foreground",
            )}
          >
            <Upload className="mb-1 size-8" strokeWidth={1.4} aria-hidden />
            <p className="text-lg font-medium leading-7" aria-live="polite">
              {drag ? releaseText : t("dropTitle")}
            </p>
            <p className="text-body-sm text-muted-foreground">{t("pasteHint")}</p>
            <Button type="button" className="mt-3" onClick={() => pickRef.current?.click()}>
              {t("choose")}
            </Button>
          </div>
          {/* Phones: one native picker each (STRUCTURE-add §C "Phone"). */}
          <PhonePickers onFiles={addFiles} />
          <Accepted />
        </>
      ) : (
        <>
          <div
            data-drop-zone
            data-over={drag ? "" : undefined}
            className={cn(
              "flex min-h-[3.6rem] items-center gap-3 rounded-box py-1.5 pl-4 pr-1.5 outline-dashed outline-[1.5px] -outline-offset-[1.5px] outline-line-strong",
              drag && "bg-muted outline-solid outline-2 -outline-offset-2 outline-foreground",
            )}
          >
            <Upload className="size-[1.15rem] shrink-0" strokeWidth={1.6} aria-hidden />
            <span className="grid min-w-0 flex-1" aria-live="polite">
              <span className="truncate text-body font-medium">
                {drag ? releaseText : t("addMore")}
              </span>
              <span className="text-body-sm text-muted-foreground max-tab:hidden">
                {t("addMoreHint")}
              </span>
            </span>
            <Button type="button" variant="outline" onClick={() => pickRef.current?.click()}>
              {t("choose")}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-body-sm text-muted-foreground">{t("newFilesInto")}</span>
            <PortfolioPicker
              portfolios={portfolios}
              value={target}
              onChange={setTarget}
              ariaLabel={t("newFilesInto")}
              depotCodes={depotCodes.size > 0 ? depotCodes : undefined}
              triggerClassName="h-auto min-h-hit max-w-[16rem] rounded-pill bg-muted py-1.5 pl-3 pr-3 text-body-sm font-medium shadow-none"
            />
          </div>
          <ul aria-label={t("listLabel")} className="grid">
            {queue.rows.map((row) => (
              <QueueItem
                key={row.id}
                row={row}
                detected={
                  row.result?.matchedPortfolioId
                    ? byId.get(row.result.matchedPortfolioId)
                    : undefined
                }
                depot={byId.get(liveDepot(row.portfolioId))}
                depotPicker={
                  <PortfolioPicker
                    portfolios={portfolios}
                    value={liveDepot(row.portfolioId)}
                    onChange={(id) => void queue.setDepot(row.id, id)}
                    ariaLabel={t("importIntoFile", { file: row.file.name })}
                    depotCodes={depotCodes.size > 0 ? depotCodes : undefined}
                    triggerClassName="h-auto min-h-hit max-w-[16rem] rounded-pill bg-muted py-1.5 pl-3 pr-3 text-body-sm font-medium shadow-none"
                  />
                }
                onSaveReport={() => void queue.saveReport(row.id)}
                onRemove={() => queue.remove(row.id)}
                onImportAnyway={() => queue.importAnyway(row.id)}
              />
            ))}
          </ul>
        </>
      )}

      <AddSideColumn>
        <WaitingForReview portfolios={portfolios} exclude={ownImports} onOpen={leave} />
        <BrokerSync portfolios={portfolios} onOpen={leave} />
      </AddSideColumn>

      <AddFooter>
        <p className="text-body-sm text-muted-foreground max-tab:basis-full tab:mr-auto tab:max-w-[22rem]">
          {t("note")}
        </p>
      </AddFooter>
      {queue.drafts > 0 &&
        footerEl &&
        createPortal(
          <Button
            type="button"
            onClick={review}
            disabled={queue.reading > 0}
            className="max-tab:w-full"
          >
            {t("review", { count: queue.drafts })}
          </Button>,
          footerEl,
        )}
    </div>
  );
}

/** Three native pickers on phones: camera, photo library, files (STRUCTURE-add §C). One mixed
 *  input behaves differently on iOS and Android, so each opens its own. */
function PhonePickers({ onFiles }: { onFiles: (files: File[]) => void }) {
  const t = useTranslations("Import.workspace");
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    onFiles(files);
  };
  const tile = (icon: ReactNode, label: string, input: ReactNode) => (
    <label className="relative flex min-h-[4.5rem] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-box bg-muted px-1 py-2 text-center text-body font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring">
      {icon}
      <span>{label}</span>
      {input}
    </label>
  );
  const input = "absolute inset-0 cursor-pointer opacity-0";
  return (
    <div role="group" aria-labelledby="import-sources" className="grid gap-2 tab:hidden">
      <p id="import-sources" className="text-body font-medium">
        {t("sourcesHeading")}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {tile(
          <Camera className="size-6" strokeWidth={1.5} aria-hidden />,
          t("takePhoto"),
          <input
            type="file"
            accept={IMAGE_ACCEPT}
            capture="environment"
            aria-label={t("takePhotoLabel")}
            className={input}
            onChange={pick}
          />,
        )}
        {tile(
          <ImageIcon className="size-6" strokeWidth={1.5} aria-hidden />,
          t("photos"),
          <input
            type="file"
            accept={IMAGE_ACCEPT}
            multiple
            aria-label={t("photosLabel")}
            className={input}
            onChange={pick}
          />,
        )}
        {tile(
          <FileText className="size-6" strokeWidth={1.5} aria-hidden />,
          t("files"),
          <input
            type="file"
            accept={ACCEPT_FILES}
            multiple
            aria-label={t("filesLabel")}
            className={input}
            onChange={pick}
          />,
        )}
      </div>
    </div>
  );
}

// Closed keys rather than template literals, so every key is checked at compile time.
const ACCEPTED = [
  {
    key: "screenshots",
    icon: ImageIcon,
    title: "accepted.screenshots.title",
    what: "accepted.screenshots.what",
    example: "accepted.screenshots.example",
  },
  {
    key: "pdfs",
    icon: FileText,
    title: "accepted.pdfs.title",
    what: "accepted.pdfs.what",
    example: "accepted.pdfs.example",
  },
  {
    key: "csv",
    icon: Sheet,
    title: "accepted.csv.title",
    what: "accepted.csv.what",
    example: "accepted.csv.example",
  },
] as const;

/** What can be added, one example each, and which brokers have their own parser. */
function Accepted() {
  const t = useTranslations("Import.workspace");
  return (
    <div className="grid gap-3">
      <ul aria-label={t("acceptedLabel")} className="border-t border-border">
        {ACCEPTED.map(({ key, icon: Icon, title, what, example }) => (
          <li key={key} className="flex items-start gap-3 border-b border-border px-0.5 py-2.5">
            <Icon
              className="mt-0.5 size-[1.15rem] shrink-0 opacity-75"
              strokeWidth={1.6}
              aria-hidden
            />
            <span className="min-w-0">
              <span className="text-body">
                <span className="font-medium">{t(title)}</span> {t(what)}
              </span>
              <span className="block text-body-sm text-muted-foreground">{t(example)}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-body-sm text-muted-foreground">{t("parsers")}</p>
    </div>
  );
}

function StatusLine({ row }: { row: QueueRow }) {
  const t = useTranslations("Import.workspace");
  const tImport = useTranslations("Import");
  const format = useFormatter();
  const ink = "size-4 shrink-0 mt-0.5";
  let icon: ReactNode;
  let text: string;
  let why: string | null = null;
  switch (row.status) {
    case "reading":
      icon = <Spinner size="sm" className="mt-0.5 shrink-0 text-muted-foreground" />;
      text = t("status.reading");
      break;
    case "drafts": {
      const drafts = row.result!.drafts.length;
      const contracts = (row.result!.contracts ?? []).length;
      const attention = attentionCount(row);
      const costBasis = costBasisCount(row);
      icon =
        attention > 0 ? (
          <AlertTriangle className={ink} aria-hidden />
        ) : (
          <Check className={ink} aria-hidden />
        );
      text =
        drafts === 0
          ? t("status.contracts", { count: contracts })
          : attention > 0
            ? t("status.foundAttention", { count: drafts, attention })
            : t("status.found", { count: drafts });
      if (costBasis > 0) why = t("status.costBasis", { count: costBasis });
      break;
    }
    case "added":
      icon = <Check className={ink} aria-hidden />;
      text = t("status.added", { count: row.addedCount ?? 0 });
      break;
    case "report": {
      const title = row.reportTitle ?? row.file.name;
      icon = row.savedTo ? (
        <Check className={ink} aria-hidden />
      ) : (
        <FileText className={ink} aria-hidden />
      );
      text = row.savedTo ? t("status.report", { title }) : t("status.reportPending", { title });
      break;
    }
    case "duplicate": {
      icon = <Copy className={ink} aria-hidden />;
      const at = row.result?.existingImport?.createdAt;
      const when = at ? new Date(at) : null;
      text =
        when && !Number.isNaN(when.getTime())
          ? t("status.duplicateOn", { date: format.dateTime(when, { dateStyle: "medium" }) })
          : t("status.duplicate");
      break;
    }
    case "same":
      icon = <Copy className={ink} aria-hidden />;
      text = t("status.same");
      break;
    case "empty":
      icon = <AlertCircle className={ink} aria-hidden />;
      text = t("status.empty");
      break;
    case "failed":
      icon = <AlertCircle className={ink} aria-hidden />;
      text = t("status.failed");
      why =
        row.reason && tImport.has(`errors.${row.reason}`)
          ? tImport(`errors.${row.reason}`, { provider: row.provider ?? "" })
          : tImport("errors.generic");
      break;
  }
  return (
    <span
      className={cn(
        "flex items-start gap-2 text-body",
        row.status === "reading" || row.status === "duplicate"
          ? "text-muted-foreground"
          : "font-medium",
      )}
    >
      {icon}
      <span className="grid min-w-0">
        <span>{text}</span>
        {why && <span className="text-body-sm font-normal text-muted-foreground">{why}</span>}
      </span>
    </span>
  );
}

function QueueItem({
  row,
  detected,
  depot,
  depotPicker,
  onRemove,
  onImportAnyway,
  onSaveReport,
}: {
  row: QueueRow;
  /** The depot the file's account number matched, if any. */
  detected: SidePortfolio | undefined;
  /** The depot the row's drafts or document land in. */
  depot: SidePortfolio | undefined;
  depotPicker: ReactNode;
  onRemove: () => void;
  onImportAnyway: () => void;
  onSaveReport: () => void;
}) {
  const t = useTranslations("Import.workspace");
  const Icon = KIND_ICON[row.kind as QueueFileKind];
  const kind = t(KIND_KEY[row.kind]);
  const broker = row.result?.detectedBroker ?? detected?.brokerage;
  const what = broker ? t("kindBroker", { kind, broker }) : kind;
  // Only rows whose content goes into a depot: drafts, rows read straight in, a saved report.
  const showDepot =
    row.status === "reading" ||
    row.status === "drafts" ||
    row.status === "added" ||
    row.status === "report";
  // Every depot is changeable per file until it is written: a draft import, or a report that is
  // not saved yet. A file read straight in (`added`), a saved report or one still being read
  // shows its depot as a fixed chip.
  const fixed =
    row.status === "drafts" || (row.status === "report" && !row.savedTo && !row.reportSaving)
      ? undefined
      : depot;
  const depotLabel = detected
    ? detected.id === row.portfolioId
      ? t("detected")
      : null
    : row.status === "report"
      ? null
      : t("notDetected");
  return (
    <li
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-t border-border py-3 last:border-b"
      data-status={row.status}
      aria-busy={row.status === "reading" || undefined}
    >
      <span className="flex size-10 items-center justify-center rounded-tile bg-muted">
        <Icon className="size-[1.15rem]" strokeWidth={1.6} aria-hidden />
      </span>
      <span className="grid min-w-0">
        <span
          className={cn(
            "truncate text-body font-medium",
            (row.status === "duplicate" || row.status === "same") && "text-muted-foreground",
          )}
        >
          {row.file.name}
        </span>
        <span className="truncate text-body-sm text-muted-foreground">{what}</span>
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t("remove", { file: row.file.name })}
        onClick={onRemove}
        className="shrink-0"
      >
        <X className="size-[18px]" strokeWidth={2} />
      </Button>
      {showDepot && (
        <span className="col-start-2 col-end-4 flex flex-wrap items-center gap-x-3 gap-y-1">
          {fixed ? (
            <span className="inline-flex min-h-hit max-w-[16rem] items-center gap-2 rounded-pill bg-muted px-3 text-body-sm font-medium">
              {fixed.depotCode && <DepotCode code={fixed.depotCode} size="sm" />}
              <span className="truncate">
                <span className="sr-only">{t("importInto")}: </span>
                {fixed.name}
              </span>
            </span>
          ) : row.status === "reading" ? null : (
            depotPicker
          )}
          {depotLabel && row.status !== "reading" && (
            <span className="text-body-sm text-muted-foreground">{depotLabel}</span>
          )}
          {row.saveError && (
            <span role="alert" className="text-body-sm text-destructive">
              {t("saveReportError")}
            </span>
          )}
          {row.depotError && (
            <span role="alert" className="text-body-sm text-destructive">
              {t("depotError")}
            </span>
          )}
        </span>
      )}
      <span className="col-start-2 col-end-3">
        <StatusLine row={row} />
      </span>
      {row.status === "report" && !row.savedTo && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onSaveReport}
          disabled={row.reportSaving}
          className="min-h-hit"
        >
          {t("saveReport")}
        </Button>
      )}
      {row.status === "duplicate" && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onImportAnyway}
          className="min-h-hit"
        >
          {t("importAnyway")}
        </Button>
      )}
    </li>
  );
}
