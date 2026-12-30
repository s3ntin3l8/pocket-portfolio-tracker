import type { FastifyInstance } from "fastify";
import { Decimal } from "decimal.js";
import { and, asc, eq, inArray, lte } from "drizzle-orm";
import { z } from "zod";
import {
  dismissedAnomalies,
  ibkrConnections,
  portfolios,
  trConnections,
  transactions,
} from "@portfolio/db";
import { toCoreTxns } from "../../services/tx-core.js";
import { netManualAdjustments } from "../../services/pytr/reconcile.js";
import { loadDepotLastUpdated } from "../../services/depot-last-updated.js";
import { loadSparklines } from "../../services/sparklines.js";
import { loadYtdInputs, ytdChangeFor } from "../../services/ytd-change.js";
import { needsSectorEnrichment, needsNameEnrichment } from "../../services/instrument-metadata.js";
import { isReadOnlyPat } from "../../plugins/auth.js";
import { enqueueInstrumentMetadata } from "../../services/scheduler.js";
import { withDerivationCache } from "../../lib/derivation-cache.js";
import {
  computeHoldings,
  detectAnomalies,
  allocationBreakdown,
  type CoreTransaction,
  type ReconciliationGap,
} from "@portfolio/core";

import type { PortfolioParams } from "./shared.js";
import { markDismissed } from "../../services/anomaly-dismissal.js";
import {
  corporateActionsFor,
  holdingsIndexCache,
  loadValuation,
  loadDrift,
  computePortfolioAnomalies,
  loadPortfolioDismissals,
  buildGainSummary,
  resolveCostBasisMode,
} from "./shared.js";

export function registerHoldingsRoutes(app: FastifyInstance) {
  app.get("/holdings/index", { preHandler: [app.authenticate] }, async (request) => {
    request.timingName = "GET /holdings/index";
    const { byInstrument, portfolioCount } = await withDerivationCache(
      holdingsIndexCache,
      request.userId,
      async () => {
        const pfs = await app.db
          .select({ id: portfolios.id })
          .from(portfolios)
          .where(eq(portfolios.userId, request.userId))
          .orderBy(asc(portfolios.name), asc(portfolios.id));

        const byInstrument: Record<string, string[]> = {};
        if (pfs.length === 0) return { byInstrument, portfolioCount: 0 };

        const portfolioIds = pfs.map((p) => p.id);
        const txRows = await app.db
          .select({
            id: transactions.id,
            portfolioId: transactions.portfolioId,
            instrumentId: transactions.instrumentId,
            type: transactions.type,
            quantity: transactions.quantity,
            price: transactions.price,
            fees: transactions.fees,
            currency: transactions.currency,
            executedAt: transactions.executedAt,
            loanId: transactions.loanId,
            installmentN: transactions.installmentN,
            kind: transactions.kind,
            tax: transactions.tax,
            idReinvested: transactions.idReinvested,
            savingsPlanId: transactions.savingsPlanId,
            status: transactions.status,
            source: transactions.source,
            vorabBase: transactions.vorabBase,
          })
          .from(transactions)
          .where(inArray(transactions.portfolioId, portfolioIds))
          .orderBy(transactions.executedAt, transactions.id);

        if (txRows.length === 0) return { byInstrument, portfolioCount: pfs.length };

        const instrumentIds = txRows.map((r) => r.instrumentId);
        const allCas = await corporateActionsFor(app, instrumentIds, portfolioIds);

        const txByPortfolio = new Map<string, typeof txRows>();
        for (const r of txRows) {
          const list = txByPortfolio.get(r.portfolioId) ?? [];
          list.push(r);
          txByPortfolio.set(r.portfolioId, list);
        }

        for (const p of pfs) {
          const rows = txByPortfolio.get(p.id);
          if (!rows || rows.length === 0) continue;
          const coreTxns = toCoreTxns(rows);
          const pCas = allCas.filter((ca) => ca.portfolioId == null || ca.portfolioId === p.id);
          for (const h of computeHoldings(coreTxns, pCas)) {
            if (new Decimal(h.quantity).isZero()) continue;
            (byInstrument[h.instrumentId] ??= []).push(p.id);
          }
        }

        return { byInstrument, portfolioCount: pfs.length };
      },
    );

    request.timingMeta = {
      portfolioCount,
      instrumentCount: Object.keys(byInstrument).length,
    };
    return { byInstrument };
  });

  // Quantity of one instrument per depot on a date, for the event form's "What changes" (the
  // only consumer). The same fold as the holdings (`computeHoldings`) over the depot's
  // transactions up to the ex-date's midnight (as the fold orders them; later that day is not entitled) with the
  // corporate actions already in force before it, so the figure is in the share terms of that
  // day, not today's. Depots that held nothing are absent. GET, so a read-scoped token may call it.
  const asOfQuery = z.object({
    instrumentId: z.string().uuid(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  });
  app.get("/holdings/as-of", { preHandler: [app.authenticate] }, async (request, reply) => {
    request.timingName = "GET /holdings/as-of";
    const { instrumentId, date } = asOfQuery.parse(request.query);
    const dayStart = new Date(`${date}T00:00:00.000Z`);
    // V8 rolls a calendar-invalid date (2023-02-29) over instead of returning Invalid Date.
    if (Number.isNaN(dayStart.getTime()) || dayStart.toISOString().slice(0, 10) !== date) {
      return reply.code(400).send({ error: "invalid_date" });
    }
    // Same cutoff as the fold: it processes a transaction stamped at the ex-date's midnight
    // before an action of that instant (so it is entitled, as saving the event would book it);
    // anything later that day is excluded.
    const asOf = dayStart;

    const pfs = await app.db
      .select({ id: portfolios.id })
      .from(portfolios)
      .where(eq(portfolios.userId, request.userId))
      .orderBy(asc(portfolios.name), asc(portfolios.id));
    if (pfs.length === 0) return { positions: [] };

    const [rows, allCas] = await Promise.all([
      app.db
        .select()
        .from(transactions)
        .where(
          and(
            inArray(
              transactions.portfolioId,
              pfs.map((p) => p.id),
            ),
            eq(transactions.instrumentId, instrumentId),
            lte(transactions.executedAt, asOf),
          ),
        )
        .orderBy(transactions.executedAt, transactions.id),
      corporateActionsFor(
        app,
        [instrumentId],
        pfs.map((p) => p.id),
      ),
    ]);
    const inForce = allCas.filter((ca) => ca.exDate < dayStart);

    const byPortfolio = new Map<string, typeof rows>();
    for (const r of rows) {
      const list = byPortfolio.get(r.portfolioId);
      if (list) list.push(r);
      else byPortfolio.set(r.portfolioId, [r]);
    }
    const positions: { portfolioId: string; quantity: string }[] = [];
    for (const p of pfs) {
      const mine = byPortfolio.get(p.id);
      if (!mine || mine.length === 0) continue;
      const cas = inForce.filter((ca) => ca.portfolioId == null || ca.portfolioId === p.id);
      const h = computeHoldings(toCoreTxns(mine), cas, asOf).find(
        (x) => x.instrumentId === instrumentId,
      );
      if (h && !new Decimal(h.quantity).isZero()) {
        positions.push({ portfolioId: p.id, quantity: h.quantity });
      }
    }
    return { positions };
  });

  app.get<{ Params: PortfolioParams }>(
    "/portfolios/:portfolioId/holdings",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request) => {
      const { portfolioId } = request.params;
      const portfolio = request.portfolio;
      const [rows, trConn, ibkrConn, dismissed, dismissedPortfolio] = await Promise.all([
        app.db
          .select()
          .from(transactions)
          .where(eq(transactions.portfolioId, portfolioId))
          .orderBy(transactions.executedAt, transactions.id),
        app.db
          .select({ lastReconciliation: trConnections.lastReconciliation })
          .from(trConnections)
          .where(eq(trConnections.portfolioId, portfolioId))
          .limit(1)
          .then((r) => r[0] ?? null),
        // IBKR reports its own reconciliation gap in the same shape as TR — reading only
        // the TR connection left the reconciliation anomalies blind to IBKR portfolios.
        app.db
          .select({ lastReconciliation: ibkrConnections.lastReconciliation })
          .from(ibkrConnections)
          .where(eq(ibkrConnections.portfolioId, portfolioId))
          .limit(1)
          .then((r) => r[0] ?? null),
        app.db
          .select({
            transactionId: dismissedAnomalies.transactionId,
            code: dismissedAnomalies.code,
          })
          .from(dismissedAnomalies)
          .where(eq(dismissedAnomalies.portfolioId, portfolioId)),
        loadPortfolioDismissals(app, portfolioId),
      ]);
      const coreTxns: CoreTransaction[] = toCoreTxns(rows);
      const cas = await corporateActionsFor(
        app,
        rows.map((r) => r.instrumentId),
        portfolioId,
      );
      const holdings = computeHoldings(coreTxns, cas);
      const rawReconciliation = trConn?.lastReconciliation as ReconciliationGap | null | undefined;
      const reconciliation = rawReconciliation
        ? netManualAdjustments(rawReconciliation, coreTxns)
        : rawReconciliation;
      const rawIbkrReconciliation = ibkrConn?.lastReconciliation as
        ReconciliationGap | null | undefined;
      const ibkrReconciliation = rawIbkrReconciliation
        ? netManualAdjustments(rawIbkrReconciliation, coreTxns)
        : rawIbkrReconciliation;
      // One gap per connected broker — a portfolio can have both.
      const reconciliationGaps: ReconciliationGap[] = [];
      if (reconciliation) reconciliationGaps.push({ ...reconciliation, broker: "tr" });
      if (ibkrReconciliation) reconciliationGaps.push({ ...ibkrReconciliation, broker: "ibkr" });
      const anomalies = detectAnomalies(coreTxns, cas, {
        cashCounted: portfolio.cashCounted,
        allowNegativeCash: portfolio.allowNegativeCash,
        reconciliationGap: reconciliationGaps.length > 0 ? reconciliationGaps : null,
      });
      const dismissedSet = new Set(dismissed.map((d) => `${d.transactionId}:${d.code}`));
      const filtered = anomalies.filter(
        (a) => !(a.transactionId && dismissedSet.has(`${a.transactionId}:${a.code}`)),
      );
      request.timingName = "GET /portfolios/:id/holdings";
      request.timingMeta = {
        portfolioId,
        holdingCount: holdings.length,
        anomalyCount: filtered.length,
      };
      return { holdings, anomalies: markDismissed(filtered, dismissedPortfolio) };
    },
  );

  app.get<{ Params: PortfolioParams }>(
    "/portfolios/:portfolioId/anomalies",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request) => {
      const { portfolioId } = request.params;
      const portfolio = request.portfolio;
      const filtered = await computePortfolioAnomalies(app, portfolio);
      request.timingName = "GET /portfolios/:id/anomalies";
      request.timingMeta = { portfolioId, anomalyCount: filtered.length };
      return { anomalies: filtered };
    },
  );

  app.get<{ Params: PortfolioParams; Querystring: { costBasis?: string } }>(
    "/portfolios/:portfolioId/summary",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request) => {
      const id = request.userId;
      const { portfolioId } = request.params;
      const portfolio = request.portfolio;
      const { summary, metaById, coreTxns, corporateActions, priceDates, priceAsOf } =
        await loadValuation(
          app,
          portfolioId,
          portfolio.baseCurrency,
          await resolveCostBasisMode(app, id, request.query),
          portfolio.cashCounted,
          request.log,
        );
      if (
        !isReadOnlyPat(request) &&
        (needsSectorEnrichment([...metaById.values()]) ||
          needsNameEnrichment([...metaById.values()]))
      ) {
        void enqueueInstrumentMetadata();
      }
      const allocation = allocationBreakdown(summary, metaById);
      const drift = await loadDrift(app, id, portfolioId, allocation);
      const instrumentIds = summary.holdings.map((h) => h.instrumentId);
      const spark = await loadSparklines(app.db, instrumentIds);
      const ytd = await loadYtdInputs(app.db, instrumentIds, new Date());
      const lastUpdated = await loadDepotLastUpdated(app.db, [portfolioId]);
      request.timingName = "GET /portfolios/:id/summary";
      request.timingMeta = { portfolioId, holdingCount: summary.holdings.length };
      return {
        ...summary,
        lastUpdatedAt: lastUpdated.get(portfolioId) ?? null,
        holdings: summary.holdings.map((h) => ({
          ...h,
          instrument: metaById.get(h.instrumentId) ?? null,
          sparkline: spark.get(h.instrumentId),
          ytdChangePct: ytdChangeFor(h, priceDates[h.instrumentId] ?? null, ytd),
          // The day of the price the valuation used: a stored close's date, else the day of the
          // live quote. Null for a row with no market price (at cost, no FX rate) or a price
          // with no date (a bond at par).
          priceAsOf:
            h.valuedAtCost || h.fxMissing || h.price == null
              ? null
              : (priceDates[h.instrumentId] ?? priceAsOf[h.instrumentId]?.slice(0, 10) ?? null),
        })),
        allocation,
        ...(Object.keys(drift).length > 0 ? { drift } : {}),
        gain: await buildGainSummary(
          app,
          coreTxns,
          summary,
          portfolio.baseCurrency,
          portfolio.cashCounted ? "inside" : "outside",
          corporateActions,
        ),
      };
    },
  );
}
