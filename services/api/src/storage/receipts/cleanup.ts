import type { FastifyInstance } from "fastify";
import { and, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import { documents, portfolios, transactionSources, transactions } from "@portfolio/db";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { schema } from "@portfolio/db";
import { deleteStorageObjects } from "./lifecycle.js";

type AppLike = Pick<FastifyInstance, "storage" | "db" | "log">;
type AppLikeDb = Pick<FastifyInstance, "db">;

function db(app: AppLikeDb): PostgresJsDatabase<typeof schema> {
  return app.db as PostgresJsDatabase<typeof schema>;
}

async function maybeDeleteOrphanImportReceipts(app: AppLike, importId: string): Promise<void> {
  const remaining = await db(app)
    .select({ id: transactions.id })
    .from(transactions)
    .where(eq(transactions.importId, importId))
    .limit(1);

  if (remaining.length === 0) {
    await deleteReceiptsForImport(app, importId);
    app.log.debug({ importId }, "orphan import receipts cleaned up");
  }
}

export async function deleteReceiptsForImport(app: AppLike, importId: string): Promise<void> {
  const rows = await db(app)
    .select({ id: documents.id, storageKey: documents.storageKey })
    .from(documents)
    .where(eq(documents.importId, importId));

  if (rows.length === 0) return;
  await deleteStorageObjects(app, rows, `importId=${importId}`);
  await db(app).delete(documents).where(eq(documents.importId, importId));
}

interface DepotedDocumentUsage {
  documentId: string;
  portfolioId: string;
  sortOrder: number;
  createdAt: Date;
  transactionId: string | null;
}

/**
 * A shared import receipt can still be used by transactions that live in another depot of
 * the same user (a split import that was partially reassigned, or a receipt linked through
 * transaction_sources). Deleting its current depot must move the document row to a surviving
 * user's depot before the storage object is selected for deletion — otherwise the storage
 * bytes go away while the other depot's transaction still points at the receipt.
 *
 * The target is deterministic when several surviving depots use the document: the first in
 * the user's depot order (sortOrder, createdAt, id). A document with no surviving depot
 * using it stays on the deleted depot and is deleted as before.
 */
async function rehomeDocumentsUsedByOtherDepots(app: AppLike, portfolioId: string): Promise<void> {
  const database = db(app);

  const [owner] = await database
    .select({ userId: portfolios.userId })
    .from(portfolios)
    .where(eq(portfolios.id, portfolioId))
    .limit(1);
  if (!owner) return;

  const inDeletedDepot = and(
    eq(documents.portfolioId, portfolioId),
    eq(documents.userId, owner.userId),
  );
  const targetPortfolio = and(
    ne(transactions.portfolioId, portfolioId),
    eq(portfolios.userId, owner.userId),
  );
  const selection = {
    documentId: documents.id,
    portfolioId: portfolios.id,
    sortOrder: portfolios.sortOrder,
    createdAt: portfolios.createdAt,
    transactionId: documents.transactionId,
  };

  const [byTransactionId, bySourceDocumentId, byImportTransaction, byImportSource] =
    await Promise.all([
      // Document directly attached to a transaction that has moved to another depot.
      database
        .select(selection)
        .from(documents)
        .innerJoin(transactions, eq(transactions.id, documents.transactionId))
        .innerJoin(portfolios, eq(portfolios.id, transactions.portfolioId))
        .where(and(inDeletedDepot, targetPortfolio)),
      // Shared document reached through a transaction_sources.documentId link.
      database
        .select(selection)
        .from(documents)
        .innerJoin(transactionSources, eq(transactionSources.documentId, documents.id))
        .innerJoin(transactions, eq(transactions.id, transactionSources.transactionId))
        .innerJoin(portfolios, eq(portfolios.id, transactions.portfolioId))
        .where(and(inDeletedDepot, targetPortfolio)),
      // Import-level document (no transactionId) for an import with another depot's rows.
      database
        .select(selection)
        .from(documents)
        .innerJoin(transactions, eq(transactions.importId, documents.importId))
        .innerJoin(portfolios, eq(portfolios.id, transactions.portfolioId))
        .where(
          and(
            inDeletedDepot,
            isNull(documents.transactionId),
            isNotNull(documents.importId),
            targetPortfolio,
          ),
        ),
      // Import-level document reached through a source row's importId.
      database
        .select(selection)
        .from(documents)
        .innerJoin(transactionSources, eq(transactionSources.importId, documents.importId))
        .innerJoin(transactions, eq(transactions.id, transactionSources.transactionId))
        .innerJoin(portfolios, eq(portfolios.id, transactions.portfolioId))
        .where(
          and(
            inDeletedDepot,
            isNull(documents.transactionId),
            isNotNull(documents.importId),
            targetPortfolio,
          ),
        ),
    ]);

  const best = new Map<string, DepotedDocumentUsage>();
  for (const row of [
    ...byTransactionId,
    ...bySourceDocumentId,
    ...byImportTransaction,
    ...byImportSource,
  ]) {
    const current = best.get(row.documentId);
    if (
      !current ||
      row.sortOrder < current.sortOrder ||
      (row.sortOrder === current.sortOrder &&
        (row.createdAt.getTime() < current.createdAt.getTime() ||
          (row.createdAt.getTime() === current.createdAt.getTime() &&
            row.portfolioId < current.portfolioId)))
    ) {
      best.set(row.documentId, row);
    }
  }

  // A document's transactionId can point at a transaction of the deleted depot (e.g. a
  // shared import retained with the first row's transactionId). Leaving that FK in place
  // would let the portfolio delete cascade through the transaction and still remove the
  // re-homed row, so clear it in the same update.
  const candidateTxIds = [
    ...new Set(
      [...best.values()].map((row) => row.transactionId).filter((id): id is string => id !== null),
    ),
  ];
  const doomedTxIds = new Set(
    candidateTxIds.length === 0
      ? []
      : (
          await database
            .select({ id: transactions.id })
            .from(transactions)
            .where(
              and(
                inArray(transactions.id, candidateTxIds),
                eq(transactions.portfolioId, portfolioId),
              ),
            )
        ).map((row) => row.id),
  );

  const byTarget = new Map<
    string,
    { portfolioId: string; detachTransaction: boolean; ids: string[] }
  >();
  for (const [documentId, target] of best) {
    const detachTransaction =
      target.transactionId !== null && doomedTxIds.has(target.transactionId);
    const key = `${target.portfolioId}:${detachTransaction}`;
    const group = byTarget.get(key) ?? {
      portfolioId: target.portfolioId,
      detachTransaction,
      ids: [],
    };
    group.ids.push(documentId);
    byTarget.set(key, group);
  }
  for (const group of byTarget.values()) {
    await database
      .update(documents)
      .set(
        group.detachTransaction
          ? { portfolioId: group.portfolioId, transactionId: null }
          : { portfolioId: group.portfolioId },
      )
      .where(and(inArray(documents.id, group.ids), eq(documents.portfolioId, portfolioId)));
  }
}

export async function deleteReceiptsForPortfolio(app: AppLike, portfolioId: string): Promise<void> {
  await rehomeDocumentsUsedByOtherDepots(app, portfolioId);

  const rows = await db(app)
    .select({ id: documents.id, storageKey: documents.storageKey })
    .from(documents)
    .where(eq(documents.portfolioId, portfolioId));

  if (rows.length === 0) return;
  await deleteStorageObjects(app, rows, `portfolioId=${portfolioId}`);
}

export async function deleteReceiptsForTransactions(
  app: AppLike,
  txIds: string[],
  importIds: string[],
): Promise<void> {
  if (txIds.length === 0) return;

  const txRows = await db(app)
    .select({ id: documents.id, storageKey: documents.storageKey })
    .from(documents)
    .where(inArray(documents.transactionId, txIds));
  if (txRows.length > 0) {
    await deleteStorageObjects(app, txRows, `txIds`);
    await db(app).delete(documents).where(inArray(documents.transactionId, txIds));
  }

  const uniqueImportIds = [...new Set(importIds.filter(Boolean))];
  for (const importId of uniqueImportIds) {
    await maybeDeleteOrphanImportReceipts(app, importId);
  }
}

export async function gcStagedReceipts(app: AppLike, maxAgeDays = 7): Promise<number> {
  const cutoff = new Date(Date.now() - maxAgeDays * 86_400_000);

  const staleRows = await db(app)
    .select({ id: documents.id, storageKey: documents.storageKey, storedAt: documents.storedAt })
    .from(documents)
    .where(eq(documents.status, "staged"));

  const expired = staleRows.filter((r) => r.storedAt < cutoff);
  if (expired.length === 0) return 0;

  await deleteStorageObjects(app, expired, "gc-staged");
  await db(app)
    .delete(documents)
    .where(
      inArray(
        documents.id,
        expired.map((r) => r.id),
      ),
    );
  app.log.info({ count: expired.length }, "gc: deleted expired staged receipts");
  return expired.length;
}

export async function deleteStorageObjectsByKey(
  app: Pick<FastifyInstance, "storage" | "log">,
  rows: { id: string; storageKey: string }[],
  context: string,
  options?: { strict?: boolean },
): Promise<void> {
  return deleteStorageObjects(app, rows, context, options);
}
