import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { documentUploadFieldsSchema } from "@portfolio/schema";
import { ownedPortfolio } from "../helpers.js";
import { sha256Hex, shortHash } from "../../services/parsers/hash.js";
import { getInboxDocument, storeInboxDocument } from "../../storage/inbox.js";
import { sniffMediaType } from "../../lib/sniff-media-type.js";
import { fieldValue } from "./helpers.js";

export async function handleUploadDocument(
  app: FastifyInstance,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const id = request.userId;

  let part;
  try {
    part = await request.file();
  } catch {
    return reply.code(400).send({ error: "no_file" });
  }
  if (!part) return reply.code(400).send({ error: "no_file" });

  let buf: Buffer;
  try {
    buf = await part.toBuffer();
  } catch (err) {
    if ((err as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE") {
      return reply.code(413).send({ error: "file_too_large", limitMb: 25 });
    }
    throw err;
  }

  if (sniffMediaType(buf) !== "application/pdf") {
    return reply.code(415).send({ error: "unsupported_media_type" });
  }
  const mimeType = "application/pdf";

  const parsedFields = documentUploadFieldsSchema.safeParse({
    category: fieldValue(part.fields.category),
    taxYear: fieldValue(part.fields.taxYear),
    portfolioId: fieldValue(part.fields.portfolioId),
    kind: fieldValue(part.fields.kind),
  });
  if (!parsedFields.success) {
    return reply.code(400).send({ error: "invalid_fields" });
  }
  const { category, taxYear, portfolioId: requestedPortfolioId } = parsedFields.data;
  const kind = category === "tax_report" ? parsedFields.data.kind : null;

  const portfolio = await ownedPortfolio(app, id, requestedPortfolioId);
  if (!portfolio) return reply.code(404).send({ error: "portfolio_not_found" });
  const portfolioId = portfolio.id;

  const result = await storeInboxDocument(app, {
    userId: id,
    portfolioId,
    category,
    kind,
    taxYear: taxYear ?? null,
    buf,
    mimeType,
    originalFilename: part.filename,
    source: "upload",
    sourceEventId: `upload:${sha256Hex(buf)}`,
    // Documents uploaded before the SHA-256 content hash.
    legacySourceEventId: `upload:${shortHash(buf.toString("base64"))}`,
  });

  if (!result.ok) {
    request.log.error({ err: result.error }, "document upload failed");
    return reply.code(500).send({ error: "upload_failed" });
  }

  request.log.info(
    { documentId: result.documentId, category, duplicate: Boolean(result.duplicate) },
    "inbox document uploaded",
  );
  reply.code(result.duplicate ? 200 : 201);
  // A duplicate keeps the depot, year and kind it was filed under, so report those (not the request's)
  // for the caller to offer re-filing it.
  const stored = result.duplicate ? await getInboxDocument(app, result.documentId) : null;
  return {
    id: result.documentId,
    duplicate: Boolean(result.duplicate),
    category,
    kind: stored ? stored.kind : kind,
    taxYear: stored ? stored.taxYear : (taxYear ?? null),
    portfolioId: stored ? stored.portfolioId : portfolioId,
  };
}
