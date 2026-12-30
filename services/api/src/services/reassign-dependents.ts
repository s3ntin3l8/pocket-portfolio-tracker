/**
 * The rows that follow a reassigned transaction to its new depot (see `reassign.ts`).
 */
import { and, eq, inArray, isNotNull, isNull, ne, notInArray, or } from "drizzle-orm";
import { dismissedAnomalies, documents, transactionSources, transactions } from "@portfolio/db";
import type { DB } from "../db/client.js";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/**
 * Must run inside the reassign's DB transaction, after `transactions.portfolioId` was updated.
 * `moved` carries each row's source depot; `flippedImports` are the import records that moved.
 */
export async function moveDependents(
  tx: Tx,
  args: {
    moved: Array<{ id: string; portfolioId: string }>;
    toPortfolioId: string;
    flippedImports: string[];
  },
): Promise<void> {
  const { moved, toPortfolioId, flippedImports } = args;
  const movedIds = moved.map((r) => r.id);

  if (movedIds.length > 0) {
    // A receipt can be shared by several rows' sources (one PDF, many transactions). Reached
    // only that way, it stays while a row outside the target still refers to it.
    const linkedToMoved = tx
      .select({ id: transactionSources.documentId })
      .from(transactionSources)
      .where(
        and(
          inArray(transactionSources.transactionId, movedIds),
          isNotNull(transactionSources.documentId),
        ),
      );
    const linkedToStaying = tx
      .select({ id: transactionSources.documentId })
      .from(transactionSources)
      .innerJoin(transactions, eq(transactions.id, transactionSources.transactionId))
      .where(
        and(ne(transactions.portfolioId, toPortfolioId), isNotNull(transactionSources.documentId)),
      );
    const splitImports = tx
      .select({ id: transactions.importId })
      .from(transactions)
      .where(and(ne(transactions.portfolioId, toPortfolioId), isNotNull(transactions.importId)));

    await tx
      .update(documents)
      .set({ portfolioId: toPortfolioId })
      .where(
        or(
          inArray(documents.transactionId, movedIds),
          and(
            isNull(documents.transactionId),
            inArray(documents.id, linkedToMoved),
            notInArray(documents.id, linkedToStaying),
            or(isNull(documents.importId), notInArray(documents.importId, splitImports)),
          ),
        ),
      );
  }

  if (flippedImports.length > 0) {
    await tx
      .update(documents)
      .set({ portfolioId: toPortfolioId })
      .where(and(isNull(documents.transactionId), inArray(documents.importId, flippedImports)));
  }

  // Delete and re-insert rather than update: the target can already hold the same
  // (transaction, code) from an earlier move, which an update would collide with.
  for (const sourceId of new Set(moved.map((r) => r.portfolioId))) {
    const dismissals = await tx
      .delete(dismissedAnomalies)
      .where(
        and(
          eq(dismissedAnomalies.portfolioId, sourceId),
          inArray(
            dismissedAnomalies.transactionId,
            moved.filter((r) => r.portfolioId === sourceId).map((r) => r.id),
          ),
        ),
      )
      .returning();
    if (dismissals.length > 0) {
      await tx
        .insert(dismissedAnomalies)
        .values(dismissals.map((d) => ({ ...d, portfolioId: toPortfolioId })))
        .onConflictDoNothing();
    }
  }
}
