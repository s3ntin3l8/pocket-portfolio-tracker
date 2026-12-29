import type { FastifyInstance } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { portfolios, screenshotImports, transactionSources } from "@portfolio/db";
import { parsedTransactionSchema, type ParsedTransaction } from "@portfolio/schema";
import { z } from "zod";
import { parserToTxSource, isEuParser } from "./parsers/dedup.js";
import { materializeDrafts, type DuplicateMatch } from "./materialize-drafts.js";
import { getMarketData } from "./market-data.js";
import { lockDraftImport, type LockDraftImportResult } from "../routes/imports/helpers.js";
import {
  finalizeReceipts,
  retainDocumentForTransaction,
  getDocumentForImport,
} from "../storage/receipts.js";

/** The drafts stored on an import record, validated. */
export function parseStoredDrafts(parsedJson: unknown): ParsedTransaction[] {
  const stored = (parsedJson as { drafts?: unknown } | null)?.drafts;
  return z.array(parsedTransactionSchema).parse(Array.isArray(stored) ? stored : []);
}

/**
 * Write an import's parsed drafts into the ledger as `status: "draft"` transactions and mark the
 * import `confirmed`. Shared by `POST /imports/:importId/materialize` and `POST /imports/propose`.
 * The caller has already checked that the depot belongs to the user. A duplicate that needs a
 * decision writes nothing and leaves the import as it was.
 *
 * The import row lock, the draft writes and the status update share one transaction, and the
 * drafts come from the locked row, so two overlapping calls cannot both write one import.
 */
export async function materializeResolvedDrafts(
  app: FastifyInstance,
  opts: {
    imp: { id: string };
    userId: string;
    parserTag: string;
    targetPortfolioId: string;
    acknowledgeDuplicates?: boolean;
    resolutions?: Array<{ draftIndex: number; action: "skip" | "import" | "enrich" }>;
  },
): Promise<
  | Exclude<LockDraftImportResult, { kind: "ok" }>
  | {
      kind: "duplicate";
      /** The locked row's drafts, which the duplicates' `draftIndex` points into. */
      drafts: ParsedTransaction[];
      plainDuplicates: DuplicateMatch[];
      pendingDuplicates: DuplicateMatch[];
    }
  | {
      kind: "ok";
      materialized: number;
      enriched: number;
      matchedTransactionIds: string[];
    }
> {
  const { imp, userId, parserTag, targetPortfolioId, acknowledgeDuplicates, resolutions } = opts;
  const [pf] = await app.db
    .select({
      documentRetention: portfolios.documentRetention,
    })
    .from(portfolios)
    .where(eq(portfolios.id, targetPortfolioId))
    .limit(1);

  // Cash transactions are always imported — the portfolio's `cashCounted` boundary
  // decides whether they are counted and shown, both of which are read-time decisions
  // over the stored rows (see routes/imports/confirm.ts for the same reasoning).

  // Building the market-data service reads provider settings from the app-wide DB. Do it before
  // the transaction: the embedded PGlite has one connection, so that read would deadlock inside.
  await getMarketData();

  const res = await app.db.transaction(async (tx) => {
    const locked = await lockDraftImport(tx, imp.id, userId);
    if (locked.kind !== "ok") return locked;
    const drafts = parseStoredDrafts(locked.parsedJson);

    const result = await materializeDrafts(
      { db: tx, log: app.log },
      {
        drafts,
        targetPortfolioId,
        source: parserToTxSource(parserTag) as "csv" | "pdf" | "ibkr" | "screenshot" | "manual",
        importId: imp.id,
        status: "draft",
        isEu: isEuParser(parserTag),
        euWhenIsin: parserTag === "ai",
        mode: "user",
        acknowledgeDuplicates,
        resolutions,
      },
    );

    // A duplicate that needs a decision blocks the import — exactly like the confirm
    // path. The materialization path and the confirm path must agree: the same file
    // imported through either entry point has to behave the same way.
    if (result.kind === "duplicate") {
      return {
        kind: "duplicate" as const,
        drafts,
        plainDuplicates: result.plainDuplicates,
        pendingDuplicates: result.pendingDuplicates,
      };
    }

    await tx
      .update(screenshotImports)
      .set({ portfolioId: targetPortfolioId, status: "confirmed" })
      .where(eq(screenshotImports.id, imp.id));
    return result;
  });

  if (res.kind !== "ok") return res;

  const retain = pf?.documentRetention ?? false;

  if (retain && res.matchedTransactionIds.length > 0) {
    for (const matchedTransactionId of res.matchedTransactionIds) {
      try {
        await retainDocumentForTransaction(app, {
          importId: imp.id,
          transactionId: matchedTransactionId,
          portfolioId: targetPortfolioId,
        });
      } catch (err) {
        app.log.warn(
          { err, importId: imp.id, matchedTransactionId },
          "retainDocumentForTransaction failed after materialize (non-fatal)",
        );
      }
    }
  }

  try {
    await finalizeReceipts(app, {
      importId: imp.id,
      portfolioId: targetPortfolioId,
      retain,
    });
  } catch (err) {
    app.log.warn(
      { err, importId: imp.id },
      "finalizeReceipts failed after materialize (non-fatal) — import stays confirmed",
    );
  }

  if ((parserTag === "dkb-pdf" || parserTag === "tr-pdf") && retain) {
    try {
      const retainedDoc = await getDocumentForImport(app, imp.id);
      if (retainedDoc) {
        await app.db
          .update(transactionSources)
          .set({ documentId: retainedDoc.id })
          .where(
            and(eq(transactionSources.importId, imp.id), isNull(transactionSources.documentId)),
          );
      }
    } catch (err) {
      app.log.warn(
        { err, importId: imp.id },
        "materialize: failed to link PDF source rows to document (non-fatal)",
      );
    }
  }

  return {
    kind: "ok",
    materialized: res.written.length,
    enriched: res.enriched,
    matchedTransactionIds: res.matchedTransactionIds,
  };
}
