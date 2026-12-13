import { inArray } from "drizzle-orm";
import { transactions } from "@portfolio/db";
import type { DB } from "../db/client.js";
import { CONFIRMED_TX_STATUSES } from "./import-policy.js";

/**
 * Where the ledger rows of an import stand. Once drafts are written into the ledger the import
 * record says `confirmed`, so only its rows can tell whether the user has confirmed them.
 */
export interface ImportRows {
  ids: string[];
  /** A row still waits for the user's confirmation. */
  hasDraft: boolean;
  /** A row counts (confirmed, not archived). */
  hasBooked: boolean;
  /** The depot the rows are in (the waiting ones first); null when they span several. */
  portfolioId: string | null;
}

/** The rows per import id; an import without rows is absent. Pass only the caller's import ids. */
export async function loadImportRows(
  db: DB,
  importIds: string[],
): Promise<Map<string, ImportRows>> {
  const out = new Map<string, ImportRows>();
  if (importIds.length === 0) return out;
  const rows = await db
    .select({
      id: transactions.id,
      importId: transactions.importId,
      portfolioId: transactions.portfolioId,
      status: transactions.status,
    })
    .from(transactions)
    .where(inArray(transactions.importId, importIds))
    .orderBy(transactions.executedAt, transactions.id);
  const byImport = Map.groupBy(rows, (r) => r.importId!);
  for (const [importId, list] of byImport) {
    const drafts = list.filter((r) => r.status === "draft");
    const depots = new Set((drafts.length ? drafts : list).map((r) => r.portfolioId));
    out.set(importId, {
      ids: list.map((r) => r.id),
      hasDraft: drafts.length > 0,
      hasBooked: list.some((r) => (CONFIRMED_TX_STATUSES as readonly string[]).includes(r.status)),
      portfolioId: depots.size === 1 ? [...depots][0]! : null,
    });
  }
  return out;
}

/** Web path where an import's drafts are waiting: Activity once written, else its review page. */
export function draftReviewPath(
  importId: string,
  materialized: boolean,
  portfolioId: string | null,
): string {
  if (!materialized) return `/transactions/import/${importId}`;
  return `/transactions?scope=${portfolioId ? `p:${portfolioId}` : "all"}&status=draft`;
}
