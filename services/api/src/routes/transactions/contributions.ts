import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { accountHolders, portfolios, users, userPreferences } from "@portfolio/db";
import { getFxRates, makeFxRateFn } from "../../services/fx.js";
import {
  type CoreTransaction,
  type CorporateAction,
  type PortfolioSummary,
  mergeContributionStats,
  aggregatePortfolios,
  contributionStats,
  type CashFlowPoint,
  partitionConvertible,
} from "@portfolio/core";
import { cacheKey } from "../helpers.js";
import type { PortfolioParams } from "./shared.js";
import {
  buildContributions,
  boundaryFlows,
  excludeFxMissingInstruments,
  loadValuation,
  networthContributionsCache,
  enrichContributions,
  PORTFOLIO_VALUATION_CONCURRENCY,
  resolveCostBasisMode,
} from "./shared.js";
import { mapPool } from "../../lib/promise-pool.js";
import { withDerivationCache } from "../../lib/derivation-cache.js";

export function registerContributionsRoutes(app: FastifyInstance) {
  // Contribution analytics for a single portfolio (in its base currency).
  app.get<{ Params: PortfolioParams }>(
    "/portfolios/:portfolioId/contributions",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request) => {
      const id = request.userId;
      const { portfolioId } = request.params;
      const portfolio = request.portfolio;
      const costBasisMode = await resolveCostBasisMode(app, id);
      const [pref] = await app.db
        .select({ retirementAge: userPreferences.retirementAge })
        .from(userPreferences)
        .where(eq(userPreferences.userId, id))
        .limit(1);
      const { coreTxns, summary, corporateActions } = await loadValuation(
        app,
        portfolioId,
        portfolio.baseCurrency,
        costBasisMode,
        portfolio.cashCounted,
      );
      const result = buildContributions(
        app,
        coreTxns,
        summary,
        portfolio.baseCurrency,
        portfolio.birthYear,
        portfolio.portfolioType === "child" ? "child" : "standard",
        portfolio.cashCounted ? "inside" : "outside",
        pref?.retirementAge ?? null,
        corporateActions,
      );
      request.timingName = "GET /portfolios/:id/contributions";
      request.timingMeta = { portfolioId };
      return result;
    },
  );

  // Aggregate contribution analytics across all of the user's portfolios (or a holder
  // subset), in their display currency. Optional `holderId` narrows the result to
  // portfolios linked to that account holder and seeds `birthYear`/`portfolioType` from
  // the holder so the child-savings forecast panel works correctly.
  app.get<{ Querystring: { holderId?: string } }>(
    "/networth/contributions",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const id = request.userId;
      const { holderId } = request.query;
      const [u] = await app.db
        .select({ displayCurrency: users.displayCurrency })
        .from(users)
        .where(eq(users.id, id))
        .limit(1);
      const display = u?.displayCurrency ?? "IDR";

      const [prefs] = await app.db
        .select({ retirementAge: userPreferences.retirementAge })
        .from(userPreferences)
        .where(eq(userPreferences.userId, id))
        .limit(1);
      const retirementAge = prefs?.retirementAge ?? null;

      let holderBirthYear: number | null = null;
      let holderPortfolioType: "standard" | "child" = "standard";
      if (holderId != null) {
        const [holder] = await app.db
          .select()
          .from(accountHolders)
          .where(and(eq(accountHolders.id, holderId), eq(accountHolders.userId, id)))
          .limit(1);
        if (!holder) return reply.code(404).send({ error: "holder_not_found" });
        holderBirthYear = holder.birthYear;
        holderPortfolioType = holder.type === "child" ? "child" : "standard";
      } else {
        // Default to the "self" holder's birth year for the all-portfolios view.
        const [selfHolder] = await app.db
          .select({ birthYear: accountHolders.birthYear })
          .from(accountHolders)
          .where(and(eq(accountHolders.userId, id), eq(accountHolders.type, "self")))
          .limit(1);
        holderBirthYear = selfHolder?.birthYear ?? null;
      }

      const pfs = await app.db
        .select({ id: portfolios.id, cashCounted: portfolios.cashCounted })
        .from(portfolios)
        .where(
          holderId != null
            ? and(eq(portfolios.userId, id), eq(portfolios.accountHolderId, holderId))
            : eq(portfolios.userId, id),
        );

      const costBasisMode = await resolveCostBasisMode(app, id);
      const result = await withDerivationCache(
        networthContributionsCache,
        cacheKey(id, display, holderId ?? "", costBasisMode ?? ""),
        async () => {
          const { summaries, loaded, perPortfolio, byPortfolio } = await networthContributionStats(
            app,
            pfs,
            display,
            costBasisMode,
          );
          const flowsByPortfolio = await mapPool(
            loaded,
            PORTFOLIO_VALUATION_CONCURRENCY,
            ({ txns, boundary, corporateActions }) =>
              boundaryFlows(app, txns, boundary, display, corporateActions),
          );
          const flows: CashFlowPoint[] = flowsByPortfolio.flat();
          const aggregated = aggregatePortfolios(summaries, display);
          return {
            ...enrichContributions(
              mergeContributionStats(perPortfolio, display),
              aggregated.netWorth,
              flows,
              holderBirthYear,
              holderPortfolioType,
              { retirementAge },
            ),
            byPortfolio,
          };
        },
      );
      request.timingName = "GET /networth/contributions";
      request.timingMeta = { portfolioCount: pfs.length };
      return result;
    },
  );
}

/**
 * The per-portfolio contribution stats behind `/networth/contributions`, each portfolio under its
 * own boundary, rows without an FX rate excluded (audit B2). `mergeContributionStats` of
 * `perPortfolio` is the route's `series`/totals; the year ledger reads the same.
 */
export async function networthContributionStats(
  app: FastifyInstance,
  pfs: { id: string; cashCounted: boolean }[],
  display: string,
  costBasisMode: Awaited<ReturnType<typeof resolveCostBasisMode>>,
) {
  const perPortfolioLoad = await mapPool(pfs, PORTFOLIO_VALUATION_CONCURRENCY, async (p) => {
    const { coreTxns, summary, corporateActions } = await loadValuation(
      app,
      p.id,
      display,
      costBasisMode,
      p.cashCounted,
    );
    return {
      summary,
      corporateActions,
      // Same instruments out of the flows as out of the value (audit B2).
      txns: excludeFxMissingInstruments(coreTxns, summary),
      boundary: p.cashCounted ? ("inside" as const) : ("outside" as const),
      rawTxns: coreTxns,
    };
  });
  const summaries: PortfolioSummary[] = perPortfolioLoad.map((r) => r.summary);
  const loaded: {
    txns: CoreTransaction[];
    boundary: "inside" | "outside";
    corporateActions: CorporateAction[];
  }[] = perPortfolioLoad.map((r) => ({
    txns: r.txns,
    boundary: r.boundary,
    corporateActions: r.corporateActions,
  }));
  const allTxns: CoreTransaction[] = perPortfolioLoad.flatMap((r) => r.txns);
  const fx = makeFxRateFn(
    await getFxRates(app.db, [...new Set(allTxns.map((t) => t.currency))], display),
    display,
  );
  // Exclude rows with no FX rate (audit B2) — reported as fxMissingCurrencies.
  const fxMissingByPortfolio: string[][] = [];
  const perPortfolio = loaded.map(({ txns, boundary, corporateActions }, i) => {
    const { convertible, missing } = partitionConvertible(txns, display, fx);
    const summaryMissing = summaries[i]!.fxMissingCurrencies;
    fxMissingByPortfolio.push([...new Set([...summaryMissing, ...missing])].sort());
    return contributionStats({
      txns: convertible,
      displayCurrency: display,
      fx,
      boundary,
      corporateActions,
    });
  });
  const byPortfolio = pfs.map((p, i) => ({
    portfolioId: p.id,
    netContributed: perPortfolio[i]!.netContributed,
    fxMissingCurrencies: fxMissingByPortfolio[i]!,
  }));
  // Every confirmed transaction in scope, before the FX-missing exclusion (it depends on today's
  // rate): what "the first transaction" means for a caller like the year ledger.
  const confirmedTxns = perPortfolioLoad.flatMap((r) => r.rawTxns);
  return { summaries, loaded, perPortfolio, byPortfolio, allTxns: confirmedTxns };
}
