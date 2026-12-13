import type { FastifyInstance } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { portfolios, screenshotImports, transactionSources } from "@portfolio/db";
import type { ParsedTransaction } from "@portfolio/schema";
import { parserToTxSource, isEuParser } from "./parsers/dedup.js";
import { materializeDrafts, type DuplicateMatch } from "./materialize-drafts.js";
import {
  finalizeReceipts,
  retainDocumentForTransaction,
  getDocumentForImport,
} from "../storage/receipts.js";

/**
 * Write an import's parsed drafts into the ledger as `status: "draft"` transactions and mark the
 * import `confirmed`. Shared by `POST /imports/:importId/materialize` and `POST /imports/propose`.
 * The caller has already checked that the depot belongs to the user. A duplicate that needs a
 * decision writes nothing and leaves the import as it was.
 */
export async function materializeResolvedDrafts(
  app: FastifyInstance,
  opts: {
    imp: { id: string };
    drafts: ParsedTransaction[];
    parserTag: string;
    targetPortfolioId: string;
    acknowledgeDuplicates?: boolean;
    resolutions?: Array<{ draftIndex: number; action: "skip" | "import" | "enrich" }>;
  },
): Promise<
  | { kind: "duplicate"; plainDuplicates: DuplicateMatch[]; pendingDuplicates: DuplicateMatch[] }
  | {
      kind: "ok";
      materialized: number;
      enriched: number;
      matchedTransactionIds: string[];
    }
> {
  const { imp, drafts, parserTag, targetPortfolioId, acknowledgeDuplicates, resolutions } = opts;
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

  const res = await materializeDrafts(app, {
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
  });

  // A duplicate that needs a decision blocks the import — exactly like the confirm
  // path. The materialization path and the confirm path must agree: the same file
  // imported through either entry point has to behave the same way.
  if (res.kind === "duplicate") {
    return {
      kind: "duplicate",
      plainDuplicates: res.plainDuplicates,
      pendingDuplicates: res.pendingDuplicates,
    };
  }

  await app.db
    .update(screenshotImports)
    .set({ portfolioId: targetPortfolioId, status: "confirmed" })
    .where(eq(screenshotImports.id, imp.id));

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
