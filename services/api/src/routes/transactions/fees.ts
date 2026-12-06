import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { accountHolders, portfolios, users } from "@portfolio/db";
import { feesReport, toDateKey, type CoreTransaction } from "@portfolio/core";
import { mapPool } from "../../lib/promise-pool.js";
import { currentFxMissing } from "../../lib/fx-missing.js";
import { getFxRatesForDates, makeFxRateFn } from "../../services/fx.js";
import { loadValuation, PORTFOLIO_VALUATION_CONCURRENCY, type PortfolioParams } from "./shared.js";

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

export function registerFeesRoutes(app: FastifyInstance) {
  /**
   * GET /networth/fees?holderId=
   * Costs across every portfolio of the user (or of one account holder), in the display
   * currency: per year, per depot, per instrument and per transaction currency, by kind.
   */
  app.get<{ Querystring: { holderId?: string } }>(
    "/networth/fees",
    { preHandler: app.authenticate },
    async (request, reply) => {
      request.timingName = "GET /networth/fees";
      const id = request.userId;
      const { holderId } = request.query;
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
        .select({ id: portfolios.id, cashCounted: portfolios.cashCounted })
        .from(portfolios)
        .where(
          holderId != null
            ? and(eq(portfolios.userId, id), eq(portfolios.accountHolderId, holderId))
            : eq(portfolios.userId, id),
        );
      // The valuation's confirmed transactions (drafts and archived rows never count), cached.
      const books = await mapPool(pfs, PORTFOLIO_VALUATION_CONCURRENCY, async (p) => ({
        portfolioId: p.id,
        transactions: (await loadValuation(app, p.id, display, undefined, p.cashCounted)).coreTxns,
      }));
      request.timingMeta = { portfolioCount: pfs.length };
      return feesFor(app, books, display);
    },
  );

  /** GET /portfolios/:portfolioId/fees — the same for one portfolio, in its base currency. */
  app.get<{ Params: PortfolioParams }>(
    "/portfolios/:portfolioId/fees",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request) => {
      request.timingName = "GET /portfolios/:id/fees";
      const { portfolioId } = request.params;
      const portfolio = request.portfolio;
      const { coreTxns } = await loadValuation(
        app,
        portfolioId,
        portfolio.baseCurrency,
        undefined,
        portfolio.cashCounted,
      );
      return feesFor(app, [{ portfolioId, transactions: coreTxns }], portfolio.baseCurrency);
    },
  );
}
