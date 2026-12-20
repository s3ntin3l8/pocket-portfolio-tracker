"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DocumentCategory } from "@portfolio/api-client";
import { classifyImportError, type ImportSkipReason } from "@/lib/import-errors";
import { announceImportChanged } from "@/lib/import-events";
import { IMPORT_CONCURRENCY } from "@/lib/promise-pool";
import {
  type ImportClient,
  type ImportResult,
  type ParseOutcome,
  fileToText,
  isCsvFile,
  newBatchId,
} from "./types";

/** What a file is, from its type and name (the parse response does not say which parser ran). */
export type QueueFileKind = "image" | "pdf" | "csv";

export function fileKind(file: File): QueueFileKind {
  if (isCsvFile(file)) return "csv";
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) return "pdf";
  return "image";
}

/**
 * Where a queued file stands (STRUCTURE-add §C, `Import.fileStatus`/`Import.skipped`):
 * - `reading`: being parsed;
 * - `drafts`: parsed into a draft import (drafts and/or gold contracts) that goes to review;
 * - `added`: a deterministic file whose account matched a depot, written straight in as
 *   draft rows (`materialized`), nothing to review here;
 * - `report`: an account-level report (a tax certificate): its depot is chosen on the row and
 *   it is saved to Documents on request (`savedTo` is set once it was);
 * - `duplicate`: the same file was imported and confirmed before (`alreadyConfirmed`);
 * - `same`: the same file as another row of this queue (the API answered with that row's
 *   import), so its drafts are reviewed once, under the other row;
 * - `empty`: read, but no transactions in it;
 * - `failed`: could not be read (`reason` says why).
 */
export type QueueStatus =
  "reading" | "drafts" | "added" | "report" | "duplicate" | "same" | "empty" | "failed";

export interface QueueRow {
  /** Local id: two files may share a name. */
  id: string;
  file: File;
  kind: QueueFileKind;
  status: QueueStatus;
  result?: ImportResult;
  reason?: ImportSkipReason;
  provider?: string;
  /** Rows written straight in (`added`). */
  addedCount?: number;
  /** The depot this file's drafts or document land in: the batch's "Import into" when the
   *  file was added, then the depot the API stored on the import, or the user's pick. */
  portfolioId?: string;
  /** The last depot change was refused: the row shows the depot it still has. */
  depotError?: boolean;
  /** The report's title (`report`). */
  reportTitle?: string;
  /** What the report is, for its Documents entry (`report`). */
  report?: { category: DocumentCategory; taxYear?: number };
  /** Saving the report failed (`report`): the row stays so it can be saved again. */
  saveError?: boolean;
  /** The report is being saved (`report`). */
  reportSaving?: boolean;
  /** The depot the report was saved into (`report`); unset while it is not saved yet. */
  savedTo?: string;
}

/** Drafts plus gold contracts a row hands to review (0 unless `drafts`). */
export function reviewCount(row: QueueRow): number {
  if (row.status !== "drafts" || !row.result) return 0;
  return row.result.drafts.length + (row.result.contracts ?? []).length;
}

/** Drafts the parser flagged for a closer look (`attention`, e.g. a transfer without its cost
 *  basis). */
export function attentionCount(row: QueueRow): number {
  return row.result?.drafts.filter((d) => (d.attention ?? []).length > 0).length ?? 0;
}

export function costBasisCount(row: QueueRow): number {
  return (
    row.result?.drafts.filter((d) => (d.attention ?? []).includes("needs_cost_basis")).length ?? 0
  );
}

/** The draft import a `drafts` row holds. */
function heldImportId(row: Partial<QueueRow>): string | null {
  return row.status === "drafts" && row.result?.importId ? row.result.importId : null;
}

export interface UseImportQueueOptions {
  client: ImportClient;
  /** The batch's "Import into" depot: the default depot of each file that is added. */
  getTargetPortfolioId: () => string;
  /** Changes a draft import's depot (`PATCH /imports/:id`). */
  updateImportPortfolio?: (importId: string, portfolioId: string) => Promise<unknown>;
  /** Discards a draft import (removing a parsed file). */
  discardImport?: (importId: string) => Promise<unknown>;
  /** Files written straight in: the caller refreshes and tells the user. */
  onAdded?: (count: number) => void;
}

let rowCounter = 0;
const nextRowId = () => `file-${++rowCounter}`;

/**
 * The import queue behind the "+" overlay's Import body: files are added any number of times
 * (drop, paste, pickers), each becomes a row and is parsed in one worker pool of
 * `IMPORT_CONCURRENCY` with one `batchId` for the whole queue, so "add more files" never
 * stacks pools against the vision model's rate limit. Every file is parsed straight away;
 * nothing is written as a transaction (drafts only, see AGENTS.md "Imports never
 * auto-commit").
 */
export function useImportQueue({
  client,
  getTargetPortfolioId,
  updateImportPortfolio,
  discardImport,
  onAdded,
}: UseImportQueueOptions) {
  const [rows, setRows] = useState<QueueRow[]>([]);
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  const batchId = useRef<string | undefined>(undefined);
  const pending = useRef<{ id: string; force: boolean; retriedFor?: string }[]>([]);
  const running = useRef(0);
  // Rows removed while their parse was still running: the result is discarded on arrival.
  const removed = useRef(new Set<string>());
  const files = useRef(new Map<string, File>());
  // The depot each file is read for and lands in (a row's own pick, else the batch default).
  const depots = useRef(new Map<string, string>());
  // Which row holds each draft import. The same bytes get the same import back from the API
  // (file-level dedup), so a second row for one file must not count, review or discard it again.
  const holders = useRef(new Map<string, string>());
  // Imports the API said existed before this queue (`alreadyExists`): never discarded here.
  const earlier = useRef(new Set<string>());
  // Imports a row of this queue has held: never "earlier", even when no row holds them now.
  const ours = useRef(new Set<string>());
  // Imports this queue discarded, with the discard request. Another row of the same bytes that
  // was still reading may come back with one of them (the API answered before the discard
  // landed): it must not adopt a deleted import.
  const discarded = useRef(new Map<string, Promise<boolean>>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The latest callbacks, read by the pool without restarting it.
  const opts = useRef({
    client,
    getTargetPortfolioId,
    updateImportPortfolio,
    discardImport,
    onAdded,
  });
  useEffect(() => {
    opts.current = { client, getTargetPortfolioId, updateImportPortfolio, discardImport, onAdded };
  });

  const patch = useCallback((id: string, next: Partial<QueueRow>) => {
    if (!mounted.current) return;
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...next } : r)));
  }, []);

  const parse = useCallback(async (id: string, force: boolean): Promise<Partial<QueueRow>> => {
    const file = files.current.get(id)!;
    const { client: c } = opts.current;
    const requested = depots.current.get(id) ?? opts.current.getTargetPortfolioId();
    try {
      const result = isCsvFile(file)
        ? await c.importCsv(
            await fileToText(file),
            file.name,
            "auto",
            force,
            batchId.current,
            requested || undefined,
          )
        : await c.importScreenshot(file, force, batchId.current, requested || undefined);
      if (result.isReport) {
        // Read only: the depot is picked on the row and the file saved to Documents on request.
        if (removed.current.has(id) || !mounted.current) return { status: "empty" };
        return {
          status: "report",
          reportTitle: result.reportTitle ?? file.name,
          report: {
            category: result.reportCategory ?? "tax_report",
            taxYear: result.reportTaxYear ?? undefined,
          },
        };
      }
      // Where the file lands: the depot the API stored (its own account match, else ours).
      const portfolioId = result.portfolioId ?? result.matchedPortfolioId ?? requested;
      if (portfolioId) depots.current.set(id, portfolioId);
      if (result.alreadyConfirmed) return { status: "duplicate", result, portfolioId };
      if (result.materialized) {
        opts.current.onAdded?.(result.materializedCount ?? 0);
        return {
          status: "added",
          addedCount: result.materializedCount ?? 0,
          result,
          portfolioId,
        };
      }
      if (result.drafts.length === 0 && (result.contracts ?? []).length === 0) {
        return { status: "empty", result, portfolioId };
      }
      return { status: "drafts", result, portfolioId };
    } catch (err) {
      const info = classifyImportError(err);
      return { status: "failed", reason: info.reason, provider: info.provider };
    }
  }, []);

  const discard = useCallback((importId: string) => {
    if (earlier.current.has(importId) || discarded.current.has(importId)) return;
    const request = opts.current.discardImport?.(importId);
    if (!request) return;
    discarded.current.set(
      importId,
      request.then(
        () => {
          announceImportChanged(importId);
          return true;
        },
        () => {
          // Not discarded after all: the import still exists and may be held again.
          discarded.current.delete(importId);
          return false;
        },
      ),
    );
  }, []);

  // The pool re-arms itself after each parse through this ref (the callback is defined below).
  const pumpRef = useRef<() => void>(() => undefined);
  const pump = useCallback(() => {
    // A closed overlay starts nothing new (what is in flight finishes as drafts, which show
    // under "Waiting for review" the next time).
    while (mounted.current && running.current < IMPORT_CONCURRENCY && pending.current.length > 0) {
      const job = pending.current.shift()!;
      if (removed.current.has(job.id)) continue;
      running.current++;
      void parse(job.id, job.force).then(async (next) => {
        const held = heldImportId(next);
        const gone = held ? discarded.current.get(held) : undefined;
        if (held && gone && held !== job.retriedFor && !removed.current.has(job.id)) {
          // The answer points at an import this queue discarded when another row of the same
          // file was removed: once that discard has landed, read the file again (without force,
          // which would discard what another surviving row of these bytes holds), so it gets a
          // live import of its own or the one another row holds now.
          await gone;
          running.current--;
          if (removed.current.has(job.id)) {
            pumpRef.current();
            return;
          }
          pending.current.unshift({ id: job.id, force: false, retriedFor: held });
          pumpRef.current();
          return;
        }
        running.current--;
        // Read again and still answered with it: the API says it exists, so it is held as usual.
        if (held && held === job.retriedFor) discarded.current.delete(held);
        // `alreadyExists` for an import a row of this queue holds, or held, is its own upload.
        if (held && next.result?.alreadyExists && !ours.current.has(held)) {
          earlier.current.add(held);
        }
        if (removed.current.has(job.id)) {
          // Removed while reading: drop what the parse created, unless another row holds it.
          if (held && !holders.current.has(held)) discard(held);
        } else if (held && holders.current.has(held) && holders.current.get(held) !== job.id) {
          patch(job.id, { ...next, status: "same" });
        } else {
          if (held) {
            holders.current.set(held, job.id);
            ours.current.add(held);
          }
          patch(job.id, next);
        }
        pumpRef.current();
      });
    }
  }, [parse, patch, discard]);
  useEffect(() => {
    pumpRef.current = pump;
  }, [pump]);

  const addFiles = useCallback(
    (list: File[]) => {
      if (list.length === 0) return;
      batchId.current ??= newBatchId();
      const defaultDepot = opts.current.getTargetPortfolioId();
      const added: QueueRow[] = list.map((file) => {
        const id = nextRowId();
        files.current.set(id, file);
        if (defaultDepot) depots.current.set(id, defaultDepot);
        return {
          id,
          file,
          kind: fileKind(file),
          status: "reading",
          portfolioId: defaultDepot || undefined,
        };
      });
      setRows((prev) => [...prev, ...added]);
      pending.current.push(...added.map((r) => ({ id: r.id, force: false })));
      pump();
    },
    [pump],
  );

  /** "Import anyway" for a file imported before: parse it again with `force`. */
  const importAnyway = useCallback(
    (id: string) => {
      patch(id, { status: "reading", result: undefined, reason: undefined });
      pending.current.push({ id, force: true });
      pump();
    },
    [patch, pump],
  );

  /** Changes one file's depot: a draft import is moved with `PATCH /imports/:id` (and keeps
   *  the old depot when that is refused); a report only remembers it until it is saved. */
  const setDepot = useCallback(
    async (id: string, portfolioId: string) => {
      const row = rowsRef.current.find((r) => r.id === id);
      if (!row || row.portfolioId === portfolioId) return;
      const before = row.portfolioId;
      const importId = heldImportId(row);
      depots.current.set(id, portfolioId);
      patch(id, { portfolioId, depotError: false });
      if (!importId) return;
      try {
        await opts.current.updateImportPortfolio?.(importId, portfolioId);
      } catch {
        // Only undo our own change: a later pick on the row stands.
        if (depots.current.get(id) !== portfolioId) return;
        if (before) depots.current.set(id, before);
        patch(id, { portfolioId: before, depotError: true });
      }
    },
    [patch],
  );

  /** Saves a report to Documents in the depot its row shows. */
  const saveReport = useCallback(
    async (id: string) => {
      const row = rowsRef.current.find((r) => r.id === id);
      const file = files.current.get(id);
      if (!row || !file || row.status !== "report" || row.savedTo || row.reportSaving) return;
      const portfolioId = depots.current.get(id) ?? opts.current.getTargetPortfolioId();
      patch(id, { reportSaving: true, saveError: false });
      try {
        await opts.current.client.uploadDocument(file, {
          category: row.report?.category ?? "tax_report",
          taxYear: row.report?.taxYear,
          portfolioId,
        });
        patch(id, { reportSaving: false, savedTo: portfolioId, portfolioId });
      } catch {
        patch(id, { reportSaving: false, saveError: true });
      }
    },
    [patch],
  );

  const remove = useCallback(
    (id: string) => {
      const row = rowsRef.current.find((r) => r.id === id);
      if (row?.status === "reading") removed.current.add(id);
      const held = row ? heldImportId(row) : null;
      if (held && holders.current.get(held) === id) {
        // Another row of the same file takes the drafts over; only the last one discards them.
        const heir = rowsRef.current.find(
          (r) => r.id !== id && r.status === "same" && r.result?.importId === held,
        );
        if (heir) {
          holders.current.set(held, heir.id);
          patch(heir.id, { status: "drafts" });
        } else {
          holders.current.delete(held);
          discard(held);
        }
      }
      setRows((prev) => prev.filter((r) => r.id !== id));
      pending.current = pending.current.filter((j) => j.id !== id);
      files.current.delete(id);
      depots.current.delete(id);
    },
    [patch, discard],
  );

  const reading = rows.filter((r) => r.status === "reading").length;
  const drafts = rows.reduce((n, r) => n + reviewCount(r), 0);
  const reviewRows = rows.filter((r) => reviewCount(r) > 0);
  const duplicates = rows.filter((r) => r.status === "duplicate").length;

  /** The reviewable rows as the inline review's outcomes. */
  const outcomes = (): Extract<ParseOutcome, { status: "ok" }>[] =>
    reviewRows.map((r) => ({
      status: "ok",
      importId: r.result!.importId,
      filename: r.file.name,
      result: r.result!,
    }));

  /** The depot a draft import's row shows (the inline review's target for it). */
  const depotOf = (importId: string) =>
    rows.find((r) => r.result?.importId === importId)?.portfolioId;

  return {
    rows,
    addFiles,
    remove,
    setDepot,
    saveReport,
    depotOf,
    /** The correlation id of this queue's uploads (`GET /imports?batchId=`). */
    batchId: () => batchId.current,
    importAnyway,
    reading,
    drafts,
    reviewRows,
    duplicates,
    outcomes,
  };
}
