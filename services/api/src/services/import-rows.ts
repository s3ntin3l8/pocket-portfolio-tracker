import { inArray } from "drizzle-orm";
import { transactions } from "@portfolio/db";
import type { DB } from "../db/client.js";
import { CONFIRMED_TX_STATUSES } from "./import-policy.js";

/**
 * Where the ledger rows of an import stand. Once drafts are written into the ledger the import
 * record says `confirmed`, so only its rows can tell whether the user has confirmed them.
 */
export interface ImportRows {
  /** The rows that wait or count; a discarded (archived) row is left out. */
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
    const booked = list.filter((r) =>
      (CONFIRMED_TX_STATUSES as readonly string[]).includes(r.status),
    );
    const depots = new Set((drafts.length ? drafts : list).map((r) => r.portfolioId));
    out.set(importId, {
      ids: list.filter((r) => drafts.includes(r) || booked.includes(r)).map((r) => r.id),
      hasDraft: drafts.length > 0,
      hasBooked: booked.length > 0,
      portfolioId: depots.size === 1 ? [...depots][0]! : null,
    });
  }
  return out;
}

/**
 * Web path to an import's drafts: Activity once written (its drafts filter only while one still
 * waits, else the list would be empty), else the import's review page.
 */
export function draftReviewPath(
  importId: string,
  materialized: boolean,
  portfolioId: string | null,
  waiting = true,
): string {
  if (!materialized) return `/transactions/import/${importId}`;
  const scope = `/transactions?scope=${portfolioId ? `p:${portfolioId}` : "all"}`;
  return waiting ? `${scope}&status=draft` : scope;
}
