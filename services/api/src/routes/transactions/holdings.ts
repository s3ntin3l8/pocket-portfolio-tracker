import type { FastifyInstance } from "fastify";
import { Decimal } from "decimal.js";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import {
  corporateActions,
  dismissedAnomalies,
  ibkrConnections,
  portfolios,
  trConnections,
  transactions,
} from "@portfolio/db";
import { toCoreTxns } from "../../services/tx-core.js";
import { netManualAdjustments } from "../../services/pytr/reconcile.js";
import { loadSparklines } from "../../services/sparklines.js";
import { loadYtdInputs, ytdChangeFor } from "../../services/ytd-change.js";
import { needsSectorEnrichment, needsNameEnrichment } from "../../services/instrument-metadata.js";
import { isReadOnlyPat } from "../../plugins/auth.js";
import { enqueueInstrumentMetadata } from "../../services/scheduler.js";
import {
  computeHoldings,
  detectAnomalies,
  allocationBreakdown,
  type CorporateAction,
  type CoreTransaction,
  type ReconciliationGap,
} from "@portfolio/core";

import type { PortfolioParams } from "./shared.js";
import { markDismissed } from "../../services/anomaly-dismissal.js";
import {
  corporateActionsFor,
  loadValuation,
  loadDrift,
  computePortfolioAnomalies,
  loadPortfolioDismissals,
  buildGainSummary,
  resolveCostBasisMode,
} from "./shared.js";

export function registerHoldingsRoutes(app: FastifyInstance) {
  app.get("/holdings/index", { preHandler: [app.authenticate] }, async (request) => {
    const pfs = await app.db
      .select({ id: portfolios.id })
      .from(portfolios)
      .where(eq(portfolios.userId, request.userId))
      .orderBy(asc(portfolios.name), asc(portfolios.id));

    const byInstrument: Record<string, string[]> = {};
    if (pfs.length === 0) {
      request.timingName = "GET /holdings/index";
      request.timingMeta = { portfolioCount: 0, instrumentCount: 0 };
      return { byInstrument };
    }

    const portfolioIds = pfs.map((p) => p.id);
    const txRows = await app.db
      .select()
      .from(transactions)
      .where(inArray(transactions.portfolioId, portfolioIds));

    if (txRows.length === 0) {
      request.timingName = "GET /holdings/index";
      request.timingMeta = { portfolioCount: pfs.length, instrumentCount: 0 };
      return { byInstrument };
    }

    const instrumentIds = [
      ...new Set(txRows.map((r) => r.instrumentId).filter((x): x is string => x !== null)),
    ];
    const caRows =
      instrumentIds.length === 0
        ? []
        : await app.db
            .select()
            .from(corporateActions)
            .where(
              and(
                inArray(corporateActions.instrumentId, instrumentIds),
                or(
                  isNull(corporateActions.portfolioId),
                  inArray(corporateActions.portfolioId, portfolioIds),
                ),
              ),
            );

    const allCas: CorporateAction[] = caRows.map((r) => ({
      instrumentId: r.instrumentId,
      type: r.type,
      ratio: r.ratio,
      exDate: new Date(r.exDate),
      portfolioId: r.portfolioId,
      targetInstrumentId: r.targetInstrumentId ?? undefined,
      ratioTo: r.ratioTo ?? undefined,
      taxableMarketValue: r.taxableMarketValue ?? undefined,
    }));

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

    request.timingName = "GET /holdings/index";
    request.timingMeta = {
      portfolioCount: pfs.length,
      instrumentCount: Object.keys(byInstrument).length,
    };
    return { byInstrument };
  });

  app.get<{ Params: PortfolioParams }>(
    "/portfolios/:portfolioId/holdings",
    { preHandler: [app.authenticate, app.requirePortfolio] },
    async (request) => {
      const { portfolioId } = request.params;
      const portfolio = request.portfolio;
      const [rows, trConn, ibkrConn, dismissed, dismissedPortfolio] = await Promise.all([
        app.db.select().from(transactions).where(eq(transactions.portfolioId, portfolioId)),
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
      const { summary, metaById, coreTxns, corporateActions, priceDates } = await loadValuation(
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
      request.timingName = "GET /portfolios/:id/summary";
      request.timingMeta = { portfolioId, holdingCount: summary.holdings.length };
      return {
        ...summary,
        holdings: summary.holdings.map((h) => ({
          ...h,
          instrument: metaById.get(h.instrumentId) ?? null,
          sparkline: spark.get(h.instrumentId),
          ytdChangePct: ytdChangeFor(h, priceDates[h.instrumentId] ?? null, ytd),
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
