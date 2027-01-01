import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { and, eq, inArray, lte, or } from "drizzle-orm";
import {
  instruments,
  transactions,
  trResolvedEvents,
  dismissedAnomalies,
  dismissedPortfolioAnomalies,
} from "@portfolio/db";
import { transactionInputSchema } from "@portfolio/schema";
import { toDateKey } from "@portfolio/core";
import { enqueueRecompute } from "../../services/scheduler.js";
import { confirmDraftRows } from "../../services/confirm-drafts.js";
import { bumpImportListVersion } from "../../lib/derivation-cache.js";
import { isUniqueViolation } from "../../lib/db-errors.js";
import { reassignTransactions } from "../../services/reassign.js";
import { mergeTransactions, previewMerge, MergeBlockedError } from "../../services/merge.js";
import { deleteReceiptsForTransactions } from "../../storage/receipts.js";
import { isMergerLeg, onMergerLegsDeleted } from "../../services/merger-legs.js";
import { ownedPortfolio } from "../helpers.js";
import {
  LoanActionError,
  isAutoBookedLeg,
  onLoanLegsDeleted,
  validateLoanLink,
} from "../../services/loan-actions.js";
import type { PortfolioParams } from "./shared.js";
import { bulkDeleteSchema, computePortfolioAnomalies } from "./shared.js";

/** Run a loan-linking write; an invalid link or a duplicate (source, externalId) is the
 *  caller's input, not a 500. */
async function withLoanErrors<T>(reply: FastifyReply, fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof LoanActionError) return reply.code(err.status).send({ error: err.code });
    if (isUniqueViolation(err)) return reply.code(409).send({ error: "transaction_exists" });
    throw err;
  }
}

/** True when `instrumentId` is set but names no instruments row (the FK would otherwise 500). */
async function instrumentMissing(
  app: FastifyInstance,
  instrumentId: string | null | undefined,
): Promise<boolean> {
  if (!instrumentId) return false;
  const [inst] = await app.db
    .select({ id: instruments.id })
    .from(instruments)
    .where(eq(instruments.id, instrumentId))
    .limit(1);
  return !inst;
}

export function registerCrudRoutes(app: FastifyInstance) {
  app.post<{ Params: PortfolioParams }>(
    "/portfolios/:portfolioId/transactions",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const { portfolioId } = request.params;
      const input = transactionInputSchema.parse({
        ...(request.body as Record<string, unknown>),
        portfolioId,
      });
      if (await instrumentMissing(app, input.instrumentId)) {
        return reply.code(404).send({ error: "instrument_not_found" });
      }
      const created = await withLoanErrors(reply, () =>
        app.db.transaction(async (tx) => {
          if (input.loanId) {
            await validateLoanLink(tx, portfolioId, {
              loanId: input.loanId,
              installmentN: input.installmentN,
              currency: input.currency,
            });
          }
          const [row] = await tx
            .insert(transactions)
            .values({
              portfolioId,
              instrumentId: input.instrumentId ?? null,
              type: input.type,
              quantity: input.quantity,
              price: input.price,
              fees: input.fees,
              tax: input.tax ?? null,
              fxRate: input.fxRate ?? null,
              perShare: input.perShare ?? null,
              shares: input.shares ?? null,
              nativeCurrency: input.nativeCurrency ?? null,
              grossNative: input.grossNative ?? null,
              description: input.description ?? null,
              tags: input.tags ?? null,
              currency: input.currency,
              executedAt: input.executedAt,
              source: input.source,
              externalId: input.externalId,
              kind: input.kind ?? null,
              loanId: input.loanId ?? null,
              installmentN: input.loanId ? (input.installmentN ?? null) : null,
              idReinvested: input.idReinvested ?? false,
            })
            .returning();
          return row!;
        }),
      );
      if (reply.sent) return reply;
      await enqueueRecompute(portfolioId, toDateKey(new Date(input.executedAt)));
      reply.code(201);
      return created;
    },
  );

  app.delete<{ Params: PortfolioParams & { txId: string } }>(
    "/portfolios/:portfolioId/transactions/:txId",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const { portfolioId, txId } = request.params;
      // Deleting an auto-booked installment (or a payoff) is a deliberate departure from the
      // schedule: flag it in the same db transaction so the booking job doesn't undo it.
      const deleted = await app.db.transaction(async (tx) => {
        const [row] = await tx
          .delete(transactions)
          .where(and(eq(transactions.id, txId), eq(transactions.portfolioId, portfolioId)))
          .returning();
        if (row) {
          await onLoanLegsDeleted(tx, [row]);
          await onMergerLegsDeleted(tx, portfolioId, [row]);
        }
        return row;
      });
      if (!deleted) {
        return reply.code(404).send({ error: "transaction_not_found" });
      }
      await deleteReceiptsForTransactions(
        app,
        [deleted.id],
        deleted.importId ? [deleted.importId] : [],
      );
      await enqueueRecompute(portfolioId, toDateKey(deleted.executedAt));
      return reply.code(204).send();
    },
  );

  app.post<{ Params: PortfolioParams; Body: { ids?: unknown } }>(
    "/portfolios/:portfolioId/transactions/bulk-delete",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request) => {
      const { portfolioId } = request.params;
      const { ids } = bulkDeleteSchema.parse(request.body);
      const deleted = await app.db.transaction(async (tx) => {
        const rows = await tx
          .delete(transactions)
          .where(and(eq(transactions.portfolioId, portfolioId), inArray(transactions.id, ids)))
          .returning({
            id: transactions.id,
            importId: transactions.importId,
            executedAt: transactions.executedAt,
            type: transactions.type,
            loanId: transactions.loanId,
            installmentN: transactions.installmentN,
            externalId: transactions.externalId,
            kind: transactions.kind,
            instrumentId: transactions.instrumentId,
          });
        await onLoanLegsDeleted(tx, rows);
        await onMergerLegsDeleted(tx, portfolioId, rows);
        return rows;
      });
      if (deleted.length > 0) {
        await deleteReceiptsForTransactions(
          app,
          deleted.map((d) => d.id),
          deleted.map((d) => d.importId).filter((x): x is string => x !== null),
        );
        const fromDate = deleted.map((d) => toDateKey(d.executedAt)).sort()[0]!;
        await enqueueRecompute(portfolioId, fromDate);
      }
      return { deleted: deleted.length };
    },
  );

  app.patch<{ Params: PortfolioParams & { txId: string } }>(
    "/portfolios/:portfolioId/transactions/:txId",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const { portfolioId, txId } = request.params;
      const input = transactionInputSchema.parse({
        ...(request.body as Record<string, unknown>),
        portfolioId,
      });
      const [previous] = await app.db
        .select({
          executedAt: transactions.executedAt,
          loanId: transactions.loanId,
          installmentN: transactions.installmentN,
          externalId: transactions.externalId,
          kind: transactions.kind,
          instrumentId: transactions.instrumentId,
          type: transactions.type,
        })
        .from(transactions)
        .where(and(eq(transactions.id, txId), eq(transactions.portfolioId, portfolioId)))
        .limit(1);
      if (!previous) {
        return reply.code(404).send({ error: "transaction_not_found" });
      }
      if (await instrumentMissing(app, input.instrumentId)) {
        return reply.code(404).send({ error: "instrument_not_found" });
      }
      // A merger leg is tied to its corporate-action row by day, instrument, type, kind and
      // externalId; moving any of them would make derivations book the merger twice. Decided
      // on the stored row; an omitted kind/externalId keeps the stored one. A different
      // externalId is refused here rather than ignored, so the client learns the leg is locked.
      const mergerLeg = isMergerLeg(previous);
      if (
        mergerLeg &&
        (toDateKey(input.executedAt) !== toDateKey(previous.executedAt) ||
          (input.instrumentId ?? null) !== previous.instrumentId ||
          input.type !== previous.type ||
          (input.kind !== undefined && input.kind !== previous.kind) ||
          (input.externalId !== undefined && input.externalId !== previous.externalId))
      ) {
        return reply.code(409).send({ error: "merger_leg_locked" });
      }
      // The link follows the row's type; an omitted loanId/installmentN leaves it as stored
      // (a client that doesn't know about links must not wipe one), `null` unlinks.
      const isRepayment = input.type === "loan_repayment";
      const loanId = !isRepayment
        ? null
        : input.loanId === undefined
          ? previous.loanId
          : input.loanId;
      const installmentN =
        loanId === null
          ? null
          : input.installmentN !== undefined
            ? input.installmentN
            : loanId === previous.loanId
              ? previous.installmentN
              : null;
      const linkChanged = loanId !== previous.loanId || installmentN !== previous.installmentN;
      // An auto-booked installment/payoff is the schedule's own row; re-pointing it would
      // desync it from its externalId and the schedule.
      if (linkChanged && isAutoBookedLeg(previous.externalId)) {
        return reply.code(409).send({ error: "loan_link_locked" });
      }
      const updated = await withLoanErrors(reply, () =>
        app.db.transaction(async (tx) => {
          if (linkChanged && loanId !== null) {
            await validateLoanLink(tx, portfolioId, {
              loanId,
              installmentN,
              currency: input.currency,
              excludeTxId: txId,
            });
          }
          const [row] = await tx
            .update(transactions)
            .set({
              instrumentId: input.instrumentId ?? null,
              type: input.type,
              quantity: input.quantity,
              price: input.price,
              fees: input.fees,
              tax: input.tax ?? null,
              fxRate: input.fxRate ?? null,
              // Omitted values leave the stored metadata alone; null explicitly clears it.
              perShare: input.perShare,
              shares: input.shares,
              nativeCurrency: input.nativeCurrency ?? null,
              grossNative: input.grossNative ?? null,
              description: input.description ?? null,
              tags: input.tags ?? null,
              currency: input.currency,
              executedAt: input.executedAt,
              // `source` / `externalId` are provenance and the dedup key: an edit never
              // rewrites them, whatever the body carries.
              kind: mergerLeg ? previous.kind : (input.kind ?? null),
              loanId,
              installmentN,
              idReinvested: input.idReinvested ?? false,
            })
            .where(and(eq(transactions.id, txId), eq(transactions.portfolioId, portfolioId)))
            .returning();
          return row;
        }),
      );
      if (reply.sent) return reply;
      if (!updated) {
        return reply.code(404).send({ error: "transaction_not_found" });
      }
      const fromDate = [previous.executedAt, updated.executedAt]
        .filter((date): date is Date => date instanceof Date)
        .map(toDateKey)
        .sort()[0]!;
      await enqueueRecompute(portfolioId, fromDate);
      return updated;
    },
  );

  const statusBodySchema = z.object({
    status: z.enum(["normal", "archived", "cash_neutral"]),
  });
  app.patch<{ Params: PortfolioParams & { txId: string } }>(
    "/portfolios/:portfolioId/transactions/:txId/status",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const { portfolioId, txId } = request.params;
      const { status } = statusBodySchema.parse(request.body);
      // Promoting a draft or archived row to a counting status is a confirm too — same
      // cost-basis gate as resolve-drafts (audit B4, API-7), so a price-0 transfer_in can't
      // slip around it here (or in two steps, draft → archived → normal). Checked inside the
      // transaction with FOR UPDATE so a concurrent edit cannot slip past it.
      const result = await app.db.transaction(async (tx) => {
        if (status === "archived") {
          const [target] = await tx
            .select({ kind: transactions.kind, externalId: transactions.externalId })
            .from(transactions)
            .where(and(eq(transactions.id, txId), eq(transactions.portfolioId, portfolioId)))
            .for("update");
          if (target && isMergerLeg(target)) return { mergerLegLocked: true } as const;
        }
        if (status !== "archived") {
          const [blocked] = await tx
            .select({ id: transactions.id })
            .from(transactions)
            .where(
              and(
                eq(transactions.id, txId),
                eq(transactions.portfolioId, portfolioId),
                inArray(transactions.status, ["draft", "archived"]),
                eq(transactions.type, "transfer_in"),
                lte(transactions.price, "0"),
              ),
            )
            .for("update");
          if (blocked) return { blocked: blocked.id } as const;
        }
        // Promoting a draft or restoring an archived row to a counting status is a confirm —
        // it must record the broker event in the resolved-events ledger, exactly like
        // `resolve-drafts` does; setting a row to archived records a discard. Without it the
        // event was only seeded at the next sync, so deleting the row before that sync
        // re-surfaced the trade.
        const [row] = await tx
          .update(transactions)
          .set({ status })
          .where(and(eq(transactions.id, txId), eq(transactions.portfolioId, portfolioId)))
          .returning();
        if (!row) return { row: null } as const;
        if ((row.source === "pytr" || row.source === "ibkr") && row.externalId) {
          await tx
            .insert(trResolvedEvents)
            .values({
              portfolioId,
              source: row.source as "pytr" | "ibkr",
              eventId: row.externalId,
              resolution: status === "archived" ? "discarded" : "confirmed",
            })
            .onConflictDoNothing();
        }
        return { row } as const;
      });
      if ("mergerLegLocked" in result) {
        return reply.code(409).send({ error: "merger_leg_locked" });
      }
      if ("blocked" in result) {
        return reply
          .code(400)
          .send({ error: "transfer_cost_basis_required", transactionIds: [result.blocked] });
      }
      if (!result.row) {
        return reply.code(404).send({ error: "transaction_not_found" });
      }
      await enqueueRecompute(portfolioId, toDateKey(result.row.executedAt));
      return result.row;
    },
  );

  // Two shapes on one route: a transaction-scoped anomaly is named by its transaction, a
  // portfolio-level one by the fingerprint the anomaly list reported for it (an array, because
  // one row in the UI can stand for a gap and its drift).
  const dismissTransactionSchema = z.object({
    transactionId: z.guid(),
    code: z.string().min(1),
  });
  const dismissPortfolioSchema = z.object({
    items: z
      .array(z.object({ code: z.string().min(1), fingerprint: z.string().min(1).max(500) }))
      .min(1)
      .max(100),
  });
  const dismissAnomalySchema = z.union([dismissTransactionSchema, dismissPortfolioSchema]);
  app.post<{ Params: PortfolioParams }>(
    "/portfolios/:portfolioId/anomalies/dismiss",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const id = request.userId;
      const { portfolioId } = request.params;
      const body = dismissAnomalySchema.parse(request.body);
      if ("items" in body) {
        // Only what is currently reported can be dismissed: if a sync moved the figure since
        // the caller read it, they haven't seen the new one.
        const current = await computePortfolioAnomalies(app, request.portfolio);
        const stale = body.items.some(
          (item) =>
            !current.some((a) => a.code === item.code && a.fingerprint === item.fingerprint),
        );
        if (stale) {
          return reply.code(409).send({ error: "anomaly_changed" });
        }
        await app.db
          .insert(dismissedPortfolioAnomalies)
          .values(body.items.map((item) => ({ userId: id, portfolioId, ...item })))
          .onConflictDoNothing();
        return reply.code(204).send();
      }
      const { transactionId, code } = body;
      const [tx] = await app.db
        .select({ id: transactions.id })
        .from(transactions)
        .where(and(eq(transactions.id, transactionId), eq(transactions.portfolioId, portfolioId)))
        .limit(1);
      if (!tx) {
        return reply.code(404).send({ error: "transaction_not_found" });
      }
      await app.db
        .insert(dismissedAnomalies)
        .values({ userId: id, portfolioId, transactionId, code })
        .onConflictDoNothing();
      return reply.code(204).send();
    },
  );
  app.delete<{ Params: PortfolioParams }>(
    "/portfolios/:portfolioId/anomalies/dismiss",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const { portfolioId } = request.params;
      const body = dismissAnomalySchema.parse(request.body);
      if ("items" in body) {
        await app.db
          .delete(dismissedPortfolioAnomalies)
          .where(
            and(
              eq(dismissedPortfolioAnomalies.portfolioId, portfolioId),
              or(
                ...body.items.map((item) =>
                  and(
                    eq(dismissedPortfolioAnomalies.code, item.code),
                    eq(dismissedPortfolioAnomalies.fingerprint, item.fingerprint),
                  ),
                ),
              ),
            ),
          );
        return reply.code(204).send();
      }
      await app.db
        .delete(dismissedAnomalies)
        .where(
          and(
            eq(dismissedAnomalies.portfolioId, portfolioId),
            eq(dismissedAnomalies.transactionId, body.transactionId),
            eq(dismissedAnomalies.code, body.code),
          ),
        );
      return reply.code(204).send();
    },
  );

  const resolveDraftsSchema = z.object({
    ids: z.array(z.string().uuid()).min(1),
    action: z.enum(["confirm", "discard"]),
  });
  app.post<{ Params: PortfolioParams }>(
    "/portfolios/:portfolioId/transactions/resolve-drafts",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const { portfolioId } = request.params;
      const { ids, action } = resolveDraftsSchema.parse(request.body);
      const result = await confirmDraftRows(app.db, { portfolioId, ids, action });
      if ("blocked" in result) {
        return reply.code(400).send({
          error: "transfer_cost_basis_required",
          transactionIds: result.blocked,
        });
      }
      return result;
    },
  );

  const reassignSchema = z.object({
    ids: z.array(z.string().uuid()).min(1),
    targetPortfolioId: z.string().uuid(),
  });
  app.post<{ Params: PortfolioParams }>(
    "/portfolios/:portfolioId/transactions/reassign",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const id = request.userId;
      const { portfolioId } = request.params;
      const { ids, targetPortfolioId } = reassignSchema.parse(request.body);
      if (portfolioId === targetPortfolioId) {
        return reply.code(400).send({ error: "same_portfolio" });
      }
      if (!(await ownedPortfolio(app, id, targetPortfolioId))) {
        return reply.code(404).send({ error: "portfolio_not_found" });
      }

      const res = await reassignTransactions(app.db, {
        rowIds: ids,
        fromPortfolioId: portfolioId,
        toPortfolioId: targetPortfolioId,
      });
      if (res.moved > 0) bumpImportListVersion(id);
      for (const { portfolioId: pid, day } of res.recompute) await enqueueRecompute(pid, day);

      return {
        moved: res.moved,
        skippedConflicts: res.skippedConflicts,
        skippedLoans: res.skippedLoans,
        skippedMergers: res.skippedMergers,
      };
    },
  );

  app.get<{ Params: PortfolioParams; Querystring: { survivorId?: string; absorbedId?: string } }>(
    "/portfolios/:portfolioId/transactions/merge-preview",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const { portfolioId } = request.params;
      const query = z
        .object({ survivorId: z.uuid(), absorbedId: z.uuid() })
        .safeParse(request.query);
      if (!query.success) return reply.code(400).send({ error: "invalid_query" });

      const preview = await previewMerge(app.db, { portfolioId, ...query.data });
      return preview;
    },
  );

  const mergeSchema = z
    .object({ survivorId: z.uuid(), absorbedId: z.uuid() })
    .refine((v) => v.survivorId !== v.absorbedId, { message: "same_transaction" });
  app.post<{ Params: PortfolioParams }>(
    "/portfolios/:portfolioId/transactions/merge",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const { portfolioId } = request.params;
      const parsed = mergeSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: "invalid_body" });

      try {
        const result = await mergeTransactions(app.db, { portfolioId, ...parsed.data });
        for (const { portfolioId: pid, day } of result.recompute) await enqueueRecompute(pid, day);
        return { survivorId: result.survivorId };
      } catch (err) {
        if (err instanceof MergeBlockedError) {
          const status = err.reason === "not_found" ? 404 : 400;
          return reply.code(status).send({ error: `cannot_merge_${err.reason}` });
        }
        throw err;
      }
    },
  );
}
