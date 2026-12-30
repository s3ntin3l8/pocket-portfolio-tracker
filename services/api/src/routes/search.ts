import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, getTableColumns, ilike, inArray, or, sql } from "drizzle-orm";
import { accountHolders, instruments, portfolios, transactions } from "@portfolio/db";
import { searchQuerySchema } from "@portfolio/schema";

/**
 * Global user-scoped search — two cheap ILIKE queries, no valuation computation.
 *
 * Returns:
 *   instruments — catalog hits (owned first), each tagged `owned: boolean`.
 *   transactions — the user's transactions matching description / tags.
 *
 * Scoped to the authenticated user; a `holderId` facet further narrows the
 * transaction + owned-instrument queries to that holder's portfolios (mirrors the
 * /networth?holderId= pattern).  `computeHoldings`/`summarizePortfolio` are
 * deliberately absent from this path — holdings search is represented by owned
 * instruments, not live valuations.
 */
export async function searchRoute(app: FastifyInstance) {
  app.get("/search", { preHandler: app.authenticate }, async (request, reply) => {
    const { q, types, holderId, limit } = searchQuerySchema.parse(request.query);
    const userId = request.userId;

    // Validate holder ownership (mirrors /networth holder guard).
    if (holderId != null) {
      const [holder] = await app.db
        .select({ id: accountHolders.id })
        .from(accountHolders)
        .where(and(eq(accountHolders.id, holderId), eq(accountHolders.userId, userId)))
        .limit(1);
      if (!holder) return reply.status(404).send({ error: "holder_not_found" });
    }

    // Resolve the user's portfolios (optionally filtered by holder).
    const pfs = await app.db
      .select({ id: portfolios.id })
      .from(portfolios)
      .where(
        holderId != null
          ? and(eq(portfolios.userId, userId), eq(portfolios.accountHolderId, holderId))
          : eq(portfolios.userId, userId),
      );
    const pfIds = pfs.map((p) => p.id);

    // ── Instruments query ────────────────────────────────────────────────────
    // Rank matching catalog entries by ownership before applying the limit.
    const pattern = `%${q}%`;
    const owned =
      pfIds.length > 0
        ? sql<boolean>`exists ${app.db
            .select({ one: sql`1` })
            .from(transactions)
            .where(
              and(
                eq(transactions.instrumentId, instruments.id),
                inArray(transactions.portfolioId, pfIds),
              ),
            )}`
        : sql<boolean>`false`;
    const instrumentResults = await app.db
      .select({ ...getTableColumns(instruments), owned: owned.as("owned") })
      .from(instruments)
      .where(
        or(
          ilike(instruments.symbol, pattern),
          ilike(instruments.name, pattern),
          ilike(instruments.isin, pattern),
          ilike(instruments.wkn, pattern),
        ),
      )
      .orderBy(({ owned }) => [desc(owned), asc(instruments.symbol), asc(instruments.market)])
      .limit(limit);

    // ── Transactions query ───────────────────────────────────────────────────
    // Match description (free-text memo) and tags (array → flattened string).
    // Joined to portfolios for the portfolioName display field.
    let txResults: object[] = [];
    if (pfIds.length > 0) {
      // Build the WHERE conditions array.
      const conds = [
        inArray(transactions.portfolioId, pfIds),
        or(
          // description is nullable; ILIKE on NULL returns NULL (= no match), which is fine.
          ilike(transactions.description, pattern),
          // Flatten the text[] tags array to a single string then ILIKE-match it.
          sql`array_to_string(${transactions.tags}, ' ') ILIKE ${pattern}`,
        ),
      ];

      // Optional type facet.
      if (types && types.length > 0) {
        conds.push(inArray(transactions.type, types));
      }

      const txRows = await app.db
        .select({
          id: transactions.id,
          portfolioId: transactions.portfolioId,
          portfolioName: portfolios.name,
          type: transactions.type,
          currency: transactions.currency,
          executedAt: transactions.executedAt,
          description: transactions.description,
          tags: transactions.tags,
          instrumentId: transactions.instrumentId,
        })
        .from(transactions)
        .leftJoin(portfolios, eq(transactions.portfolioId, portfolios.id))
        .where(and(...conds))
        .orderBy(desc(transactions.executedAt))
        .limit(limit);

      // Enrich each result with instrument symbol + name for display.
      const instrIds = [
        ...new Set(txRows.map((r) => r.instrumentId).filter((x): x is string => x !== null)),
      ];
      const instrMap = new Map<string, { symbol: string; name: string }>();
      if (instrIds.length > 0) {
        const instrRows = await app.db
          .select({ id: instruments.id, symbol: instruments.symbol, name: instruments.name })
          .from(instruments)
          .where(inArray(instruments.id, instrIds));
        for (const r of instrRows) instrMap.set(r.id, { symbol: r.symbol, name: r.name });
      }

      txResults = txRows.map((r) => ({
        id: r.id,
        portfolioId: r.portfolioId,
        portfolioName: r.portfolioName,
        type: r.type,
        currency: r.currency,
        executedAt: r.executedAt,
        description: r.description,
        tags: r.tags,
        instrument: r.instrumentId ? (instrMap.get(r.instrumentId) ?? null) : null,
      }));
    }

    return { instruments: instrumentResults, transactions: txResults };
  });
}
