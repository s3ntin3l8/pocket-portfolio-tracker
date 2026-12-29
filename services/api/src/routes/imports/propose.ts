import { trimTrailingSlashes } from "../../lib/trim-trailing-slashes.js";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, eq, inArray } from "drizzle-orm";
import { portfolios, transactions } from "@portfolio/db";
import {
  proposeTransactionsBodySchema,
  transferNeedsCostBasis,
  type ParsedTransaction,
} from "@portfolio/schema";
import { AI_PARSER } from "../../services/parsers/ai-parser.js";
import { assignContentExternalIds } from "../../services/parsers/hash.js";
import { draftReviewPath, loadImportRows } from "../../services/import-rows.js";
import { materializeResolvedDrafts } from "../../services/materialize-import.js";
import {
  annotateLikelyDuplicates,
  existingImport,
  insertDraftImport,
  resolveReuse,
  soleOwnedPortfolioId,
} from "./parse/helpers.js";

/** Fixed, never model-controlled: a proposal is always low-confidence until the user checks it. */
const PROPOSAL_CONFIDENCE = 0.5;

/** Stable across key order and re-proposal, so the same content is the same import. */
function proposalHash(portfolioId: string | null, drafts: ParsedTransaction[]): string {
  const canonical = drafts.map((d) =>
    JSON.stringify([
      d.action,
      d.assetClass ?? null,
      d.ticker ?? null,
      d.isin ?? null,
      d.wkn ?? null,
      d.name ?? null,
      d.quantity,
      d.unit ?? null,
      d.price,
      d.fees,
      d.total ?? null,
      d.currency,
      d.executedAt instanceof Date ? d.executedAt.toISOString() : d.executedAt,
      d.exchangeCode ?? null,
      d.description ?? null,
    ]),
  );
  return `ai:${createHash("sha256")
    .update(JSON.stringify([portfolioId, canonical]))
    .digest("hex")}`;
}

/**
 * `POST /imports/propose` — AI-assisted entry. Stores transactions a model extracted (e.g. from a
 * pasted broker email) as a *draft import*; nothing is booked. When the depot is known and there
 * is no duplicate to decide, the drafts are also written as `status: "draft"` transactions, which
 * the user confirms in Activity (the `resolve-drafts` gates apply). Otherwise the user reviews and
 * confirms the import on its review page, which applies every confirm-time gate.
 *
 * Mutating POST without `scope: "read"`, so a read-only token is refused by the auth plugin.
 */
export function registerProposeRoute(app: FastifyInstance) {
  /** Absolute review link when the web origin is configured (external AI clients need one). */
  const reviewUrl = (path: string) => {
    const base = trimTrailingSlashes(app.config.PUBLIC_WEB_URL.trim());
    return base ? { reviewUrl: `${base}${path}` } : {};
  };

  /**
   * A row with one of these content ids is already in the depot (in any status, so also a
   * discarded draft). The insert would skip it silently, so the user decides on the review page.
   */
  const hasRowWithSameId = async (targetPortfolioId: string, drafts: ParsedTransaction[]) => {
    const [row] = await app.db
      .select({ id: transactions.id })
      .from(transactions)
      .where(
        and(
          eq(transactions.portfolioId, targetPortfolioId),
          eq(transactions.source, "manual"),
          inArray(
            transactions.externalId,
            drafts.map((d) => d.externalId!),
          ),
        ),
      )
      .limit(1);
    return Boolean(row);
  };

  app.post("/imports/propose", { preHandler: app.authenticate }, async (request, reply) => {
    const userId = request.userId;
    const body = proposeTransactionsBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: body.error.issues.slice(0, 5).map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      });
    }

    let portfolioId: string | null = null;
    if (body.data.portfolioId) {
      const [own] = await app.db
        .select({ id: portfolios.id })
        .from(portfolios)
        .where(and(eq(portfolios.id, body.data.portfolioId), eq(portfolios.userId, userId)))
        .limit(1);
      if (!own) return reply.code(404).send({ error: "portfolio_not_found" });
      portfolioId = own.id;
    }

    const drafts: ParsedTransaction[] = body.data.transactions.map((t) => ({
      ...t,
      executedAt: new Date(t.executedAt),
      currency: t.currency.toUpperCase(),
      confidence: PROPOSAL_CONFIDENCE,
      ...(transferNeedsCostBasis(t) ? { attention: ["needs_cost_basis" as const] } : {}),
    }));
    const contentHash = proposalHash(portfolioId, drafts);

    const reuse = await resolveReuse(app, await existingImport(app, userId, contentHash), false);
    if (reuse) {
      // A repeat never writes: it reports where the first proposal stands now.
      const rows = (await loadImportRows(app.db, [reuse.id])).get(reuse.id);
      const waiting = reuse.status === "draft" || Boolean(rows?.hasDraft);
      const depot = rows ? rows.portfolioId : (reuse.portfolioId ?? portfolioId);
      const path = draftReviewPath(reuse.id, Boolean(rows), depot, waiting);
      return reply.code(200).send({
        importId: reuse.id,
        draftCount: body.data.transactions.length,
        alreadyExists: waiting,
        alreadyConfirmed: !waiting && Boolean(rows ? rows.hasBooked : true),
        ...(!waiting && rows && !rows.hasBooked ? { alreadyDiscarded: true as const } : {}),
        likelyDuplicates: 0,
        portfolioId: depot,
        materialized: Boolean(rows),
        transactionIds: rows?.ids ?? [],
        reviewPath: path,
        ...reviewUrl(path),
      });
    }

    assignContentExternalIds(drafts, AI_PARSER);
    const candidate = portfolioId ?? (await soleOwnedPortfolioId(app, userId));
    await annotateLikelyDuplicates(app, drafts, candidate, AI_PARSER);

    const imp = await insertDraftImport(app, {
      userId,
      portfolioId,
      parser: AI_PARSER,
      parsedJson: { drafts, errors: [] },
      contentHash,
    });

    const likelyDuplicates = drafts.filter(
      (d) => (d as { likelyDuplicate?: unknown }).likelyDuplicate,
    ).length;

    // With a known depot and nothing for the user to decide, the drafts go straight into the
    // ledger (still `status: "draft"`), so they wait in Activity like broker-sync drafts.
    if (candidate && likelyDuplicates === 0 && !(await hasRowWithSameId(candidate, drafts))) {
      try {
        await materializeResolvedDrafts(app, {
          imp,
          userId,
          parserTag: AI_PARSER,
          targetPortfolioId: candidate,
        });
      } catch (err) {
        // The import is stored: answer with its review page rather than lose the proposal.
        request.log.warn({ err, importId: imp.id }, "ai proposal could not be written as drafts");
      }
    }
    const rows = (await loadImportRows(app.db, [imp.id])).get(imp.id);
    const path = draftReviewPath(imp.id, Boolean(rows), candidate);

    request.log.info(
      { importId: imp.id, drafts: drafts.length, likelyDuplicates, written: rows?.ids.length ?? 0 },
      "ai proposal stored",
    );
    return reply.code(201).send({
      importId: imp.id,
      draftCount: drafts.length,
      alreadyExists: false,
      alreadyConfirmed: false,
      likelyDuplicates,
      portfolioId: candidate,
      materialized: Boolean(rows),
      transactionIds: rows?.ids ?? [],
      reviewPath: path,
      ...reviewUrl(path),
    });
  });
}
