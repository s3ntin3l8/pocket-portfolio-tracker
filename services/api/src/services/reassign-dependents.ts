/**
 * The rows that follow a reassigned transaction to its new depot (see `reassign.ts`).
 */
import { and, eq, inArray, isNotNull, isNull, ne, notInArray, or } from "drizzle-orm";
import { dismissedAnomalies, documents, transactionSources, transactions } from "@portfolio/db";
import type { DB } from "../db/client.js";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/**
 * Must run inside the reassign's DB transaction, after `transactions.portfolioId` was updated.
 * `flippedImports` are the import records that moved.
 */
export async function moveDependents(
  tx: Tx,
  args: {
    movedIds: string[];
    toPortfolioId: string;
    flippedImports: string[];
  },
): Promise<void> {
  const { movedIds, toPortfolioId, flippedImports } = args;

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
        and(
          ne(transactions.portfolioId, toPortfolioId),
          inArray(transactionSources.documentId, linkedToMoved),
        ),
      );
    const candidateImports = tx
      .select({ id: documents.importId })
      .from(documents)
      .where(inArray(documents.id, linkedToMoved));
    const splitImports = tx
      .select({ id: transactions.importId })
      .from(transactions)
      .where(
        and(
          ne(transactions.portfolioId, toPortfolioId),
          inArray(transactions.importId, candidateImports),
        ),
      );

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

  // Matched by transaction alone: a dismissal can sit on a depot other than the row's current one
  // (left behind by an earlier move). Delete and re-insert rather than update: two depots can
  // hold the same (transaction, code), which an update would collide on.
  if (movedIds.length > 0) {
    const dismissals = await tx
      .delete(dismissedAnomalies)
      .where(inArray(dismissedAnomalies.transactionId, movedIds))
      .returning();
    if (dismissals.length > 0) {
      await tx
        .insert(dismissedAnomalies)
        .values(dismissals.map((d) => ({ ...d, portfolioId: toPortfolioId })))
        .onConflictDoNothing();
    }
  }
}
