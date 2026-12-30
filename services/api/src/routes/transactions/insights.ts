import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { portfolios, userPreferences, users } from "@portfolio/db";
import {
  chainIndex,
  dailyReturns,
  annualizedVolatility,
  sharpeRatio,
  sortinoRatio,
  periodsPerYear,
  streakAnalysis,
  maxDrawdown,
  underwaterSeries,
} from "@portfolio/core";
import { getMarketData } from "../../services/market-data.js";
import {
  getUserBenchmarkConfig,
  ensureBenchmarkPrices,
  getBenchmarkPrices,
  benchmarkClosesInCurrency,
  computeBenchmarkIndex,
  computeActiveReturn,
} from "../../services/benchmark.js";
import { rangeStart } from "../../services/snapshots.js";
import { cacheKey } from "../helpers.js";
import { insightsCache } from "./shared.js";
import { isReadOnlyPat } from "../../plugins/auth.js";
import { withDerivationCache } from "../../lib/derivation-cache.js";
import { emptyInsightsResponse } from "./insights/defaults.js";
import { computeConcentrationSection } from "./insights/concentration.js";
import { loadSnapshotSeries } from "./shared/snapshot-series.js";
import {
  computeInsightsYearlyReturns,
  loadBoundaryFlowsForUser,
} from "./insights/yearly-returns.js";

export function registerInsightsRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { range?: string; holderId?: string; portfolioId?: string } }>(
    "/insights",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const id = request.userId;
      const { holderId, portfolioId } = request.query;
      const range = request.query.range ?? "all";

      const pfs = await app.db
        .select({
          id: portfolios.id,
          cashCounted: portfolios.cashCounted,
        })
        .from(portfolios)
        .where(
          portfolioId != null
            ? and(eq(portfolios.userId, id), eq(portfolios.id, portfolioId))
            : holderId != null
              ? and(eq(portfolios.userId, id), eq(portfolios.accountHolderId, holderId))
              : eq(portfolios.userId, id),
        );
      if (pfs.length === 0) {
        return reply.send(emptyInsightsResponse());
      }

      const [u] = await app.db
        .select({ displayCurrency: users.displayCurrency })
        .from(users)
        .where(eq(users.id, id))
        .limit(1);
      const display = u?.displayCurrency ?? "IDR";

      // A read-scoped PAT never triggers a provider fetch/persist (audit A7, #1039): FX from
      // cached rates only, no benchmark price back-fill. Its possibly-degraded result is
      // cached under its own key (withDerivationCache) so it can't be served to a session.
      const readOnlyPat = isReadOnlyPat(request);
      const fxProvider = readOnlyPat ? null : undefined;
      const ck = cacheKey("insights", id, range, holderId ?? "", portfolioId ?? "");
      const result = await withDerivationCache(insightsCache, ck, async () => {
        // ── Portfolio history (TWR index) ──────────────────────────────
        const bmConfig = await getUserBenchmarkConfig(app.db, id, display);
        // The same conversion as /networth/history (one per-date rate load, rows without a
        // rate left out and reported as fxMissingCurrencies).
        const series = await loadSnapshotSeries(
          app,
          pfs.map((p) => p.id),
          display,
          { start: rangeStart(range), extraCurrencies: [bmConfig.currency], fxProvider },
        );
        if (series.dates.length === 0) {
          return emptyInsightsResponse();
        }
        const { ratesByDate, currencies, dates, aggregated } = series;
        // Keyed by portfolioId — reused below for the per-year NAV so it shares the exact
        // same FX conversion as the chained TWR index, instead of recomputing from raw rows.
        const convertedByPortfolio = series.perPortfolio;
        const indexed = chainIndex(aggregated);

        // ── Per-year returns (portfolio TWR + XIRR, each benchmark TWR) ──
        // Reuses the same display-currency conversion and snapshot range as the
        // rest of /insights. The new compute is bounded by the per-year table
        // size (≤ ~years since first snapshot) so it's a negligible cost on top
        // of the chained-index work.
        const perPortfolioForYearly = [...convertedByPortfolio.entries()].map(([pfId, rows]) => ({
          id: pfId,
          // netWorth (not marketValue) so the same figure that /networth uses as the
          // hero XIRR's terminal inflow is what seeds the per-year opening/closing NAV —
          // it is already cashCounted-aware at the snapshot level (packages/core/src/
          // valuation.ts: cash is only added when the portfolio is cashCounted AND has
          // an explicit cash movement), so no further branching is needed here.
          flows: rows.map((r) => ({ date: r.date, marketValue: r.netWorth, currency: display })),
        }));
        // Each portfolio's flows are computed under its OWN boundary (cashCounted ?
        // "inside" : "outside") and unioned — mirrors /networth's hero XIRR (networth.ts)
        // so the two numbers are computed from the same cash-flow universe per portfolio,
        // rather than /insights hardcoding "inside" for every portfolio regardless of its
        // own boundary flag.
        const insidePfIds = pfs.filter((p) => p.cashCounted).map((p) => p.id);
        const outsidePfIds = pfs.filter((p) => !p.cashCounted).map((p) => p.id);
        const [insideFlows, outsideFlows] = await Promise.all([
          loadBoundaryFlowsForUser(app, id, insidePfIds, display, "inside", fxProvider),
          loadBoundaryFlowsForUser(app, id, outsidePfIds, display, "outside", fxProvider),
        ]);
        const boundaryFlowsForYearly = [...insideFlows, ...outsideFlows];
        const yearlyReturns = await computeInsightsYearlyReturns({
          app,
          userId: id,
          displayCurrency: display,
          fx: { ratesByDate, currencies },
          aggregatedFlows: aggregated,
          perPortfolio: perPortfolioForYearly,
          boundaryFlows: boundaryFlowsForYearly,
          readOnly: readOnlyPat,
        });

        // ── Drawdown ───────────────────────────────────────────────────
        const ddSeries = indexed.map((p) => ({ date: p.date, netWorth: p.index }));
        const drawdownCore = maxDrawdown(ddSeries);
        // Size context for the card. The index is time-weighted, so a drawdown that happened while
        // the portfolio held a tiny position reads the same as one on a large book. Report the
        // holdings value (the series the index is chained on, display currency) on the peak days
        // and today, so the card can say how big the book was when the high was set.
        const valueOn = (date: string | null): string | null =>
          (date && aggregated.find((p) => p.date === date)?.marketValue) || null;
        const drawdown = {
          ...drawdownCore,
          peakValue: valueOn(drawdownCore.peakDate),
          currentPeakValue: valueOn(drawdownCore.currentPeakDate),
          currentValue:
            aggregated.length > 0 ? aggregated[aggregated.length - 1]!.marketValue : null,
          // The curve behind the figure: the same index and step, sampled at month ends plus the
          // trough, so its minimum is maxDrawdownPct and its last point currentDrawdownPct.
          underwater: underwaterSeries(ddSeries),
        };

        // ── Volatility & Sharpe ────────────────────────────────────────
        const idxPoints = indexed.map((p) => ({ date: p.date, index: p.index }));
        const returns = dailyReturns(idxPoints);

        const [rfrPref] = await app.db
          .select({ rate: userPreferences.riskFreeRate })
          .from(userPreferences)
          .where(eq(userPreferences.userId, id))
          .limit(1);
        const autoRfr: Record<string, number> = { EUR: 0.03, USD: 0.05, IDR: 0.06 };
        const riskFreeRate = Number(rfrPref?.rate ?? autoRfr[display] ?? 0.04);
        // The snapshot index is calendar-daily, so annualize with the series' own
        // sampling frequency rather than the trading-day constant 252 (audit B13).
        // A metric that is undefined (zero volatility, no downside) stays null, never "null".
        const ppy = periodsPerYear(idxPoints);
        const str = (v: number | null): string | null => (v === null ? null : String(v));
        const volatility =
          returns.length >= 2 && ppy !== null
            ? {
                annualizedVolatility: str(annualizedVolatility(returns, ppy)),
                sharpeRatio: str(sharpeRatio(returns, riskFreeRate, ppy)),
                sortinoRatio: str(sortinoRatio(returns, riskFreeRate, ppy)),
              }
            : { annualizedVolatility: null, sharpeRatio: null, sortinoRatio: null };

        // ── Streaks ────────────────────────────────────────────────────
        const streaks = streakAnalysis(idxPoints);

        // ── Benchmark comparison ───────────────────────────────────────
        let benchmark: {
          symbol: string;
          activeReturn: string;
          portfolioReturn: string;
          benchmarkReturn: string;
          trackingError: string | null;
          correlation: string | null;
          since: string;
        } | null = null;
        if (indexed.length > 0) {
          const bmDates = indexed.map((p) => p.date);
          if (!readOnlyPat) {
            await ensureBenchmarkPrices(app.db, getMarketData, id, bmConfig.symbol, bmDates);
          }
          const refreshedBm = await getBenchmarkPrices(app.db, id, bmConfig.symbol, bmDates);
          if (refreshedBm.size > 1) {
            // Benchmark days with no FX rate are dropped (never 1:1, audit B2) and the
            // currency reported as fxMissingCurrencies.
            const { closes: bmPrices, fxMissingDates: bmFxMissingDates } =
              await benchmarkClosesInCurrency(
                app.db,
                refreshedBm,
                bmDates,
                bmConfig.currency,
                display,
                { ratesByDate },
              );
            if (bmFxMissingDates > 0) {
              app.log.warn(
                {
                  userId: id,
                  symbol: bmConfig.symbol,
                  currency: bmConfig.currency,
                  display,
                  missingDates: bmFxMissingDates,
                },
                "insights: benchmark FX rate missing for some dates — those days dropped",
              );
            }
            const bmIndex = computeBenchmarkIndex(bmPrices);
            const active = computeActiveReturn(
              indexed.map((p) => ({ date: p.date, pct: p.pct })),
              bmIndex.map((p) => ({ date: p.date, pct: p.pct })),
            );
            if (active) {
              benchmark = { symbol: bmConfig.symbol, ...active };
            }
          }
        }

        // ── Concentration trend (monthly, simplified) ──────────────────
        const { concentrationTrend, bestWorstMonthly, bestWorstYearly } =
          await computeConcentrationSection(
            app,
            pfs.map((p) => p.id),
            dates,
            display,
            fxProvider,
          );

        return {
          drawdown,
          volatility,
          streaks,
          benchmark,
          concentrationTrend,
          bestWorstMonthly,
          bestWorstYearly,
          yearlyReturns,
        };
      });

      request.timingName = "GET /insights";
      request.timingMeta = {};
      return result;
    },
  );
}
