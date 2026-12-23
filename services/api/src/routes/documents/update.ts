import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { eq } from "drizzle-orm";
import { portfolios } from "@portfolio/db";
import { documentUpdateSchema } from "@portfolio/schema";
import { ownedPortfolio } from "../helpers.js";
import { getInboxDocument, updateInboxDocument } from "../../storage/inbox.js";
import { renderRow } from "./list.js";

/**
 * PATCH /documents/:documentId — file a stored document under another depot, tax year and/or kind.
 * Write-scoped like every PATCH (a read-scoped token is refused by the auth gate); owner only;
 * the target depot must be one of the caller's portfolios. Tax reports only (a receipt stays
 * with its transaction); a depot can be changed but not cleared.
 */
export async function handleUpdateDocument(
  app: FastifyInstance,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const parsed = documentUpdateSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "invalid_body" });
  const { taxYear, portfolioId, kind } = parsed.data;

  const doc = await getInboxDocument(app, (request.params as { documentId: string }).documentId);
  if (!doc) return reply.code(404).send({ error: "document_not_found" });
  if (doc.userId !== request.userId) return reply.code(403).send({ error: "forbidden" });
  // Receipts belong to a transaction/import: moving one would split it from its transaction.
  if (doc.category !== "tax_report") return reply.code(404).send({ error: "document_not_found" });

  if (portfolioId && !(await ownedPortfolio(app, request.userId, portfolioId))) {
    return reply.code(404).send({ error: "portfolio_not_found" });
  }

  const updated = await updateInboxDocument(app, doc.id, { taxYear, portfolioId, kind });
  if (!updated) return reply.code(404).send({ error: "document_not_found" });
  request.log.info(
    {
      documentId: doc.id,
      taxYear: { from: doc.taxYear, to: updated.taxYear },
      portfolioId: { from: doc.portfolioId, to: updated.portfolioId },
      kind: { from: doc.kind, to: updated.kind },
    },
    "inbox document updated",
  );

  const [p] = updated.portfolioId
    ? await app.db
        .select({ id: portfolios.id, name: portfolios.name })
        .from(portfolios)
        .where(eq(portfolios.id, updated.portfolioId))
    : [];
  return renderRow(updated, new Map(p ? [[p.id, p.name]] : []));
}
