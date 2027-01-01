import type { FastifyInstance } from "fastify";
import { and, asc, eq, gte } from "drizzle-orm";
import { accountHolders, portfolioSnapshots, portfolios, users } from "@portfolio/db";
import {
  aggregatePortfolios,
  allocationBreakdown,
  xirr,
  periodReturn,
  periodStartFor,
  type CashFlowPoint,
  type PeriodAnchor,
  convert,
  toDateKey,
  fxAvailable,
  gainSummary,
  aggregateBoundary,
  mergeContributionStats,
} from "@portfolio/core";
import { getFxRatesForDates, makeFxRateFn } from "../../services/fx.js";
import { loadDepotLastUpdated } from "../../services/depot-last-updated.js";
import { loadSparklines } from "../../services/sparklines.js";
import { loadYtdInputs, ytdChangeFor } from "../../services/ytd-change.js";
import { enqueueInstrumentMetadata } from "../../services/scheduler.js";
import { needsSectorEnrichment, needsNameEnrichment } from "../../services/instrument-metadata.js";
import { isReadOnlyPat } from "../../plugins/auth.js";
import { mapPool } from "../../lib/promise-pool.js";
import {
  instrumentMeta,
  loadValuation,
  resolveCostBasisMode,
  loadDrift,
  boundaryFlows,
  excludeFxMissingInstruments,
  computePortfolioAnomalies,
  portfolioContributionStats,
  PORTFOLIO_VALUATION_CONCURRENCY,
} from "./shared.js";
import { valuationNow } from "../../lib/valuation-now.js";

export function registerNetworthRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { costBasis?: string; holderId?: string; period?: string } }>(
    "/networth",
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
      const costBasisMode = await resolveCostBasisMode(app, id, request.query);

      // Period selector: ytd | 1y | 5y | max (default)
      const period = ["ytd", "1y", "5y"].includes(request.query.period ?? "")
        ? (request.query.period as "ytd" | "1y" | "5y")
        : "max";
      // UTC calendar day (audit D9) — snapshot dates are UTC day keys.
      const periodStart = periodStartFor(period, valuationNow());

      if (holderId != null) {
        const [holder] = await app.db
          .select()
          .from(accountHolders)
          .where(and(eq(accountHolders.id, holderId), eq(accountHolders.userId, id)))
          .limit(1);
        if (!holder) return reply.status(404).send({ error: "holder_not_found" });
      }

      const pfs = await app.db
        .select()
        .from(portfolios)
        .where(
          holderId != null
            ? and(eq(portfolios.userId, id), eq(portfolios.accountHolderId, holderId))
            : eq(portfolios.userId, id),
        )
        // A stable depot order for `byPortfolio` across requests (the merge sums, so it is
        // order-independent).
        .orderBy(asc(portfolios.name), asc(portfolios.id));

      // Each portfolio's money-weighted flows are computed under its own boundary
      // (cash-inside vs cash-outside), then concatenated — the aggregate spans
      // portfolios with different boundaries, so there is no single boundary to pass.
      // Bounded-concurrency (see PORTFOLIO_VALUATION_CONCURRENCY): each portfolio is
      // independent, so this used to be a serial `for` await — one portfolio's DB round
      // trips blocked the next's. mapPool preserves input order, so the merge below is
      // byte-for-byte identical to the old sequential push loop.
      const perPortfolio = await mapPool(pfs, PORTFOLIO_VALUATION_CONCURRENCY, async (p) => {
        const { coreTxns, summary, corporateActions, priceDates } = await loadValuation(
          app,
          p.id,
          display,
          costBasisMode,
          p.cashCounted,
        );
        const flows = await boundaryFlows(
          app,
          // Flows and net worth exclude the same fxMissing instruments (audit B2).
          excludeFxMissingInstruments(coreTxns, summary),
          p.cashCounted ? "inside" : "outside",
          display,
          corporateActions,
        );
        // Net contributed on the same instruments + boundary as the value (audit G2).
        const contribution = await portfolioContributionStats(
          app,
          coreTxns,
          summary,
          display,
          p.cashCounted ? "inside" : "outside",
          corporateActions,
        );
        return {
          summary,
          flows,
          contribution,
          priceDates,
          hasConfirmedTransactions: coreTxns.length > 0,
        };
      });
      const summaries = perPortfolio.map((r) => r.summary);
      const instrumentIds = new Set<string>();
      const flows: CashFlowPoint[] = perPortfolio.flatMap((r) => r.flows);
      for (const { summary } of perPortfolio) {
        for (const h of summary.holdings) instrumentIds.add(h.instrumentId);
      }

      const aggregated = aggregatePortfolios(summaries, display);
      const gain = gainSummary({
        summary: aggregated,
        contribution: mergeContributionStats(
          perPortfolio.map((r) => r.contribution),
          display,
        ),
        boundary: aggregateBoundary(pfs.map((p) => (p.cashCounted ? "inside" : "outside"))),
      });
      const meta = await instrumentMeta(app, [...instrumentIds]);
      const spark = await loadSparklines(app.db, [...instrumentIds]);
      const ytd = await loadYtdInputs(app.db, [...instrumentIds], new Date());
      // The date of the price each merged row is valued at. `aggregatePortfolios` takes a merged
      // row's price from the last depot (in `summaries` order) that has one, so its date comes
      // from that same depot; null when that depot's price is undated (a live quote).
      const mergedPriceDates = new Map<string, string | null>();
      for (const r of perPortfolio) {
        for (const h of r.summary.holdings) {
          if (h.price != null)
            mergedPriceDates.set(h.instrumentId, r.priceDates[h.instrumentId] ?? null);
        }
      }
      const holdings = aggregated.holdings.map((h) => ({
        ...h,
        instrument: meta.get(h.instrumentId) ?? null,
        sparkline: spark.get(h.instrumentId),
        ytdChangePct: ytdChangeFor(h, mergedPriceDates.get(h.instrumentId) ?? null, ytd),
      }));
      // The same per-depot summaries the merge above consumed, unmerged (#1316): one entry per
      // portfolio in scope (`pfs` is already the caller's, and the holder's with `?holderId=`).
      // Nothing is re-derived; rows and cash are copied, never mutated, since a summary can be the
      // shared cached valuation. `valuedAtCostPartial` only exists on merged rows, so it is dropped
      // here; `instrument` and `sparkline` are not repeated: a consumer joins on `instrumentId`
      // with the merged `holdings`, which carry them. `ytdChangePct` is repeated, since each row's own
      // `valuedAtCost` / `fxMissing` decide whether it is null, so a depot row and the merged row
      // can differ.
      const lastUpdated = await loadDepotLastUpdated(
        app.db,
        pfs.map((p) => p.id),
      );
      const byPortfolio = pfs.map((p, i) => {
        const { summary: s, priceDates } = perPortfolio[i]!;
        return {
          portfolioId: p.id,
          name: p.name,
          accountHolderId: p.accountHolderId,
          country: p.country,
          cashCounted: p.cashCounted,
          lastUpdatedAt: lastUpdated.get(p.id) ?? null,
          netWorth: s.netWorth,
          totalMarketValue: s.totalMarketValue,
          totalUnrealizedPnL: s.totalUnrealizedPnL,
          totalDayChange: s.totalDayChange,
          cashDisplay: { ...s.cashDisplay },
          idleCash: { ...s.idleCash },
          idleCashDisplay: { ...s.idleCashDisplay },
          holdings: s.holdings.map(
            ({ valuedAtCostPartial: _partial, sparkline: _spark, ...h }) => ({
              ...h,
              ytdChangePct: ytdChangeFor(h, priceDates[h.instrumentId] ?? null, ytd),
            }),
          ),
        };
      });

      // Self-heal: enqueue a sector sweep if any held instrument hasn't been
      // enriched yet (or has a stale attempt). Debounced to once per 6h.
      if (needsSectorEnrichment([...meta.values()]) || needsNameEnrichment([...meta.values()])) {
        if (!isReadOnlyPat(request)) void enqueueInstrumentMetadata();
      }

      const asOf = valuationNow();
      flows.push({ amount: aggregated.netWorth, date: asOf });
      const rate = xirr(flows);

      const allocation = allocationBreakdown(aggregated, meta);
      const drift = await loadDrift(app, id, null, allocation);

      // Period-scoped XIRR and P&L (audit B10): each portfolio with confirmed transactions
      // is anchored at its OWN earliest snapshot at or after periodStart (FX-converted on that date),
      // and only its own boundary flows after that snapshot are netted out — so a deposit
      // inside the period is not reported as profit, and no portfolio's flows are dropped
      // or double-counted by a shared cross-portfolio anchor date.
      let periodResult: { pnl: string; pnlPct: number | null; xirr: number | null } | null = null;
      if (periodStart !== null && pfs.length > 0) {
        const periodStartStr = toDateKey(periodStart);
        const anchors = await mapPool(
          pfs.map((pf, i) => ({ portfolioId: pf.id, valuation: perPortfolio[i]! })),
          PORTFOLIO_VALUATION_CONCURRENCY,
          async ({ portfolioId, valuation }): Promise<PeriodAnchor | null> => {
            if (!valuation.hasConfirmedTransactions) {
              return { startNav: "0", snapshotDate: periodStartStr, flows: [] };
            }
            const [snap] = await app.db
              .select()
              .from(portfolioSnapshots)
              .where(
                and(
                  eq(portfolioSnapshots.portfolioId, portfolioId),
                  gte(portfolioSnapshots.date, periodStartStr),
                ),
              )
              .orderBy(asc(portfolioSnapshots.date))
              .limit(1);
            // A portfolio with confirmed transactions needs a snapshot in the period.
            if (!snap) return null;
            const ratesByDate = await getFxRatesForDates(app.db, [snap.currency], display, [
              snap.date,
            ]);
            const fx = makeFxRateFn(ratesByDate.get(snap.date) ?? {}, display);
            // No rate: treat like a missing snapshot — the period figures are withheld
            // rather than built on a 1:1 start NAV (audit B2); reported as fxMissingCurrencies.
            if (!fxAvailable(snap.currency, display, fx)) return null;
            return {
              startNav: convert(snap.netWorth, snap.currency, display, fx),
              snapshotDate: snap.date,
              flows: valuation.flows,
            };
          },
        );
        // Empty portfolios contribute a zero anchor. Withhold period figures if any portfolio
        // with confirmed transactions lacks an FX-convertible anchor to avoid phantom gains.
        if (anchors.every((a) => a !== null)) {
          periodResult = periodReturn(anchors as PeriodAnchor[], aggregated.netWorth, asOf);
        }
      }

      const pXirr = periodResult?.xirr ?? null;
      const periodPnL = periodResult?.pnl ?? null;
      const periodPnLPct =
        periodResult && periodResult.pnlPct !== null ? String(periodResult.pnlPct) : null;

      request.timingName = "GET /networth";
      request.timingMeta = {
        portfolioCount: pfs.length,
        period,
        holderId: holderId ?? null,
        costBasisMode,
      };

      return {
        ...aggregated,
        holdings,
        byPortfolio,
        allocation,
        gain,
        ...(Object.keys(drift).length > 0 ? { drift } : {}),
        xirr: Number.isFinite(rate) ? rate : null,
        periodXirr: pXirr,
        periodPnL,
        periodPnLPct,
        period,
        portfolioCount: pfs.length,
        asOf: asOf.toISOString(),
      };
    },
  );

  // Aggregate anomalies across all of the user's portfolios (#562): the all-portfolios
  // "Activity" view (no portfolio selected) previously never fetched anomalies at all, so
  // its "Needs review" banner/chip never appeared. Runs the same per-portfolio computation
  // as `GET /portfolios/:id/anomalies` (same cache, same dismissed-anomaly filtering) and
  // merges the results — `transactionId`s are globally-unique, so they map cleanly onto
  // aggregate transaction rows (which carry `portfolioId`).
  app.get("/networth/anomalies", { preHandler: app.authenticate }, async (request) => {
    const id = request.userId;
    const pfs = await app.db.select().from(portfolios).where(eq(portfolios.userId, id));

    const perPortfolio = await mapPool(pfs, PORTFOLIO_VALUATION_CONCURRENCY, (p) =>
      computePortfolioAnomalies(app, p),
    );
    const anomalies = perPortfolio.flat();

    request.timingName = "GET /networth/anomalies";
    request.timingMeta = { portfolioCount: pfs.length, anomalyCount: anomalies.length };
    return { anomalies };
  });
}
