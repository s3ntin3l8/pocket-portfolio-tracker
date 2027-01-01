import { cache } from "react";
import type {
  InboxDocument,
  DocumentCategory,
  ImportRecord,
  ImportDetail,
  AdminUnmappedEventTypes,
  Portfolio,
} from "@portfolio/api-client";
import { documentsForPortfolios, inboxPortfolios } from "@/lib/inbox-documents";
import { classifyFailure, type DataFailure } from "@/lib/data-status";
import {
  getServerApi,
  getSelectedPortfolioId,
  listPortfoliosCached,
  resolveEffectiveScope,
} from "./_shared";

/** Portfolios the inbox may list and upload into for the current scope (#1155). */
export async function resolveInboxScope(): Promise<{
  portfolios: Portfolio[];
  portfolioIds: string[] | null;
}> {
  try {
    const portfolios = await listPortfoliosCached();
    return inboxPortfolios(portfolios, await resolveEffectiveScope(portfolios));
  } catch {
    // A scope we couldn't read must not fall open to every portfolio. An empty
    // id list is the closed scope: nothing to list, nothing to upload into.
    // That is the same shape as a scope that genuinely has no portfolios. Right
    // for #1155; a status on this result is where to tell them apart if an
    // empty inbox behind a broken API ever reads wrong.
    return { portfolios: [], portfolioIds: [] };
  }
}

export type DocumentsResult = { status: "ok"; data: InboxDocument[] } | DataFailure;

export async function loadDocuments(category?: DocumentCategory): Promise<DocumentsResult> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  try {
    const portfolioId = await getSelectedPortfolioId();
    // Portfolio scope: the inbox endpoint filters itself.
    if (portfolioId) {
      return { status: "ok", data: await api.listDocuments(category, portfolioId) };
    }

    // Holder scope: GET /documents takes one portfolioId, not a holder. The portfolio
    // list and the inbox read don't depend on each other — fetch them together, then
    // keep only the holder's portfolios. No holder scope (or a holder who doesn't
    // qualify) keeps the all-portfolios list (#1155).
    const [portfolios, docs] = await Promise.all([
      listPortfoliosCached(),
      api.listDocuments(category),
    ]);
    const { portfolioIds } = inboxPortfolios(portfolios, await resolveEffectiveScope(portfolios));
    return {
      status: "ok",
      data: portfolioIds == null ? docs : documentsForPortfolios(docs, new Set(portfolioIds)),
    };
  } catch (err) {
    return classifyFailure(err);
  }
}

export type ImportsResult = { status: "ok"; data: ImportRecord[] } | DataFailure;

/** The imports one upload batch created (`GET /imports?batchId=`), or every import. */
export async function loadImports(batchId?: string): Promise<ImportsResult> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  try {
    return { status: "ok", data: await api.listImports(batchId) };
  } catch (err) {
    return classifyFailure(err);
  }
}

/** Admin only: every user's unmapped broker events (the caller must already have passed `requireAdmin`). */
export const loadAdminUnmappedEventTypes = cache(async (): Promise<AdminUnmappedEventTypes[]> => {
  const api = await getServerApi();
  if (!api) return [];
  try {
    return await api.getAdminUnmappedEventTypes();
  } catch {
    return [];
  }
});

export type ImportResult =
  { status: "ok"; data: ImportDetail } | { status: "not_found" } | DataFailure;

/**
 * Loads one import, telling a 404 (`not_found`) apart from a transient failure (no session,
 * rate limit, API down) — the review page must only redirect away for the former.
 */
export async function loadImport(importId: string): Promise<ImportResult> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  try {
    return { status: "ok", data: await api.getImport(importId) };
  } catch (err) {
    const status = (err as { status?: unknown } | null)?.status;
    if (status === 404) return { status: "not_found" };
    return classifyFailure(err);
  }
}
