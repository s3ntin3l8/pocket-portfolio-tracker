import type { FastifyInstance } from "fastify";
import { Decimal } from "decimal.js";
import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import { accountHolders, portfolios, transactions, users } from "@portfolio/db";
import {
  toDateKey,
  type CoreTransaction,
  type PortfolioSummary,
  aggregatePortfolios,
  incomeFlow,
  INCOME_TYPES,
} from "@portfolio/core";
import { mapPool } from "../../lib/promise-pool.js";
import { valuationNow } from "../../lib/valuation-now.js";

import {
  instrumentMeta,
  parseYear,
  yearRange,
  PORTFOLIO_VALUATION_CONCURRENCY,
  loadValuation,
  resolveCostBasisMode,
  type PortfolioParams,
} from "./shared.js";
import { buildIncomeStats } from "./income-helpers.js";
import { rowFeeKind } from "../../services/tx-core.js";

/** One depot's income rows of a UTC year, newest first: `/income-year` and `/tax/detail`. */
export async function incomeYearRows(app: FastifyInstance, portfolioId: string, year: number) {
  const { start, end } = yearRange(year);
  return app.db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.portfolioId, portfolioId),
        inArray(transactions.type, INCOME_TYPES),
        gte(transactions.executedAt, start),
        lt(transactions.executedAt, end),
      ),
    )
    .orderBy(desc(transactions.executedAt));
}

export function registerIncomeRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { holderId?: string; eventsYear?: string; costBasis?: string } }>(
    "/networth/income",
    { preHandler: app.authenticate },
    async (request, reply) => {
      request.timingName = "GET /networth/income";
      const id = request.userId;
      const { holderId, eventsYear } = request.query;
      const [u] = await app.db
        .select({ displayCurrency: users.displayCurrency })
        .from(users)
        .where(eq(users.id, id))
        .limit(1);
      const display = u?.displayCurrency ?? "IDR";

      if (holderId != null) {
        const [holder] = await app.db
          .select()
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

      const costBasisMode = await resolveCostBasisMode(app, id, request.query);
      const perPortfolio = await mapPool(pfs, PORTFOLIO_VALUATION_CONCURRENCY, async (p) => {
        const { coreTxns, summary } = await loadValuation(
          app,
          p.id,
          display,
          costBasisMode,
          p.cashCounted,
        );
        return { portfolioId: p.id, coreTxns, summary };
      });

      const txPortfolioId = new Map<string, string>();
      for (const { portfolioId, coreTxns } of perPortfolio) {
        for (const t of coreTxns) {
          if (t.id) txPortfolioId.set(t.id, portfolioId);
        }
      }

      if (eventsYear) {
        const targetYear = parseInt(eventsYear, 10);
        const meta = await instrumentMeta(app, [
          ...new Set(
            perPortfolio
              .flatMap((p) => p.coreTxns)
              .filter((t) => t.type === "dividend" || t.type === "coupon")
              .map((t) => t.instrumentId)
              .filter(Boolean),
          ),
        ] as string[]);
        const events = perPortfolio
          .flatMap((p) => p.coreTxns)
          .filter(
            (t) =>
              (t.type === "dividend" || t.type === "coupon") &&
              t.executedAt.getUTCFullYear() === targetYear,
          )
          .map((t) => {
            const im = t.instrumentId ? meta.get(t.instrumentId) : undefined;
            return {
              transactionId: t.id ?? null,
              portfolioId: (t.id && txPortfolioId.get(t.id)) ?? null,
              instrumentId: t.instrumentId,
              symbol: im?.symbol ?? null,
              name: im?.name ?? null,
              displayName: im?.displayName ?? null,
              type: t.type,
              date: toDateKey(t.executedAt),
              // Net cash amount, the same as the default response's events (`incomeFlow`).
              amount: incomeFlow(t).toString(),
              // Native currency; omitted when the row stored no tax (or zero).
              tax: t.tax != null && !new Decimal(t.tax).isZero() ? t.tax : undefined,
              currency: t.currency,
              perShare: null as string | null,
              quantity: null as string | null,
            };
          })
          .sort((a, b) => b.date.localeCompare(a.date));
        request.timingName = "GET /networth/income (eventsYear)";
        request.timingMeta = {
          portfolioCount: pfs.length,
          targetYear,
          eventCount: events.length,
        };
        return { displayCurrency: display, events };
      }

      request.timingMeta = { portfolioCount: pfs.length };
      return incomeStatsOf(app, perPortfolio, display, txPortfolioId);
    },
  );

  app.get<{ Params: PortfolioParams; Querystring: { costBasis?: string } }>(
    "/portfolios/:portfolioId/income",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request) => {
      const { portfolioId } = request.params;
      const portfolio = request.portfolio;
      const costBasisMode = await resolveCostBasisMode(app, request.userId, request.query);
      const { coreTxns, summary } = await loadValuation(
        app,
        portfolioId,
        portfolio.baseCurrency,
        costBasisMode,
        portfolio.cashCounted,
      );
      const result = buildIncomeStats(
        app,
        coreTxns,
        summary,
        portfolio.baseCurrency,
        () => portfolioId,
      );
      request.timingName = "GET /portfolios/:id/income";
      request.timingMeta = {
        portfolioId,
      };
      return result;
    },
  );

  app.get<{
    Params: PortfolioParams;
    Querystring: { year?: string };
  }>(
    "/portfolios/:portfolioId/income-year",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request, reply) => {
      const parsedYear = parseYear(request.query.year);
      if (parsedYear === "invalid") return reply.code(400).send({ error: "invalid_year" });
      const year = parsedYear ?? valuationNow().getUTCFullYear();
      const rows = await incomeYearRows(app, request.params.portfolioId, year);

      // The api-client's Transaction shape: the tax page labels each income row by
      // `instrument.symbol`, and without it fell back to a truncated instrument id.
      const meta = await instrumentMeta(
        app,
        rows.map((r) => r.instrumentId),
      );
      return rows.map((r) => ({
        ...r,
        // The same row shape as the transaction lists (docs/fees.md).
        feeKind: rowFeeKind(r),
        instrument: r.instrumentId ? (meta.get(r.instrumentId) ?? null) : null,
      }));
    },
  );
}

type IncomeBook = { portfolioId: string; coreTxns: CoreTransaction[]; summary: PortfolioSummary };

function incomeStatsOf(
  app: FastifyInstance,
  perPortfolio: IncomeBook[],
  display: string,
  txPortfolioId: Map<string, string>,
) {
  const summaries = perPortfolio.map((r) => r.summary);
  const allTxns: CoreTransaction[] = perPortfolio.flatMap((r) => r.coreTxns);
  const aggregated = aggregatePortfolios(summaries, display);
  return buildIncomeStats(app, allTxns, aggregated, display, (txId) => txPortfolioId.get(txId));
}

/**
 * `/networth/income`'s figures for `pfs` in `display` (without `eventsYear`): the same valuations
 * and the same `buildIncomeStats`. The year ledger reads its `byYear` from here.
 */
export async function networthIncomeStats(
  app: FastifyInstance,
  pfs: { id: string; cashCounted: boolean }[],
  display: string,
  /**
   * The valuation's cost-basis mode, resolved by the caller. The income sums
   * (`byYear`, totals) do not depend on it — only the yields' cost side does.
   */
  costBasisMode?: Parameters<typeof loadValuation>[3],
) {
  const perPortfolio = await mapPool(pfs, PORTFOLIO_VALUATION_CONCURRENCY, async (p) => {
    const { coreTxns, summary } = await loadValuation(
      app,
      p.id,
      display,
      costBasisMode,
      p.cashCounted,
    );
    return { portfolioId: p.id, coreTxns, summary };
  });
  const txPortfolioId = new Map<string, string>();
  for (const { portfolioId, coreTxns } of perPortfolio) {
    for (const t of coreTxns) if (t.id) txPortfolioId.set(t.id, portfolioId);
  }
  return incomeStatsOf(app, perPortfolio, display, txPortfolioId);
}
