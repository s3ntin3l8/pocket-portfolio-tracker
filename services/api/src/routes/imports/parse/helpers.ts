import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, eq, inArray, ne } from "drizzle-orm";
import { loans, portfolios, screenshotImports, transactions } from "@portfolio/db";
import type { ParsedTransaction } from "@portfolio/schema";
import { parseCsv } from "../../../services/parsers/csv.js";
import { parseDkb } from "../../../services/parsers/dkb.js";
import { parseIbkr } from "../../../services/parsers/ibkr.js";
import { parseCoinbase } from "../../../services/parsers/coinbase.js";
import { parseTrCsv } from "../../../services/parsers/tr-csv.js";
import { parseFlexXml } from "../../../services/ibkr/flex-parse.js";
import { mapFlexToDrafts } from "../../../services/ibkr/mapper.js";
import type { CsvParseResult } from "../../../services/parsers/csv.js";
import { findCommittedDuplicates } from "../../../services/parsers/likely-duplicates.js";
import { classifyMatchByParser } from "../../../services/parsers/dedup.js";
import { isEnrichmentCapable, parserCarriesDocument } from "../../../services/import-policy.js";
import { normalizeAccountNumber, portfolioMatchesAccount } from "../helpers.js";
import { ownedPortfolio } from "../../helpers.js";

export const csvBodySchema = z.object({
  content: z.string().min(1),
  filename: z.string().optional(),
  format: z
    .enum(["auto", "generic", "dkb", "ibkr", "ibkr-xml", "coinbase", "tr-csv"])
    .default("auto"),
});

function parseIbkrFlex(content: string): CsvParseResult {
  try {
    const statements = parseFlexXml(content);
    if (statements.length === 0) return { drafts: [], errors: [] };
    const { drafts, errors } = mapFlexToDrafts(statements[0]!);
    const accountNumber = statements[0]?.accountId || undefined;
    return {
      drafts,
      errors: errors.map((e) => ({ line: e.line ?? 0, message: e.message })),
      accountNumber,
    };
  } catch (err) {
    return {
      drafts: [],
      errors: [{ line: 0, message: err instanceof Error ? err.message : "XML parse error" }],
    };
  }
}

/** A Map, so a lookup can only ever return a parser listed here, never a prototype member. */
export const CSV_PARSERS = new Map<string, (content: string) => CsvParseResult>([
  ["dkb", parseDkb],
  ["ibkr", parseIbkr],
  ["ibkr-xml", parseIbkrFlex],
  ["coinbase", parseCoinbase],
  ["tr-csv", parseTrCsv],
  ["generic", parseCsv],
]);

export const PARSER_TAG: Record<string, "dkb" | "csv" | "tr-csv" | "ibkr"> = {
  dkb: "dkb",
  "tr-csv": "tr-csv",
  "ibkr-xml": "ibkr",
};

/** Display names of the broker-specific parsers, by CSV format and by stored parser tag. Generic
 *  CSV and the vision providers have none. */
const BROKER_BY_FORMAT: Record<string, string> = {
  dkb: "DKB",
  ibkr: "Interactive Brokers",
  "ibkr-xml": "Interactive Brokers",
  coinbase: "Coinbase",
  "tr-csv": "Trade Republic",
};
const BROKER_BY_TAG: Record<string, string> = {
  dkb: "DKB",
  "dkb-pdf": "DKB",
  "tr-csv": "Trade Republic",
  "tr-pdf": "Trade Republic",
  ibkr: "Interactive Brokers",
};

/** Broker name for a CSV format the caller resolved (`dkb`, `coinbase`, …); null for generic. */
export function brokerForCsvFormat(format: string): string | null {
  return BROKER_BY_FORMAT[format] ?? null;
}

/** Broker name for a stored `screenshot_imports.parser` tag; null for generic CSV and vision. */
export function brokerForParserTag(tag: string | null | undefined): string | null {
  return (tag && BROKER_BY_TAG[tag]) || null;
}

/** `{ id, status, createdAt }` of the import a duplicate upload matched. */
export function existingImportSummary(imp: { id: string; status: string; createdAt: Date }) {
  return { id: imp.id, status: imp.status, createdAt: imp.createdAt };
}

export type TargetPortfolio =
  { ok: true; portfolioId: string | null } | { ok: false; status: 400 | 404; error: string };

/** Validate the optional `portfolioId` of a parse request: a uuid the caller owns. */
export async function resolveTargetPortfolio(
  app: FastifyInstance,
  userId: string,
  raw: unknown,
): Promise<TargetPortfolio> {
  if (raw === undefined || raw === null || raw === "") return { ok: true, portfolioId: null };
  const parsed = z.string().uuid().safeParse(raw);
  if (!parsed.success) return { ok: false, status: 400, error: "invalid_portfolio_id" };
  if (!(await ownedPortfolio(app, userId, parsed.data))) {
    return { ok: false, status: 404, error: "portfolio_not_found" };
  }
  return { ok: true, portfolioId: parsed.data };
}

export function portfolioIdFromQuery(query: unknown): unknown {
  return (query as { portfolioId?: unknown } | null)?.portfolioId;
}

export function isAcceptedMime(mimeType: string): boolean {
  return mimeType.startsWith("image/") || mimeType === "application/pdf";
}

export async function existingImport(
  app: FastifyInstance,
  userId: string,
  contentHash: string | string[],
) {
  const hashes = Array.isArray(contentHash) ? contentHash : [contentHash];
  const [row] = await app.db
    .select()
    .from(screenshotImports)
    .where(
      and(
        eq(screenshotImports.userId, userId),
        inArray(screenshotImports.contentHash, hashes),
        ne(screenshotImports.status, "discarded"),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function importHasLiveRecords(
  app: FastifyInstance,
  importId: string,
): Promise<boolean> {
  const [tx] = await app.db
    .select({ id: transactions.id })
    .from(transactions)
    .where(eq(transactions.importId, importId))
    .limit(1);
  if (tx) return true;
  const [loan] = await app.db
    .select({ id: loans.id })
    .from(loans)
    .where(eq(loans.importId, importId))
    .limit(1);
  return Boolean(loan);
}

export async function resolveReuse(
  app: FastifyInstance,
  existing: Awaited<ReturnType<typeof existingImport>> | null,
  force: boolean,
): Promise<Awaited<ReturnType<typeof existingImport>> | null> {
  if (!existing) return null;
  const supersede =
    force || (existing.status === "confirmed" && !(await importHasLiveRecords(app, existing.id)));
  if (!supersede) return existing;
  await app.db
    .update(screenshotImports)
    .set({ status: "discarded" })
    .where(
      existing.contentHash
        ? and(
            eq(screenshotImports.userId, existing.userId),
            eq(screenshotImports.contentHash, existing.contentHash),
            ne(screenshotImports.status, "discarded"),
          )
        : eq(screenshotImports.id, existing.id),
    );
  return null;
}

export function forceFromQuery(query: unknown): boolean {
  const f = (query as { force?: unknown } | null)?.force;
  return f === true || f === "true" || f === "1";
}

export function batchIdFromQuery(query: unknown): string | null {
  const b = (query as { batchId?: unknown } | null)?.batchId;
  return typeof b === "string" && z.string().uuid().safeParse(b).success ? b : null;
}

export async function matchAccountNumber(
  app: FastifyInstance,
  userId: string,
  detected: string | null | undefined,
): Promise<string | null> {
  if (!normalizeAccountNumber(detected)) return null;
  const rows = await app.db
    .select({ id: portfolios.id, accountNumber: portfolios.accountNumber, iban: portfolios.iban })
    .from(portfolios)
    .where(eq(portfolios.userId, userId));
  const matches = rows.filter((p) => portfolioMatchesAccount(p, detected));
  return matches.length === 1 ? (matches[0]?.id ?? null) : null;
}

export async function soleOwnedPortfolioId(
  app: FastifyInstance,
  userId: string,
): Promise<string | null> {
  const rows = await app.db
    .select({ id: portfolios.id })
    .from(portfolios)
    .where(eq(portfolios.userId, userId))
    .limit(2);
  return rows.length === 1 ? rows[0].id : null;
}

export async function annotateLikelyDuplicates(
  app: FastifyInstance,
  drafts: ParsedTransaction[],
  portfolioId: string | null,
  importParser: string,
): Promise<void> {
  if (!portfolioId || drafts.length === 0) return;

  // The annotation is advisory — the confirm gate re-classifies authoritatively. Both must
  // use the *same* rule, otherwise the review screen filters a row the confirm gate would
  // have enriched (or vice versa) and the import silently loses a trade.
  const importHasDocument = parserCarriesDocument(importParser);

  for (const { draftIndex, matched, sameRecord } of await findCommittedDuplicates(
    app.db,
    portfolioId,
    drafts,
    importParser,
  )) {
    const draft = drafts[draftIndex];
    const hasTaxComponents = draft.taxComponents && Object.keys(draft.taxComponents).length > 0;
    const draftHasEnrichment = isEnrichmentCapable({
      hasStagedDocument: importHasDocument,
      hasTaxComponents: !!hasTaxComponents,
    });
    const kind = classifyMatchByParser(importParser, matched.source ?? "csv", draftHasEnrichment);
    (drafts[draftIndex] as Record<string, unknown>).likelyDuplicate = {
      kind,
      source: matched.source,
      executedAt: matched.executedAt,
      matchedTransactionId: matched.id,
      ...(kind === "duplicate" && sameRecord ? { sameRecord: true } : {}),
    };
  }
}

/**
 * Insert a draft import row, recovering from the race where an identical `(user, contentHash)`
 * import was inserted concurrently (the unique index makes the loser's insert a no-op; it then
 * adopts the winner's row). Shared by every route that turns parsed rows into a draft import.
 */
export async function insertDraftImport(
  app: FastifyInstance,
  args: {
    userId: string;
    portfolioId: string | null;
    parser: string;
    parsedJson: unknown;
    contentHash: string;
    batchId?: string | null;
  },
) {
  const { userId, portfolioId, parser, parsedJson, contentHash, batchId } = args;
  const inserted = (
    await app.db
      .insert(screenshotImports)
      .values({
        userId,
        portfolioId,
        parser,
        parsedJson,
        contentHash,
        batchId: batchId ?? null,
        status: "draft",
      })
      .onConflictDoNothing()
      .returning()
  )[0];
  if (inserted) return inserted;

  const [existing] = await app.db
    .select()
    .from(screenshotImports)
    .where(
      and(
        eq(screenshotImports.userId, userId),
        eq(screenshotImports.contentHash, contentHash),
        ne(screenshotImports.status, "discarded"),
      ),
    )
    .limit(1);
  if (!existing) throw app.httpErrors.internalServerError("import race recovery failed");
  return existing;
}
