import type { FastifyInstance, FastifyReply } from "fastify";
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { accountHolders, instruments, portfolios, transactions } from "@portfolio/db";
import { txRowToCore } from "../../services/tx-core.js";
import { csvStream, EXPORT_BATCH_SIZE, type ExportRow } from "../../services/transactions-csv.js";
import {
  withFeeCondition,
  hideCashRows,
  listFilterConditions,
  parseFeeFilter,
  parseIdsParam,
  UUID_RE,
} from "./list.js";
import { parseYear } from "./shared.js";

interface ExportQuery {
  type?: string;
  year?: string;
  q?: string;
  ids?: string;
  instrumentId?: string;
  hasFees?: string;
  feeKind?: string;
  status?: string;
}

/** The export's own limit, per credential: each export walks every matching row. A literal, so
 *  `RATE_LIMIT_MAX` does not raise it (tests share this budget). */
const EXPORT_RATE_LIMIT = { rateLimit: { max: 10, timeWindow: "1 minute" } };

/**
 * Stream every row matching `conditions` as CSV (docs/transactions-export.md), newest first, in
 * keyset pages of `EXPORT_BATCH_SIZE` on `(executed_at, id)`, so no page depends on an offset and
 * only one page is ever in memory.
 */
async function sendCsv(
  app: FastifyInstance,
  reply: FastifyReply,
  conditions: SQL[],
  portfolioNames: Map<string, string>,
) {
  const fetchPage = async (after: { executedAt: Date; id: string } | null) => {
    const page = await app.db
      .select({
        tx: transactions,
        symbol: instruments.symbol,
        isin: instruments.isin,
        instrumentName: instruments.name,
      })
      .from(transactions)
      .leftJoin(instruments, eq(instruments.id, transactions.instrumentId))
      .where(
        and(
          ...conditions,
          // The last row's exact stored timestamp (microseconds), not the JS Date's
          // milliseconds: rows differing below a millisecond are neither skipped nor repeated
          // (the JS value only if that row was deleted meanwhile).
          ...(after
            ? [
                sql`(${transactions.executedAt}, ${transactions.id}) < (COALESCE((SELECT t.executed_at FROM transactions t WHERE t.id = ${after.id}::uuid), ${after.executedAt.toISOString()}::timestamptz), ${after.id}::uuid)`,
              ]
            : []),
        ),
      )
      .orderBy(desc(transactions.executedAt), desc(transactions.id))
      .limit(EXPORT_BATCH_SIZE);
    return page.map((r): ExportRow => ({
      ...txRowToCore(r.tx),
      id: r.tx.id,
      portfolioName: portfolioNames.get(r.tx.portfolioId) ?? "",
      symbol: r.symbol,
      isin: r.isin,
      instrumentName: r.instrumentName,
      externalId: r.tx.externalId,
      description: r.tx.description,
    }));
  };
  // The first page before any byte goes out: a failing query is still a proper error response.
  const stream = csvStream(fetchPage, await fetchPage(null));
  const day = new Date().toISOString().slice(0, 10);
  return reply
    .header("content-type", "text/csv; charset=utf-8")
    .header("content-disposition", `attachment; filename="transactions-${day}.csv"`)
    .header("cache-control", "no-store")
    .send(stream);
}

/** A malformed `instrumentId` is a 400 (the list's query would fail on the uuid cast). */
function badInstrumentId(query: ExportQuery): boolean {
  return query.instrumentId !== undefined && !UUID_RE.test(query.instrumentId);
}

/** The list's own fee filter (`hasFees`, `feeKind`) on top of `conditions`; "invalid" on an
 *  unknown kind. */
async function withFeeFilter(
  app: FastifyInstance,
  conditions: SQL[],
  query: ExportQuery,
): Promise<SQL[] | "invalid"> {
  const filter = parseFeeFilter(query);
  if (filter === "invalid") return "invalid";
  return withFeeCondition(app, conditions, filter);
}

/** The filters of `query`, plus the draft filter the list applies to its rows. */
function filters(query: ExportQuery, year: number | null): SQL[] {
  return [
    ...listFilterConditions({
      ids: parseIdsParam(query.ids),
      instrumentId: query.instrumentId,
      type: query.type,
      year,
      q: query.q,
    }),
    ...(query.status === "draft" ? [eq(transactions.status, "draft")] : []),
  ];
}

export function registerExportRoutes(app: FastifyInstance) {
  /**
   * GET /portfolios/:portfolioId/transactions/export
   * Every transaction of the portfolio the list (`/portfolios/:id/transactions`) shows for the
   * same filters, as CSV. A read-scoped token may read it.
   */
  app.get<{ Params: { portfolioId: string }; Querystring: ExportQuery }>(
    "/portfolios/:portfolioId/transactions/export",
    { preHandler: [app.authenticate, app.requirePortfolio], config: EXPORT_RATE_LIMIT },
    async (request, reply) => {
      request.timingName = "GET /portfolios/:id/transactions/export";
      if (badInstrumentId(request.query)) {
        return reply.code(400).send({ error: "invalid_instrument_id" });
      }
      const year = parseYear(request.query.year);
      if (year === "invalid") return reply.code(400).send({ error: "invalid_year" });
      const p = request.portfolio;
      const conditions = [eq(transactions.portfolioId, request.params.portfolioId)];
      // As the list: an explicit `ids` lookup returns those rows whatever the boundary.
      const cash = parseIdsParam(request.query.ids)
        ? undefined
        : hideCashRows(p.cashCounted ? [] : [request.params.portfolioId]);
      if (cash) conditions.push(cash);
      const all = await withFeeFilter(
        app,
        [...conditions, ...filters(request.query, year)],
        request.query,
      );
      if (all === "invalid") return reply.code(400).send({ error: "invalid_fee_kind" });
      return sendCsv(app, reply, all, new Map([[request.params.portfolioId, p.name]]));
    },
  );

  /**
   * GET /networth/transactions/export?holderId=
   * Every transaction across the user's portfolios the list (`/networth/transactions`) shows for
   * the same filters, as CSV. `holderId` narrows it to one account holder's portfolios.
   */
  app.get<{ Querystring: ExportQuery & { holderId?: string } }>(
    "/networth/transactions/export",
    { preHandler: app.authenticate, config: EXPORT_RATE_LIMIT },
    async (request, reply) => {
      request.timingName = "GET /networth/transactions/export";
      if (badInstrumentId(request.query)) {
        return reply.code(400).send({ error: "invalid_instrument_id" });
      }
      const year = parseYear(request.query.year);
      if (year === "invalid") return reply.code(400).send({ error: "invalid_year" });
      const { holderId } = request.query;
      if (holderId !== undefined) {
        const [holder] = UUID_RE.test(holderId)
          ? await app.db
              .select({ id: accountHolders.id })
              .from(accountHolders)
              .where(
                and(eq(accountHolders.id, holderId), eq(accountHolders.userId, request.userId)),
              )
              .limit(1)
          : [];
        if (!holder) return reply.code(404).send({ error: "holder_not_found" });
      }
      const pfs = await app.db
        .select({ id: portfolios.id, name: portfolios.name, cashCounted: portfolios.cashCounted })
        .from(portfolios)
        .where(
          and(
            eq(portfolios.userId, request.userId),
            holderId !== undefined ? eq(portfolios.accountHolderId, holderId) : undefined,
          ),
        );
      const ids = pfs.map((p) => p.id);
      // No portfolio: a header-only file (the condition matches nothing).
      const conditions: SQL[] = [
        ids.length > 0 ? inArray(transactions.portfolioId, ids) : sql`false`,
      ];
      const cash = parseIdsParam(request.query.ids)
        ? undefined
        : hideCashRows(pfs.filter((p) => !p.cashCounted).map((p) => p.id));
      if (cash) conditions.push(cash);
      const all = await withFeeFilter(
        app,
        [...conditions, ...filters(request.query, year)],
        request.query,
      );
      if (all === "invalid") return reply.code(400).send({ error: "invalid_fee_kind" });
      return sendCsv(app, reply, all, new Map(pfs.map((p) => [p.id, p.name])));
    },
  );
}
