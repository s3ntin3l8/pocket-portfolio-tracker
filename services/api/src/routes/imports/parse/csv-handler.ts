import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { detectCsvFormat } from "../../../services/parsers/detect.js";
import { assignContentExternalIds, sha256Hex, shortHash } from "../../../services/parsers/hash.js";
import { accountMismatchVerdict } from "../helpers.js";
import { storeReceipt } from "../../../storage/receipts.js";
import {
  csvBodySchema,
  CSV_PARSERS,
  PARSER_TAG,
  existingImport,
  resolveReuse,
  forceFromQuery,
  batchIdFromQuery,
  brokerForCsvFormat,
  brokerForParserTag,
  existingImportSummary,
  portfolioIdFromQuery,
  resolveTargetPortfolio,
  matchAccountNumber,
  soleOwnedPortfolioId,
  annotateLikelyDuplicates,
  insertDraftImport,
} from "./helpers.js";

export async function handleCsvUpload(
  app: FastifyInstance,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const id = request.userId;
  const { content, filename, format } = csvBodySchema.parse(request.body);
  const force = forceFromQuery(request.query);
  const target = await resolveTargetPortfolio(app, id, portfolioIdFromQuery(request.query));
  if (!target.ok) return reply.code(target.status).send({ error: target.error });
  const requestedPortfolioId = target.portfolioId;
  const contentHash = sha256Hex(content);

  request.log.info({ requestedFormat: format, bytes: content.length }, "csv import started");

  const existing = await resolveReuse(
    app,
    // `shortHash`: files uploaded before the SHA-256 content hash.
    await existingImport(app, id, [contentHash, shortHash(content)]),
    force,
  );
  if (existing) {
    const isDraft = existing.status === "draft";
    const parsed = isDraft
      ? ((existing.parsedJson ?? {}) as {
          drafts?: unknown[];
          errors?: unknown[];
          accountNumber?: string | null;
        })
      : null;
    const matchedPortfolioId = isDraft
      ? await matchAccountNumber(app, id, parsed?.accountNumber)
      : null;
    request.log.info({ importId: existing.id, status: existing.status }, "csv import deduplicated");
    reply.code(200);
    return {
      importId: existing.id,
      drafts: isDraft && parsed && Array.isArray(parsed.drafts) ? parsed.drafts : [],
      contracts: [] as unknown[],
      errors: isDraft && parsed && Array.isArray(parsed.errors) ? parsed.errors : [],
      alreadyExists: isDraft,
      alreadyConfirmed: !isDraft,
      existingImport: existingImportSummary(existing),
      parser: existing.parser,
      detectedBroker: brokerForParserTag(existing.parser),
      portfolioId: existing.portfolioId,
      matchedPortfolioId,
      suggestedPortfolioId:
        matchedPortfolioId ?? existing.portfolioId ?? (await soleOwnedPortfolioId(app, id)),
    };
  }

  const resolved = format === "auto" ? detectCsvFormat(content) : format;
  request.log.debug({ resolved, parser: PARSER_TAG[resolved] ?? "csv" }, "csv format detected");
  const parse = CSV_PARSERS.get(resolved);
  // Unreachable: `resolved` is the body's enum value or a detected format, and each has a parser.
  if (typeof parse !== "function") return reply.code(400).send({ error: "unsupported_format" });
  const result = parse(content);
  assignContentExternalIds(result.drafts, "csv");
  for (const e of result.errors) {
    request.log.debug({ line: e.line, message: e.message }, "csv row rejected");
  }

  const detected = result.accountNumber ?? null;
  const matchedPortfolioId = await matchAccountNumber(app, id, detected);
  const storedPortfolioId = matchedPortfolioId ?? requestedPortfolioId;
  const candidate = storedPortfolioId ?? (await soleOwnedPortfolioId(app, id));
  await annotateLikelyDuplicates(app, result.drafts, candidate, PARSER_TAG[resolved] ?? "csv");
  const accountMismatch = candidate
    ? await accountMismatchVerdict(app, id, detected, candidate)
    : null;

  const imp = await insertDraftImport(app, {
    userId: id,
    portfolioId: storedPortfolioId,
    parser: PARSER_TAG[resolved] ?? "csv",
    parsedJson: result,
    contentHash,
    batchId: batchIdFromQuery(request.query),
  });

  await storeReceipt(app, {
    userId: id,
    importId: imp.id,
    buf: Buffer.from(content, "utf8"),
    mimeType: "text/csv",
    originalFilename: filename ?? null,
    source: PARSER_TAG[resolved] ?? "csv",
  });

  request.log.info(
    {
      importId: imp.id,
      drafts: result.drafts.length,
      errors: result.errors.length,
      matchedPortfolioId,
    },
    "csv parse complete",
  );
  reply.code(201);
  return {
    importId: imp.id,
    drafts: result.drafts,
    contracts: [] as unknown[],
    errors: result.errors,
    parser: imp.parser,
    detectedBroker: brokerForCsvFormat(resolved),
    portfolioId: imp.portfolioId,
    matchedPortfolioId,
    suggestedPortfolioId: candidate,
    accountMismatch,
  };
}
