import type { FastifyInstance } from "fastify";
import { and, eq, inArray } from "drizzle-orm";
import { accountHolders, portfolios, transactions, users } from "@portfolio/db";
import { feesReport, toDateKey, type CoreTransaction } from "@portfolio/core";
import { currentFxMissing } from "../../lib/fx-missing.js";
import { getFxRatesForDates, makeFxRateFn } from "../../services/fx.js";
import { toCoreTxns } from "../../services/tx-core.js";
import type { PortfolioParams } from "./shared.js";

/**
 * The confirmed transactions of `portfolioIds` (callers pass ids already owned by the user), per
 * portfolio. `toCoreTxns` drops drafts and archived rows, the set every derivation reads. No
 * valuation: the report needs no quotes, and a valuation would record today's FX misses.
 */
async function loadBooks(app: FastifyInstance, portfolioIds: string[]) {
  if (portfolioIds.length === 0) return [];
  const rows = await app.db
    .select()
    .from(transactions)
    .where(inArray(transactions.portfolioId, portfolioIds))
    .orderBy(transactions.executedAt, transactions.id);
  const byPortfolio = new Map<string, typeof rows>(portfolioIds.map((id) => [id, []]));
  for (const r of rows) byPortfolio.get(r.portfolioId)?.push(r);
  return portfolioIds.map((portfolioId) => ({
    portfolioId,
    transactions: toCoreTxns(byPortfolio.get(portfolioId)!),
  }));
}

/**
 * Fees and costs (docs/fees.md) for `books`, in `currency`. One FX load for every currency and
 * transaction day of the request (`getFxRatesForDates`, the request's default provider, so a
 * read-scoped PAT reads cached rates only); each row converts at its own date, as the
 * transaction summary's Invested/Proceeds do. A missing rate leaves the row out of the converted
 * figures and names the currency in the request's `fxMissingCurrencies`.
 */
async function feesFor(
  app: FastifyInstance,
  books: { portfolioId: string; transactions: CoreTransaction[] }[],
  currency: string,
  year: number | null = null,
) {
  const currencies = new Set<string>();
  const days = new Set<string>();
  for (const b of books) {
    for (const t of b.transactions) {
      currencies.add(t.currency);
      days.add(toDateKey(t.executedAt));
    }
  }
  const ratesByDay = await getFxRatesForDates(app.db, [...currencies], currency, [...days]);
  const fxByDay = new Map<string, ReturnType<typeof makeFxRateFn>>();
  const report = feesReport({
    books,
    currency,
    year,
    fxOn: (day) => {
      let fx = fxByDay.get(day);
      if (!fx) {
        fx = makeFxRateFn(ratesByDay.get(day) ?? {}, currency);
        fxByDay.set(day, fx);
      }
      return fx;
    },
  });
  // Always present (empty when every rate was there), so the field is part of the contract.
  return { ...report, fxMissingCurrencies: currentFxMissing() };
}

/** The fees report of `portfolioIds` (already owned by the caller) in `currency`: what the fees
 *  routes return, for a caller that needs the same figures (the year ledger). */
export async function feesReportFor(
  app: FastifyInstance,
  portfolioIds: string[],
  currency: string,
) {
  return feesFor(app, await loadBooks(app, portfolioIds), currency);
}

/** `?year=`: a four-digit year narrows the breakdowns; absent = lifetime; anything else is a 400. */
function parseYear(raw: string | undefined): number | null | "invalid" {
  if (raw === undefined || raw === "") return null;
  return /^\d{4}$/.test(raw) ? Number(raw) : "invalid";
}

export function registerFeesRoutes(app: FastifyInstance) {
  /**
   * GET /networth/fees?holderId=&year=
   * Costs across every portfolio of the user (or of one account holder), in the display
   * currency: per year, per depot, per instrument and per transaction currency, by kind.
   */
  app.get<{ Querystring: { holderId?: string; year?: string } }>(
    "/networth/fees",
    { preHandler: app.authenticate },
    async (request, reply) => {
      request.timingName = "GET /networth/fees";
      const id = request.userId;
      const { holderId } = request.query;
      const year = parseYear(request.query.year);
      if (year === "invalid") return reply.code(400).send({ error: "invalid_year" });
      const [u] = await app.db
        .select({ displayCurrency: users.displayCurrency })
        .from(users)
        .where(eq(users.id, id))
        .limit(1);
      const display = u?.displayCurrency ?? "IDR";

      if (holderId != null) {
        const [holder] = await app.db
          .select({ id: accountHolders.id })
          .from(accountHolders)
          .where(and(eq(accountHolders.id, holderId), eq(accountHolders.userId, id)))
          .limit(1);
        if (!holder) return reply.code(404).send({ error: "holder_not_found" });
      }

      const pfs = await app.db
        .select({ id: portfolios.id })
        .from(portfolios)
        .where(
          holderId != null
            ? and(eq(portfolios.userId, id), eq(portfolios.accountHolderId, holderId))
            : eq(portfolios.userId, id),
        );
      const books = await loadBooks(
        app,
        pfs.map((p) => p.id),
      );
      request.timingMeta = { portfolioCount: pfs.length };
      return feesFor(app, books, display, year);
    },
  );

  /** GET /portfolios/:portfolioId/fees?year= — the same for one portfolio, in its base currency. */
  app.get<{ Params: PortfolioParams; Querystring: { year?: string } }>(
    "/portfolios/:portfolioId/fees",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      request.timingName = "GET /portfolios/:id/fees";
      const { portfolioId } = request.params;
      const portfolio = request.portfolio;
      const year = parseYear(request.query.year);
      if (year === "invalid") return reply.code(400).send({ error: "invalid_year" });
      return feesFor(app, await loadBooks(app, [portfolioId]), portfolio.baseCurrency, year);
    },
  );
}
