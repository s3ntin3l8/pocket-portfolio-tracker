/**
 * Move transactions from one portfolio to another (issue: reassign imported transactions).
 *
 * Used by the per-transaction "Reassign…" action and the import-level "Reassign all to…"
 * action. A move is a plain `portfolioId` update, but two cases need care:
 *
 *  - **Dedup-index conflict.** The unique index `(portfolioId, source, externalId)` means a
 *    row whose economic identity already exists in the target would violate it. Those rows
 *    are pre-checked and **skipped** (reported as `skippedConflicts`), never crashed on.
 *  - **Financed-gold legs.** A `loanId`-linked leg can't be split from its loan (the loan
 *    stays in the source portfolio), so such rows are skipped (`skippedLoans`).
 *  - **Merger legs.** A merger's `corporate_actions` row is scoped to its depot and would
 *    stay behind, so such rows are skipped (`skippedMergers`).
 *
 * What moves with a transaction, in the same DB transaction (skipped rows keep theirs):
 *
 *  - **Its documents.** Deleting a depot deletes its documents, so a receipt left behind would
 *    be lost. A receipt that only reaches a moved row through a `transaction_sources` link but
 *    also belongs to a row outside the target stays put.
 *  - **Import-level documents** (no `transactionId`), when the import record itself moves; a
 *    split import keeps them.
 *  - **Its dismissed anomalies**, which are read by depot.
 *
 * Returns the rows actually moved plus the `(portfolioId, day)` pairs the caller must
 * recompute — BOTH the source and the target change on each affected day.
 */
import { and, eq, inArray, ne } from "drizzle-orm";
import { toDateKey } from "@portfolio/core";
import { screenshotImports, transactions } from "@portfolio/db";
import type { DB } from "../db/client.js";
import { isMergerLeg } from "./merger-legs.js";
import { moveDependents } from "./reassign-dependents.js";

export interface ReassignResult {
  moved: number;
  skippedConflicts: number;
  skippedLoans: number;
  skippedMergers: number;
  /** Distinct (portfolioId, day) pairs to recompute — source + target, per affected day. */
  recompute: Array<{ portfolioId: string; day: string }>;
}

/**
 * Move the selected rows of `fromPortfolioId` (or all rows of `importId`) into
 * `toPortfolioId`. Caller is responsible for ownership checks of both portfolios and for
 * enqueuing the returned recompute pairs.
 */
export async function reassignTransactions(
  db: DB,
  args:
    | { rowIds: string[]; fromPortfolioId: string; toPortfolioId: string }
    | { importId: string; toPortfolioId: string },
): Promise<ReassignResult> {
  const { toPortfolioId } = args;

  // The candidate rows + the portfolio they currently live in.
  const where =
    "importId" in args
      ? eq(transactions.importId, args.importId)
      : and(
          eq(transactions.portfolioId, args.fromPortfolioId),
          inArray(transactions.id, args.rowIds),
        );
  const rows = await db
    .select({
      id: transactions.id,
      portfolioId: transactions.portfolioId,
      importId: transactions.importId,
      source: transactions.source,
      externalId: transactions.externalId,
      executedAt: transactions.executedAt,
      loanId: transactions.loanId,
      kind: transactions.kind,
    })
    .from(transactions)
    .where(where);

  // Never move a row that's already in the target, never split a financed-gold leg, and never
  // separate a merger leg from its depot's corporate action.
  const candidates = rows.filter((r) => r.portfolioId !== toPortfolioId);
  const unlinked = candidates.filter((r) => !r.loanId);
  const skippedLoans = candidates.length - unlinked.length;
  const movable = unlinked.filter((r) => !isMergerLeg(r));
  const skippedMergers = unlinked.length - movable.length;

  // Pre-check the dedup index: an existing (source, externalId) in the target blocks the move.
  const targetExisting = await db
    .select({ source: transactions.source, externalId: transactions.externalId })
    .from(transactions)
    .where(eq(transactions.portfolioId, toPortfolioId));
  const targetKeys = new Set(
    targetExisting.filter((r) => r.externalId).map((r) => `${r.source}|${r.externalId}`),
  );
  const toMove = movable.filter(
    (r) => !(r.externalId && targetKeys.has(`${r.source}|${r.externalId}`)),
  );
  const skippedConflicts = movable.length - toMove.length;

  // Only flip the import record when no row of that import stays behind in another depot
  // (skipped conflicts/loans/mergers keep a row in the source depot, leaving the import split).
  const shouldUpdateImport =
    "importId" in args && skippedConflicts === 0 && skippedLoans === 0 && skippedMergers === 0;
  const affectedImportIds =
    "rowIds" in args
      ? [...new Set(toMove.map((r) => r.importId).filter((id): id is string => Boolean(id)))]
      : [];

  if (toMove.length > 0 || shouldUpdateImport) {
    await db.transaction(async (tx) => {
      if (toMove.length > 0) {
        await tx
          .update(transactions)
          .set({ portfolioId: toPortfolioId })
          .where(
            inArray(
              transactions.id,
              toMove.map((r) => r.id),
            ),
          );
      }
      // Import records that move with this call.
      let flippedImports: string[] = [];
      if (shouldUpdateImport) {
        flippedImports = [args.importId];
        await tx
          .update(screenshotImports)
          .set({ portfolioId: toPortfolioId })
          .where(eq(screenshotImports.id, args.importId));
      } else if (affectedImportIds.length > 0) {
        // Resync imports touched by a per-row move only when none of their rows remain elsewhere.
        const remainingElsewhere = await tx
          .selectDistinct({ importId: transactions.importId })
          .from(transactions)
          .where(
            and(
              inArray(transactions.importId, affectedImportIds),
              ne(transactions.portfolioId, toPortfolioId),
            ),
          );
        const stillSplit = new Set(remainingElsewhere.map((r) => r.importId));
        const completedImports = affectedImportIds.filter((id) => !stillSplit.has(id));
        flippedImports = completedImports;
        if (completedImports.length > 0) {
          await tx
            .update(screenshotImports)
            .set({ portfolioId: toPortfolioId })
            .where(inArray(screenshotImports.id, completedImports));
        }
      }
      const movedIds = toMove.map((r) => r.id);
      await moveDependents(tx, { movedIds, toPortfolioId, flippedImports });
    });
  }

  // Both the source and the target change on each affected day.
  const pairs = new Map<string, { portfolioId: string; day: string }>();
  for (const r of toMove) {
    const day = toDateKey(r.executedAt);
    for (const pid of [r.portfolioId, toPortfolioId]) {
      pairs.set(`${pid}|${day}`, { portfolioId: pid, day });
    }
  }

  return {
    moved: toMove.length,
    skippedConflicts,
    skippedLoans,
    skippedMergers,
    recompute: [...pairs.values()],
  };
}
