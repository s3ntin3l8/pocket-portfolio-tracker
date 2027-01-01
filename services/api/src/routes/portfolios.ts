import type { FastifyInstance } from "fastify";
import { and, asc, eq, isNull, min, sql } from "drizzle-orm";
import {
  accountHolders,
  instruments,
  portfolioIntradaySnapshots,
  portfolioTaxAllocationYear,
  portfolios,
  transactions,
  type txSourceEnum,
} from "@portfolio/db";
import { toDateKey } from "@portfolio/core";
import {
  portfolioInputSchema,
  portfolioPatchSchema,
  portfolioTaxAllocationSetSchema,
} from "@portfolio/schema";
import { flattenPortfolio } from "../lib/portfolio.js";
import { mapPool } from "../lib/promise-pool.js";
import { deleteReceiptsForPortfolio } from "../storage/receipts.js";
import { valuePortfolioCached } from "../services/valuation.js";
import { getMarketData } from "../services/market-data.js";
import { enqueueRecompute } from "../services/scheduler.js";

export async function portfoliosRoute(app: FastifyInstance) {
  // Confirm an account holder (if one is given) exists and belongs to the user, so a
  // portfolio can never link to someone else's holder. Returns true when id is null.
  async function holderOwnedOrNull(userId: string, holderId: string | null | undefined) {
    if (holderId == null) return true;
    const [h] = await app.db
      .select({ id: accountHolders.id })
      .from(accountHolders)
      .where(and(eq(accountHolders.id, holderId), eq(accountHolders.userId, userId)))
      .limit(1);
    return Boolean(h);
  }

  // A new depot, or one that changes holder, goes last in its holder's list (max + 1).
  async function nextSortOrder(userId: string, holderId: string | null | undefined) {
    const [row] = await app.db
      .select({ next: sql<number>`coalesce(max(${portfolios.sortOrder}) + 1, 0)::int` })
      .from(portfolios)
      .where(
        and(
          eq(portfolios.userId, userId),
          holderId ? eq(portfolios.accountHolderId, holderId) : isNull(portfolios.accountHolderId),
        ),
      );
    return row?.next ?? 0;
  }

  // List the authenticated user's portfolios, with holder-derived fields flattened in.
  // A single grouped subquery over the user's transactions computes both `transactionCount`
  // (so the delete-confirm UI can state how much data it will remove) and `sourceCounts`
  // (so Accounts can classify how each depot's transactions arrive) in one pass, plus the depot
  // facts the Documents coverage grid needs, over confirmed rows only (not draft/archived).
  app.get("/portfolios", { preHandler: app.authenticate }, async (request) => {
    const id = request.userId;
    const confirmed = sql`${transactions.status} in ('normal', 'cash_neutral')`;
    const txCounts = app.db
      .select({
        portfolioId: transactions.portfolioId,
        total: sql<number>`count(*)::int`.as("total"),
        screenshot:
          sql<number>`count(*) filter (where ${transactions.source} = 'screenshot')::int`.as(
            "screenshot",
          ),
        csv: sql<number>`count(*) filter (where ${transactions.source} = 'csv')::int`.as("csv"),
        manual: sql<number>`count(*) filter (where ${transactions.source} = 'manual')::int`.as(
          "manual",
        ),
        pytr: sql<number>`count(*) filter (where ${transactions.source} = 'pytr')::int`.as("pytr"),
        pdf: sql<number>`count(*) filter (where ${transactions.source} = 'pdf')::int`.as("pdf"),
        ibkr: sql<number>`count(*) filter (where ${transactions.source} = 'ibkr')::int`.as("ibkr"),
        firstDate: sql<
          string | null
        >`to_char(min(${transactions.executedAt}) filter (where ${confirmed}) at time zone 'UTC', 'YYYY-MM-DD')`.as(
          "first_date",
        ),
        confirmedCount: sql<number>`count(*) filter (where ${confirmed})::int`.as(
          "confirmed_count",
        ),
        instrumentCount:
          sql<number>`count(${transactions.instrumentId}) filter (where ${confirmed})::int`.as(
            "instrument_count",
          ),
        goldCount:
          sql<number>`count(*) filter (where ${confirmed} and ${instruments.assetClass} = 'gold')::int`.as(
            "gold_count",
          ),
      })
      .from(transactions)
      .innerJoin(portfolios, eq(transactions.portfolioId, portfolios.id))
      .leftJoin(instruments, eq(transactions.instrumentId, instruments.id))
      .where(eq(portfolios.userId, id))
      .groupBy(transactions.portfolioId)
      .as("tx_counts");
    const rows = await app.db
      .select({
        portfolio: portfolios,
        holder: accountHolders,
        total: txCounts.total,
        screenshot: txCounts.screenshot,
        csv: txCounts.csv,
        manual: txCounts.manual,
        pytr: txCounts.pytr,
        pdf: txCounts.pdf,
        ibkr: txCounts.ibkr,
        firstDate: txCounts.firstDate,
        confirmedCount: txCounts.confirmedCount,
        instrumentCount: txCounts.instrumentCount,
        goldCount: txCounts.goldCount,
      })
      .from(portfolios)
      .leftJoin(accountHolders, eq(portfolios.accountHolderId, accountHolders.id))
      .leftJoin(txCounts, eq(portfolios.id, txCounts.portfolioId))
      .where(eq(portfolios.userId, id))
      .orderBy(asc(portfolios.sortOrder), asc(portfolios.createdAt), asc(portfolios.id));
    request.timingName = "GET /portfolios";
    request.timingMeta = { portfolioCount: rows.length };
    return rows.map((r) => ({
      ...flattenPortfolio(r.portfolio, r.holder),
      transactionCount: Number(r.total ?? 0),
      sourceCounts: {
        screenshot: Number(r.screenshot ?? 0),
        csv: Number(r.csv ?? 0),
        manual: Number(r.manual ?? 0),
        pytr: Number(r.pytr ?? 0),
        pdf: Number(r.pdf ?? 0),
        ibkr: Number(r.ibkr ?? 0),
      } satisfies Record<(typeof txSourceEnum.enumValues)[number], number>,
      firstTransactionDate: r.firstDate ?? null,
      // A depot whose instrument rows are all gold (a gold savings plan) gets no annual tax
      // report; a cash-only one is expected to (the data can't say otherwise).
      annualTaxReportExpected:
        Number(r.confirmedCount ?? 0) > 0 &&
        !(Number(r.instrumentCount) > 0 && Number(r.goldCount) === Number(r.instrumentCount)),
    }));
  });

  // Create a portfolio for the authenticated user.
  app.post("/portfolios", { preHandler: app.authenticate }, async (request, reply) => {
    const id = request.userId;
    const input = portfolioInputSchema.parse(request.body);
    if (!(await holderOwnedOrNull(id, input.accountHolderId))) {
      return reply.code(404).send({ error: "account_holder_not_found" });
    }
    const [created] = await app.db
      .insert(portfolios)
      .values({
        userId: id,
        sortOrder: await nextSortOrder(id, input.accountHolderId),
        name: input.name,
        baseCurrency: input.baseCurrency,
        accountHolderId: input.accountHolderId ?? null,
        brokerage: input.brokerage ?? null,
        accountNumber: input.accountNumber ?? null,
        iban: input.iban ?? null,
        cashCounted: input.cashCounted,
        allowNegativeCash: input.allowNegativeCash,
        documentRetention: input.documentRetention,
        taxAllowanceAnnual: input.taxAllowanceAnnual ?? null,
        cashInterestRatePct: input.cashInterestRatePct ?? null,
        country: input.country ?? null,
        cryptoTaxVenue: input.cryptoTaxVenue ?? null,
      })
      .returning();
    reply.code(201);
    return flattenPortfolio(created, await holderFor(created.accountHolderId));
  });

  // Rename / update a portfolio (owner only). Empty body is a no-op update.
  app.patch<{ Params: { portfolioId: string } }>(
    "/portfolios/:portfolioId",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const id = request.userId;
      const { portfolioId } = request.params;
      const input = portfolioPatchSchema.parse(request.body);
      if (Object.keys(input).length === 0) {
        // Empty patches assign no holder, so ownership is checked directly by both
        // portfolio id and user id instead of running holderOwnedOrNull below.
        const [existing] = await app.db
          .select()
          .from(portfolios)
          .where(and(eq(portfolios.id, portfolioId), eq(portfolios.userId, id)))
          .limit(1);
        if (!existing) return reply.code(404).send({ error: "portfolio_not_found" });
        return flattenPortfolio(existing, await holderFor(existing.accountHolderId));
      }
      if (!(await holderOwnedOrNull(id, input.accountHolderId))) {
        return reply.code(404).send({ error: "account_holder_not_found" });
      }
      const [current] = await app.db
        .select({ holderId: portfolios.accountHolderId, cashCounted: portfolios.cashCounted })
        .from(portfolios)
        .where(and(eq(portfolios.id, portfolioId), eq(portfolios.userId, id)))
        .limit(1);
      let sortOrder: number | undefined;
      if (
        input.accountHolderId !== undefined &&
        current &&
        current.holderId !== input.accountHolderId
      ) {
        // Changing holder appends to the new holder's list; the same holder keeps its place.
        sortOrder = await nextSortOrder(id, input.accountHolderId);
      }
      const cashCountedChanged =
        current !== undefined &&
        input.cashCounted !== undefined &&
        input.cashCounted !== current.cashCounted;
      const [updated] = await app.db
        .update(portfolios)
        .set(sortOrder === undefined ? input : { ...input, sortOrder })
        .where(and(eq(portfolios.id, portfolioId), eq(portfolios.userId, id)))
        .returning();
      if (!updated) {
        return reply.code(404).send({ error: "portfolio_not_found" });
      }
      if (cashCountedChanged) {
        // Every stored snapshot was valued under the old boundary: rebuild the depot's
        // whole history from its first transaction and drop the intraday rows captured
        // under the old flag (the intraday job re-captures them).
        const [first] = await app.db
          .select({ earliest: min(transactions.executedAt) })
          .from(transactions)
          .where(eq(transactions.portfolioId, portfolioId));
        if (first?.earliest) {
          await enqueueRecompute(portfolioId, toDateKey(first.earliest));
        }
        await app.db
          .delete(portfolioIntradaySnapshots)
          .where(eq(portfolioIntradaySnapshots.portfolioId, portfolioId));
      }
      return flattenPortfolio(updated, await holderFor(updated.accountHolderId));
    },
  );

  // Per-year depot FSA allocation (docs/tax.md "Per-depot FSA usage"): what this depot's
  // Freistellungsauftrag was in one tax year, where it differs from today's. Owner-scoped
  // through requirePortfolio (404 for another user's depot); a read-scoped PAT can read but
  // the auth plugin refuses the PUT with 403 read_only_token.
  app.get<{ Params: { portfolioId: string }; Querystring: { taxYear?: string } }>(
    "/portfolios/:portfolioId/tax-allocation",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const taxYear = request.query.taxYear ? parseInt(request.query.taxYear, 10) : undefined;
      if (!taxYear || !Number.isFinite(taxYear)) {
        return reply.code(400).send({ error: "tax_year_required" });
      }
      return readTaxAllocation(request.params.portfolioId, taxYear);
    },
  );

  app.put<{ Params: { portfolioId: string } }>(
    "/portfolios/:portfolioId/tax-allocation",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const { portfolioId } = request.params;
      const parsed = portfolioTaxAllocationSetSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "invalid_input", issues: parsed.error.issues });
      }
      const { taxYear } = parsed.data;
      const value = parsed.data.taxAllowanceAnnual ?? null;
      await app.db.transaction(async (tx) => {
        await tx
          .delete(portfolioTaxAllocationYear)
          .where(
            and(
              eq(portfolioTaxAllocationYear.portfolioId, portfolioId),
              eq(portfolioTaxAllocationYear.taxYear, taxYear),
            ),
          );
        if (value !== null) {
          await tx
            .insert(portfolioTaxAllocationYear)
            .values({ portfolioId, taxYear, taxAllowanceAnnual: value });
        }
      });
      return readTaxAllocation(portfolioId, taxYear);
    },
  );

  // Delete a portfolio (owner only). Transactions and daily snapshots cascade;
  // screenshot imports keep their history with portfolio_id set null.
  app.delete<{ Params: { portfolioId: string } }>(
    "/portfolios/:portfolioId",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const id = request.userId;
      const { portfolioId } = request.params;
      // Pre-query and delete storage objects before the portfolio row is removed,
      // since DB cascade removes document rows but not the storage objects (#231).
      await deleteReceiptsForPortfolio(app, portfolioId);
      await app.db
        .delete(portfolios)
        .where(and(eq(portfolios.id, portfolioId), eq(portfolios.userId, id)));
      return reply.code(204).send();
    },
  );

  // Live net-worth for every portfolio the user owns — one request instead of N summary calls.
  // Each portfolio is valued against its own base currency so no FX conversion is needed.
  app.get("/portfolios/values", { preHandler: app.authenticate }, async (request) => {
    const id = request.userId;
    const pfs = await app.db
      .select({
        id: portfolios.id,
        baseCurrency: portfolios.baseCurrency,
        cashCounted: portfolios.cashCounted,
      })
      .from(portfolios)
      .where(eq(portfolios.userId, id));

    const marketData = await getMarketData();
    // Each portfolio's valuation is independent — bounded-concurrency instead of a
    // serial `for` await (a user with many portfolios paid one full valuation's worth
    // of DB round trips per portfolio, one at a time). Capped at 4 in flight to stay
    // well under the postgres-js pool (`max: 10` in db/client.js, shared with pg-boss's
    // own `max: 5`) rather than an unbounded Promise.all that could saturate it.
    const results = await mapPool(pfs, 4, async (p) => {
      const { summary } = await valuePortfolioCached(
        app.db,
        marketData,
        app.config.MARKET_DATA_TTL_MS,
        p.id,
        p.baseCurrency,
        undefined,
        p.cashCounted,
      );
      return { id: p.id, netWorth: summary.netWorth };
    });
    request.timingName = "GET /portfolios/values";
    request.timingMeta = { portfolioCount: pfs.length };
    return results;
  });

  async function readTaxAllocation(portfolioId: string, taxYear: number) {
    const [row] = await app.db
      .select()
      .from(portfolioTaxAllocationYear)
      .where(
        and(
          eq(portfolioTaxAllocationYear.portfolioId, portfolioId),
          eq(portfolioTaxAllocationYear.taxYear, taxYear),
        ),
      )
      .limit(1);
    return { taxYear, taxAllowanceAnnual: row?.taxAllowanceAnnual ?? null };
  }

  // Fetch a single holder row (or null) to flatten a create/update response.
  async function holderFor(holderId: string | null) {
    if (holderId == null) return null;
    const [h] = await app.db
      .select()
      .from(accountHolders)
      .where(eq(accountHolders.id, holderId))
      .limit(1);
    return h ?? null;
  }
}
