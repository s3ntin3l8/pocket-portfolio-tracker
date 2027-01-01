import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { screenshotImports } from "@portfolio/db";
import type { DuplicateMatch } from "../../services/materialize-drafts.js";
import { materializeResolvedDrafts, parseStoredDrafts } from "../../services/materialize-import.js";
import { accountMismatchVerdict } from "./helpers.js";
import { ownedPortfolio } from "../helpers.js";

const materializeBodySchema = z.object({
  portfolioId: z.string().uuid(),
  acknowledgeAccountMismatch: z.boolean().default(false),
  // Clears a duplicate-409: the user consciously chose to import the flagged duplicates.
  // A duplicate of a *pending* row still needs a per-row decision — the blanket flag never
  // clears those.
  acknowledgeDuplicates: z.boolean().default(false),
  // Per-draft dispositions for the duplicates the server reported — the same vocabulary
  // the confirm route accepts, so a conflict that cannot be cleared by the blanket flag
  // (a pending row) can still be resolved here.
  resolutions: z
    .array(
      z.object({
        draftIndex: z.number().int().nonnegative(),
        action: z.enum(["skip", "import", "enrich"]),
      }),
    )
    .default([]),
});

const accountCheckBodySchema = z.object({
  units: z.array(z.object({ importId: z.string().uuid(), portfolioId: z.string().uuid() })).max(50),
});

export function registerMaterializeRoutes(app: FastifyInstance) {
  app.post<{ Params: { importId: string } }>(
    "/imports/:importId/materialize",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const id = request.userId;
      const { portfolioId, acknowledgeAccountMismatch, acknowledgeDuplicates, resolutions } =
        materializeBodySchema.parse(request.body);

      const [imp] = await app.db
        .select()
        .from(screenshotImports)
        .where(
          and(eq(screenshotImports.id, request.params.importId), eq(screenshotImports.userId, id)),
        )
        .limit(1);
      if (!imp) return reply.code(404).send({ error: "import_not_found" });
      // Fast path only: the guard that counts is the row lock in materializeResolvedDrafts.
      if (imp.status !== "draft") {
        return reply
          .code(409)
          .send({ error: imp.status === "confirmed" ? "already_confirmed" : "not_draft" });
      }

      const parsed = (imp.parsedJson ?? {}) as {
        drafts?: unknown[];
        contracts?: unknown[];
        accountNumber?: string | null;
      };
      const contracts = Array.isArray(parsed.contracts) ? parsed.contracts : [];
      if (contracts.length > 0) {
        return reply.code(400).send({ error: "use_confirm_for_contracts" });
      }
      if (parseStoredDrafts(parsed).length === 0) {
        return reply.code(400).send({ error: "nothing_to_materialize" });
      }

      const targetPortfolio = await ownedPortfolio(app, id, portfolioId);
      if (!targetPortfolio) return reply.code(404).send({ error: "portfolio_not_found" });

      if (!acknowledgeAccountMismatch && imp.parser !== "pytr") {
        const mismatch = await accountMismatchVerdict(app, id, parsed.accountNumber, portfolioId);
        if (mismatch) {
          request.log.info(
            { importId: imp.id, kind: mismatch.kind },
            "materialize blocked: account mismatch",
          );
          return reply.code(409).send({ error: "account_mismatch", ...mismatch });
        }
      }

      const mat = await materializeResolvedDrafts(app, {
        imp,
        userId: id,
        parserTag: imp.parser ?? "csv",
        targetPortfolioId: portfolioId,
        acknowledgeDuplicates,
        resolutions,
      });
      if (mat.kind === "not_found") {
        return reply.code(404).send({ error: "import_not_found" });
      }
      if (mat.kind === "not_draft") {
        return reply.code(409).send({ error: mat.error });
      }
      if (mat.kind === "duplicate") {
        // Same 409 shape as the confirm path, so the client handles both entry points
        // identically.
        const isoDay = (v: Date | string) =>
          (v instanceof Date ? v.toISOString() : new Date(v).toISOString()).slice(0, 10);
        const describe = (entry: DuplicateMatch, pending: boolean) => {
          const d = mat.drafts[entry.draftIndex];
          return {
            draftIndex: entry.draftIndex,
            externalId: d?.externalId ?? `import:${imp.id}:${entry.draftIndex}`,
            matchedTransactionId: entry.matched.id,
            name: d?.name ?? d?.isin ?? d?.ticker ?? null,
            action: d?.action ?? null,
            quantity: d?.quantity ?? null,
            executedAt: d ? isoDay(d.executedAt) : null,
            matchedSource: entry.matched.source,
            matchedExecutedAt: isoDay(entry.matched.executedAt),
            pending,
          };
        };
        request.log.info(
          {
            importId: imp.id,
            duplicates: mat.plainDuplicates.length,
            pending: mat.pendingDuplicates.length,
          },
          "materialize blocked: cross-source duplicates",
        );
        return reply.code(409).send({
          error: "duplicate_transactions",
          count: mat.plainDuplicates.length + mat.pendingDuplicates.length,
          duplicates: [
            ...mat.plainDuplicates.map((d) => describe(d, false)),
            ...mat.pendingDuplicates.map((d) => describe(d, true)),
          ],
        });
      }
      request.log.info(
        { importId: imp.id, materialized: mat.materialized, portfolioId },
        "import materialized as drafts",
      );
      reply.code(201);
      return {
        importId: imp.id,
        materialized: true,
        portfolioId,
        materializedCount: mat.materialized,
        enrichedCount: mat.enriched,
      };
    },
  );

  app.post("/imports/account-check", { preHandler: app.authenticate }, async (request) => {
    const id = request.userId;
    const { units } = accountCheckBodySchema.parse(request.body);

    const mismatches: Array<
      { importId: string } & NonNullable<Awaited<ReturnType<typeof accountMismatchVerdict>>>
    > = [];

    for (const unit of units) {
      const [imp] = await app.db
        .select()
        .from(screenshotImports)
        .where(and(eq(screenshotImports.id, unit.importId), eq(screenshotImports.userId, id)))
        .limit(1);
      if (!imp || imp.status === "confirmed" || imp.parser === "pytr") continue;

      const parsed = (imp.parsedJson ?? {}) as { accountNumber?: string | null };
      const verdict = await accountMismatchVerdict(app, id, parsed.accountNumber, unit.portfolioId);
      if (verdict) mismatches.push({ importId: imp.id, ...verdict });
    }

    return { mismatches };
  });
}
