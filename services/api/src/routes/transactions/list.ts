import type { FastifyInstance } from "fastify";
import {
  and,
  count,
  desc,
  eq,
  getTableColumns,
  gte,
  inArray,
  lt,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { portfolios, transactions, users } from "@portfolio/db";
import { ACQUISITION_TYPES, FEE_KINDS, INCOME_TYPES, type FeeKind } from "@portfolio/core";
import { withDerivationCache } from "../../lib/derivation-cache.js";
import { CONFIRMED_TX_STATUSES } from "../../services/import-policy.js";
import { rowFeeKinds } from "../../services/tx-core.js";
import { parsePagination, cacheKey, ALL_ROWS_CAP } from "../helpers.js";
import {
  parseYear,
  yearRange,
  computeConvertedSummary,
  transactionsCache,
  networthTransactionsCache,
} from "./shared.js";
import { enrichRows, enrichAggregateRows } from "./list-enrichment.js";

// Fetch-by-id support for the "Show flagged only" / "Needs review" filter (#562): the
// client already knows every flagged transaction's id (from the anomalies endpoint) but
// those rows may sit past the current page. `ids` lets it fetch exactly those rows,
// regardless of pagination, instead of filtering only what's already loaded client-side.
// Only UUID-shaped ids reach the query — a malformed one would be a Postgres cast error
// (500). A present-but-all-invalid list stays an (empty) array lookup, never falls back to
// the default page (a caller expecting an array would get the page object).
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseIdsParam(raw: string | undefined): string[] | null {
  if (raw === undefined) return null;
  const tokens = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (tokens.length === 0) return null;
  return tokens.filter((t) => UUID_RE.test(t));
}

/**
 * The summary totals (Invested/Proceeds/Income) count confirmed rows only (audit B5):
 * `normal` and `cash_neutral` — the same set every derivation reads through `toCoreTxns`
 * (drafts are unconfirmed, archived rows are excluded from all derivations). The row list
 * itself keeps showing drafts/archived rows so the user can confirm or un-archive them.
 *
 * The set lives in `services/import-policy.ts` because the dedup candidate set must use the
 * identical predicate: a row no derivation can see must not be able to block an import.
 */
function summaryConditions(conditions: SQL[]): SQL[] {
  return [...conditions, inArray(transactions.status, [...CONFIRMED_TX_STATUSES])];
}

/**
 * The transaction types that are *pure cash movements* — money crossing the portfolio's
 * cash boundary and nothing else.
 *
 * The rows are always imported; the portfolio's `cashCounted` toggle decides whether they
 * are *counted* (net worth, cash balance, contributions) and whether they are *shown* here.
 * For an invest-only (cash-outside) portfolio the transaction list is the securities ledger,
 * so confirmed/archived cash rows are filtered out of the query (draft rows stay visible so
 * they can be confirmed or discarded in Activity) — the data is still in the database, and
 * every derivation reads it from there directly (routes/transactions/shared/helpers.ts), never
 * through this route.
 *
 * Only the broker-reported cash movements are hidden. A hand-authored `adjustment` (the
 * user's own cash true-up) and the loan rows stay visible: they are not cash transactions,
 * they have their own surfaces, and hiding a row the user authored would make it
 * unreachable from the ledger.
 */
const CASH_TRANSACTION_TYPES = ["deposit", "withdrawal"] as const;

/**
 * The list condition that hides the pure cash rows of the given cash-outside portfolios.
 *
 * A row is hidden when *its* portfolio is cash-outside AND it is a cash movement — so a
 * networth scope spanning several portfolios hides each portfolio's cash rows according to
 * that portfolio's own boundary. `type` and `portfolioId` are both NOT NULL, so the
 * `NOT IN` semantics are unambiguous.
 *
 * Draft rows (`status = "draft"`) stay visible even when they are cash movements in a
 * cash-outside portfolio, because Activity is where a draft is confirmed or discarded
 * (`resolve-drafts`). Once confirmed, the boundary hides them again.
 */
export function hideCashRows(cashOutsidePortfolioIds: string[]): SQL | undefined {
  if (cashOutsidePortfolioIds.length === 0) return undefined;
  return or(
    notInArray(transactions.portfolioId, cashOutsidePortfolioIds),
    notInArray(transactions.type, [...CASH_TRANSACTION_TYPES]),
    eq(transactions.status, "draft"),
  );
}

/**
 * Response shape for a list request (audit D5). No `page` used to mean "every row, no
 * bound, no order"; now it means the first page. An unpaginated array is returned only
 * for an explicit `?all=1` (hard-capped at {@link ALL_ROWS_CAP}, newest first) or an
 * `?ids=` lookup (bounded by the id list itself).
 */
function wantsArray(query: { page?: string }, all: boolean, ids: string[] | null): boolean {
  return query.page === undefined && (all || ids !== null);
}

/** Drafts matching the non-status filters — the number behind the "Drafts only" chip. */
async function countDrafts(app: FastifyInstance, conditions: SQL[]): Promise<number> {
  const [r] = await app.db
    .select({ count: count() })
    .from(transactions)
    .where(and(...conditions, eq(transactions.status, "draft")));
  return Number(r?.count ?? 0);
}

/** Per-month transaction counts (`YYYY-MM` in UTC -> count) for the filtered set. */
async function countMonths(
  app: FastifyInstance,
  conditions: SQL[],
): Promise<Record<string, number>> {
  const monthExpr = sql<string>`to_char(${transactions.executedAt} AT TIME ZONE 'UTC', 'YYYY-MM')`;
  const rows = await app.db
    .select({
      month: monthExpr,
      count: count(),
    })
    .from(transactions)
    .where(and(...conditions))
    .groupBy(monthExpr);
  const out: Record<string, number> = {};
  for (const r of rows) {
    out[r.month] = Number(r.count);
  }
  return out;
}

/**
 * `?all=1&fields=ids` — just `{ id, portfolioId, status }` for every matching row (capped
 * at {@link ALL_ROWS_CAP}), skipping enrichment. Backs "select all N matching": the bulk
 * endpoints take id lists, and enriching thousands of rows only to read their ids is waste.
 */
async function selectKeys(app: FastifyInstance, conditions: SQL[]) {
  const fetched = await app.db
    .select({
      id: transactions.id,
      portfolioId: transactions.portfolioId,
      status: transactions.status,
    })
    .from(transactions)
    .where(and(...conditions))
    .orderBy(desc(transactions.executedAt), desc(transactions.id))
    .limit(ALL_ROWS_CAP + 1);
  const truncated = fetched.length > ALL_ROWS_CAP;
  return { rows: truncated ? fetched.slice(0, ALL_ROWS_CAP) : fetched, truncated };
}

/**
 * The list routes' filters (`ids`, `instrumentId`, `type`, `year`, `q`) as SQL conditions, shared
 * by `/portfolios/:id/transactions`, `/networth/transactions` and their CSV exports, so an export
 * contains exactly the rows the list shows for the same query.
 */
export function listFilterConditions(f: {
  ids: string[] | null;
  instrumentId?: string;
  type?: string;
  year?: number | null;
  q?: string;
}): SQL[] {
  const out: SQL[] = [];
  if (f.ids) out.push(inArray(transactions.id, f.ids));
  if (f.instrumentId) out.push(eq(transactions.instrumentId, f.instrumentId));
  if (f.type === "buy") out.push(inArray(transactions.type, ACQUISITION_TYPES));
  if (f.type === "sell") out.push(eq(transactions.type, "sell"));
  if (f.type === "income") out.push(inArray(transactions.type, INCOME_TYPES));
  if (f.year != null) {
    const { start, end } = yearRange(f.year);
    out.push(gte(transactions.executedAt, start), lt(transactions.executedAt, end));
  }
  if (f.q) {
    out.push(sql`(
      ${transactions.description}::text ILIKE '%' || ${f.q} || '%'
      OR ${transactions.type}::text ILIKE '%' || ${f.q} || '%'
      OR ${transactions.kind}::text ILIKE '%' || ${f.q} || '%'
      OR ${transactions.source}::text ILIKE '%' || ${f.q} || '%'
      OR ${transactions.currency}::text ILIKE '%' || ${f.q} || '%'
      OR ${transactions.instrumentId} IN (SELECT id FROM instruments WHERE symbol::text ILIKE '%' || ${f.q} || '%' OR name::text ILIKE '%' || ${f.q} || '%')
    )`);
  }
  return out;
}

/** The fee filter of a list query: `hasFees=true` (any cost) or `feeKind=<kind>` (one kind). */
export type FeeFilter = { kind: FeeKind | null };

/**
 * Parse `hasFees` / `feeKind`. `feeKind` implies `hasFees`. Null when neither is set (or
 * `hasFees=false`); `"invalid"` for an unknown kind or a `hasFees` that is not a boolean (a 400,
 * never silently ignored: the caller would page through every row).
 */
export function parseFeeFilter(q: {
  hasFees?: string;
  feeKind?: string;
}): FeeFilter | null | "invalid" {
  // An empty value is absent, as an empty `year` is (a select's empty option).
  if (q.feeKind !== undefined && q.feeKind !== "") {
    return (FEE_KINDS as readonly string[]).includes(q.feeKind)
      ? { kind: q.feeKind as FeeKind }
      : "invalid";
  }
  if (q.hasFees === undefined || q.hasFees === "") return null;
  const v = q.hasFees.toLowerCase();
  if (v === "true" || v === "1") return { kind: null };
  if (v === "false" || v === "0") return null;
  return "invalid";
}

/** Cache-key part of a fee filter. */
export const feeFilterKey = (f: FeeFilter | null) => (f ? `fees:${f.kind ?? "any"}` : "");

/**
 * The rows within `conditions` that carry a cost (any part of `filter.kind`), as one id condition.
 * Each row is classified by the fees report's own classifier (`feeParts`), so the list, its export
 * and `/fees` agree on what a fee row is: a row matches a kind when any of its cost parts has it
 * (a loan `fee` leg with its own `fees` matches both `financing` and `other`), the same parts the
 * report sums. SQL only narrows the candidates to rows that can carry one (a non-zero `fees`, or a
 * `fee` row, whose cost is its price) and reads only the columns `feeParts` needs.
 */
export async function feeFilterCondition(
  app: FastifyInstance,
  conditions: SQL[],
  filter: FeeFilter,
): Promise<SQL> {
  const candidates = await app.db
    .select({
      id: transactions.id,
      type: transactions.type,
      price: transactions.price,
      fees: transactions.fees,
      status: transactions.status,
      loanId: transactions.loanId,
      savingsPlanId: transactions.savingsPlanId,
    })
    .from(transactions)
    .where(and(...conditions, or(sql`${transactions.fees} <> 0`, eq(transactions.type, "fee"))));
  const ids = candidates
    .filter((r) => {
      const kinds = rowFeeKinds(r);
      return filter.kind === null ? kinds.length > 0 : kinds.includes(filter.kind);
    })
    .map((r) => r.id);
  if (ids.length === 0) return sql`false`;
  // One bind parameter for any number of ids: `inArray` (or interpolating the array) takes one per
  // id, which fails past the driver's limit of 65,535.
  return sql`${transactions.id} = ANY(string_to_array(${ids.join(",")}, ',')::uuid[])`;
}

/** `conditions` narrowed by the fee filter, or unchanged without one. */
export async function withFeeCondition(
  app: FastifyInstance,
  conditions: SQL[],
  filter: FeeFilter | null,
): Promise<SQL[]> {
  return filter ? [...conditions, await feeFilterCondition(app, conditions, filter)] : conditions;
}

export function registerListRoutes(app: FastifyInstance) {
  app.get<{
    Params: { portfolioId: string };
    Querystring: {
      convertTo?: string;
      page?: string;
      pageSize?: string;
      type?: string;
      year?: string;
      q?: string;
      ids?: string;
      instrumentId?: string;
      hasFees?: string;
      feeKind?: string;
      status?: string;
      fields?: string;
      all?: string;
    };
  }>(
    "/portfolios/:portfolioId/transactions",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const t0 = performance.now();
      const portfolioName = request.portfolio.name;
      const { page, pageSize, all } = parsePagination({
        page: request.query.page,
        pageSize: request.query.pageSize,
        all: request.query.all,
      });

      const convertTo = request.query.convertTo;
      const typeFilter = request.query.type;
      const yearFilter = request.query.year;
      const year = parseYear(yearFilter);
      if (year === "invalid") return reply.code(400).send({ error: "invalid_year" });
      const searchQuery = request.query.q;
      const idsFilter = parseIdsParam(request.query.ids);
      const instrumentIdFilter = request.query.instrumentId;
      const draftsOnly = request.query.status === "draft";
      const paginate = !wantsArray(request.query, all, idsFilter);

      const conditions = [eq(transactions.portfolioId, request.params.portfolioId)];
      // The portfolio's cash boundary decides whether the pure cash rows are part of the
      // transaction view. An invest-only portfolio shows the securities ledger; the rows
      // themselves are always stored (and always counted by the tax/anomaly/summary
      // derivations, which read the database directly).
      const cashOutside = request.portfolio.cashCounted ? [] : [request.params.portfolioId];
      // An explicit `ids` lookup (a drill-down from a figure that counts the row, e.g. a taxed
      // cash row in the tax summary's withheld buckets) returns those rows whatever the boundary.
      const cashCondition = idsFilter ? undefined : hideCashRows(cashOutside);
      if (cashCondition) conditions.push(cashCondition);
      conditions.push(
        ...listFilterConditions({
          ids: idsFilter,
          instrumentId: instrumentIdFilter,
          type: typeFilter,
          year,
          q: searchQuery,
        }),
      );
      const feeFilter = parseFeeFilter(request.query);
      if (feeFilter === "invalid") return reply.code(400).send({ error: "invalid_fee_kind" });

      // Resolving the fee filter queries every candidate row, so a cached page does it inside the
      // cache's compute. Rows/total honour the draft filter; the summary and `draftCount` do not
      // (the chip count is "drafts matching the other filters", the summary is confirmed rows only).
      const resolveConditions = async () => {
        const filtered = await withFeeCondition(app, conditions, feeFilter);
        const rows = draftsOnly ? [...filtered, eq(transactions.status, "draft")] : filtered;
        return { conditions: filtered, rowConditions: rows };
      };

      if (paginate) {
        const ck = cacheKey(
          "transactions",
          request.params.portfolioId,
          page,
          pageSize,
          convertTo || "",
          typeFilter || "",
          yearFilter || "",
          searchQuery || "",
          instrumentIdFilter || "",
          idsFilter?.join(",") ?? "",
          draftsOnly ? "draft" : "",
          feeFilterKey(feeFilter),
          request.portfolio.baseCurrency,
          // The boundary decides which rows the list contains — it has to be part of the
          // key, or flipping the toggle would serve the previous set from the cache.
          request.portfolio.cashCounted ? "cash-in" : "cash-out",
        );
        const cached = await withDerivationCache(transactionsCache, ck, async () => {
          const { conditions, rowConditions } = await resolveConditions();
          const [merged, summaryRows, monthCounts, draftCount] = await Promise.all([
            app.db
              .select({
                ...getTableColumns(transactions),
                __total: sql<number>`count(*) over ()`,
              })
              .from(transactions)
              .where(and(...rowConditions))
              .orderBy(desc(transactions.executedAt), desc(transactions.id))
              .limit(pageSize)
              .offset((page - 1) * pageSize),
            // The summary always folds to the portfolio's own baseCurrency, independent of
            // `convertTo` (which only tags rows with a client-side display rate, #465) —
            // no current caller requests the summary in a different currency.
            computeConvertedSummary(
              app,
              summaryConditions(conditions),
              request.portfolio.baseCurrency,
              request.log,
            ),
            countMonths(app, rowConditions),
            countDrafts(app, conditions),
          ]);

          let cnt: number;
          let _rows: (typeof transactions.$inferSelect)[];
          if (merged.length > 0) {
            cnt = Number(merged[0].__total);
            _rows = merged.map(({ __total, ...r }) => r);
          } else {
            cnt = await app.db
              .select({ count: count() })
              .from(transactions)
              .where(and(...rowConditions))
              .then((r) => Number(r[0].count));
            _rows = [];
          }
          const enriched = await enrichRows(
            app,
            _rows,
            cnt,
            summaryRows,
            portfolioName,
            request.params.portfolioId,
            convertTo,
            paginate,
            page,
            request.log,
            t0,
          );
          return { ...enriched, monthCounts, draftCount };
        });
        const yearConditions = [eq(transactions.portfolioId, request.params.portfolioId)];
        if (instrumentIdFilter)
          yearConditions.push(eq(transactions.instrumentId, instrumentIdFilter));
        const years = await app.db
          .select({ year: sql<number>`DISTINCT EXTRACT(YEAR FROM ${transactions.executedAt})` })
          .from(transactions)
          .where(and(...yearConditions))
          .orderBy(sql`1 DESC`);
        const yearList = years.map((r) => String(r.year));
        return {
          rows: cached.rows,
          total: cached.total,
          summary: cached.summary,
          years: yearList,
          draftCount: cached.draftCount,
          monthCounts: cached.monthCounts,
        };
      }

      const { rowConditions } = await resolveConditions();
      if (request.query.fields === "ids") {
        const keys = await selectKeys(app, rowConditions);
        if (keys.truncated) reply.header("x-result-truncated", String(ALL_ROWS_CAP));
        return keys.rows;
      }

      const fetched = await app.db
        .select()
        .from(transactions)
        .where(and(...rowConditions))
        .orderBy(desc(transactions.executedAt), desc(transactions.id))
        .limit(ALL_ROWS_CAP + 1);
      const truncated = fetched.length > ALL_ROWS_CAP;
      const rows = truncated ? fetched.slice(0, ALL_ROWS_CAP) : fetched;
      if (truncated) reply.header("x-result-truncated", String(ALL_ROWS_CAP));
      const result = await enrichRows(
        app,
        rows,
        rows.length,
        undefined,
        portfolioName,
        request.params.portfolioId,
        convertTo,
        paginate,
        page,
        request.log,
        t0,
      );
      return result.rows;
    },
  );

  app.get<{
    Querystring: {
      page?: string;
      pageSize?: string;
      type?: string;
      year?: string;
      q?: string;
      ids?: string;
      instrumentId?: string;
      hasFees?: string;
      feeKind?: string;
      status?: string;
      fields?: string;
      all?: string;
    };
  }>("/networth/transactions", { preHandler: app.authenticate }, async (request, reply) => {
    request.timingName = "GET /networth/transactions";
    const id = request.userId;
    const { page, pageSize, all } = parsePagination({
      page: request.query.page,
      pageSize: request.query.pageSize,
      all: request.query.all,
    });
    const typeFilter = request.query.type;
    const yearFilter = request.query.year;
    const year = parseYear(yearFilter);
    if (year === "invalid") return reply.code(400).send({ error: "invalid_year" });
    const searchQuery = request.query.q;
    const idsFilter = parseIdsParam(request.query.ids);
    const instrumentIdFilter = request.query.instrumentId;
    const draftsOnly = request.query.status === "draft";
    const paginate = !wantsArray(request.query, all, idsFilter);

    const [pfs, [u]] = await Promise.all([
      app.db
        .select({
          id: portfolios.id,
          name: portfolios.name,
          baseCurrency: portfolios.baseCurrency,
          cashCounted: portfolios.cashCounted,
        })
        .from(portfolios)
        .where(eq(portfolios.userId, id)),
      app.db
        .select({ displayCurrency: users.displayCurrency })
        .from(users)
        .where(eq(users.id, id))
        .limit(1),
    ]);
    if (pfs.length === 0)
      return paginate ? { rows: [], total: 0, draftCount: 0, monthCounts: {} } : [];

    const displayCurrency = u?.displayCurrency ?? "IDR";
    const pfIds = pfs.map((p) => p.id);
    const nameById = new Map(pfs.map((p) => [p.id, p.name]));

    const conditions = [inArray(transactions.portfolioId, pfIds)];
    // Each portfolio's own boundary decides whether its cash rows are part of the view —
    // a networth scope spans portfolios that may disagree.
    const cashOutsideIds = pfs.filter((p) => !p.cashCounted).map((p) => p.id);
    // An explicit `ids` lookup returns those rows whatever each portfolio's boundary (see above).
    const cashCondition = idsFilter ? undefined : hideCashRows(cashOutsideIds);
    if (cashCondition) conditions.push(cashCondition);
    conditions.push(
      ...listFilterConditions({
        ids: idsFilter,
        instrumentId: instrumentIdFilter,
        type: typeFilter,
        year,
        q: searchQuery,
      }),
    );
    const feeFilter = parseFeeFilter(request.query);
    if (feeFilter === "invalid") return reply.code(400).send({ error: "invalid_fee_kind" });

    // As in the portfolio list: a cached page resolves the fee filter only on a miss.
    const resolveConditions = async () => {
      const filtered = await withFeeCondition(app, conditions, feeFilter);
      const rows = draftsOnly ? [...filtered, eq(transactions.status, "draft")] : filtered;
      return { conditions: filtered, rowConditions: rows };
    };

    if (paginate) {
      const ck = cacheKey(
        id,
        "networth",
        page,
        pageSize,
        typeFilter ?? "",
        yearFilter ?? "",
        searchQuery ?? "",
        instrumentIdFilter ?? "",
        idsFilter?.join(",") ?? "",
        draftsOnly ? "draft" : "",
        feeFilterKey(feeFilter),
        displayCurrency,
        // The boundary decides which rows the list contains — it has to be part of the key,
        // or flipping a portfolio's toggle would serve the previous set from the cache.
        [...cashOutsideIds].sort().join(","),
      );
      const cached = await withDerivationCache(networthTransactionsCache, ck, async () => {
        const { conditions, rowConditions } = await resolveConditions();
        const [merged, summaryRows, monthCounts, draftCount] = await Promise.all([
          app.db
            .select({
              ...getTableColumns(transactions),
              __total: sql<number>`count(*) over ()`,
            })
            .from(transactions)
            .where(and(...rowConditions))
            .orderBy(desc(transactions.executedAt), desc(transactions.id))
            .limit(pageSize)
            .offset((page - 1) * pageSize),
          computeConvertedSummary(app, summaryConditions(conditions), displayCurrency, request.log),
          countMonths(app, rowConditions),
          countDrafts(app, conditions),
        ]);

        let total: number;
        let rows: (typeof transactions.$inferSelect)[];
        if (merged.length > 0) {
          total = Number(merged[0].__total);
          rows = merged.map(({ __total, ...r }) => r);
        } else {
          total = await app.db
            .select({ count: count() })
            .from(transactions)
            .where(and(...rowConditions))
            .then((r) => Number(r[0].count));
          rows = [];
        }
        const enriched = await enrichAggregateRows(app, rows, nameById, request.log);
        return { rows: enriched, total, summary: summaryRows, monthCounts, draftCount };
      });
      const yearConditions = [inArray(transactions.portfolioId, pfIds)];
      if (instrumentIdFilter)
        yearConditions.push(eq(transactions.instrumentId, instrumentIdFilter));
      const years = await app.db
        .select({ year: sql<number>`DISTINCT EXTRACT(YEAR FROM ${transactions.executedAt})` })
        .from(transactions)
        .where(and(...yearConditions))
        .orderBy(sql`1 DESC`);
      const yearList = years.map((r) => String(r.year));
      request.timingMeta = {
        page,
        pageSize,
        total: cached.total,
        portfolioCount: pfs.length,
      };
      return {
        rows: cached.rows,
        total: cached.total,
        summary: cached.summary,
        years: yearList,
        draftCount: cached.draftCount,
        monthCounts: cached.monthCounts,
      };
    }

    const { rowConditions } = await resolveConditions();
    if (request.query.fields === "ids") {
      const keys = await selectKeys(app, rowConditions);
      if (keys.truncated) reply.header("x-result-truncated", String(ALL_ROWS_CAP));
      return keys.rows;
    }

    const fetched = await app.db
      .select()
      .from(transactions)
      .where(and(...rowConditions))
      .orderBy(desc(transactions.executedAt), desc(transactions.id))
      .limit(ALL_ROWS_CAP + 1);
    const truncated = fetched.length > ALL_ROWS_CAP;
    const rows = truncated ? fetched.slice(0, ALL_ROWS_CAP) : fetched;
    if (truncated) reply.header("x-result-truncated", String(ALL_ROWS_CAP));
    const enriched = await enrichAggregateRows(app, rows, nameById, request.log);
    request.timingMeta = {
      rowCount: rows.length,
      portfolioCount: pfs.length,
    };
    return enriched;
  });
}
