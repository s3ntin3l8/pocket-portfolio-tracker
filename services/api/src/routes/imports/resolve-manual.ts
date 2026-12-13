import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { portfolios, screenshotImports, transactions } from "@portfolio/db";
import { bumpImportListVersion } from "../../lib/derivation-cache.js";
import { AI_PARSER } from "../../services/parsers/ai-parser.js";

const bodySchema = z.object({ transactionId: z.string().uuid() });

/** Thrown inside the db transaction so a lost race rolls the status flip back. */
class Conflict extends Error {}

/**
 * `POST /imports/:importId/resolve-manual` — close an assistant draft the user added through
 * the By hand form instead: the import becomes `confirmed` and the already-written transaction
 * is linked to it. Nothing is created from the draft. The link (`transactions.importId`) is what
 * keeps the import "live" (a re-proposal reports it as already confirmed instead of superseding
 * it), and it means undoing the import removes that transaction, as for any confirmed import.
 * The transaction may be in any depot of the same user; the import takes that depot, so the
 * draft card and the import history point at where the transaction is.
 *
 * Mutating POST without `scope: "read"`, so a read-only token is refused by the auth plugin.
 */
export function registerResolveManualRoute(app: FastifyInstance) {
  app.post<{ Params: { importId: string } }>(
    "/imports/:importId/resolve-manual",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const userId = request.userId;
      const [imp] = await app.db
        .select()
        .from(screenshotImports)
        .where(
          and(
            eq(screenshotImports.id, request.params.importId),
            eq(screenshotImports.userId, userId),
          ),
        )
        .limit(1);
      if (!imp) return reply.code(404).send({ error: "import_not_found" });
      if (imp.status !== "draft") {
        return reply
          .code(409)
          .send({ error: imp.status === "confirmed" ? "already_confirmed" : "not_draft" });
      }
      const parsed = (imp.parsedJson ?? {}) as { drafts?: unknown[] };
      const oneDraft = Array.isArray(parsed.drafts) && parsed.drafts.length === 1;
      if (imp.parser !== AI_PARSER || !oneDraft) {
        return reply.code(409).send({ error: "not_resolvable_by_hand" });
      }

      const { transactionId } = bodySchema.parse(request.body);
      const [row] = await app.db
        .select({
          portfolioId: transactions.portfolioId,
          importId: transactions.importId,
          source: transactions.source,
          status: transactions.status,
        })
        .from(transactions)
        .innerJoin(portfolios, eq(portfolios.id, transactions.portfolioId))
        .where(and(eq(transactions.id, transactionId), eq(portfolios.userId, userId)))
        .limit(1);
      if (!row) return reply.code(404).send({ error: "transaction_not_found" });
      // Deliberately not compared with the draft: "Edit by hand" is for correcting its fields,
      // the depot included. The import then moves to the transaction's depot (below).
      // Only a hand-entered, booked row that no import owns yet.
      if (row.importId || row.source !== "manual" || row.status !== "normal") {
        return reply.code(409).send({ error: "transaction_not_linkable" });
      }

      try {
        await app.db.transaction(async (tx) => {
          // Re-read the import row FOR UPDATE inside the transaction so a concurrent
          // confirm or resolve-manual serialises here and sees the updated status.
          const [locked] = await tx
            .select({ status: screenshotImports.status })
            .from(screenshotImports)
            .where(and(eq(screenshotImports.id, imp.id), eq(screenshotImports.userId, userId)))
            .for("update");
          if (!locked || locked.status !== "draft") {
            throw new Conflict(locked?.status === "confirmed" ? "already_confirmed" : "not_draft");
          }
          await tx
            .update(screenshotImports)
            .set({ status: "confirmed", portfolioId: row.portfolioId })
            .where(eq(screenshotImports.id, imp.id));
          const linked = await tx
            .update(transactions)
            .set({ importId: imp.id })
            .where(
              and(
                eq(transactions.id, transactionId),
                isNull(transactions.importId),
                eq(transactions.status, "normal"),
              ),
            )
            .returning({ id: transactions.id });
          if (linked.length === 0) throw new Conflict("transaction_not_linkable");
        });
      } catch (err) {
        if (err instanceof Conflict) return reply.code(409).send({ error: err.message });
        throw err;
      }

      bumpImportListVersion(userId);
      request.log.info({ importId: imp.id }, "import resolved by hand");
      return {
        importId: imp.id,
        status: "confirmed" as const,
        transactionId,
        portfolioId: row.portfolioId,
      };
    },
  );
}
