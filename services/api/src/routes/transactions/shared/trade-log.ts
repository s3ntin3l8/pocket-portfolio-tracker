import type { FastifyInstance } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { allocationTargets } from "@portfolio/db";
import {
  type CoreTransaction,
  type TradeMethod,
  type CostBasisMode,
  type TradeLog,
  type ExcludedTrade,
  type CorporateAction,
  type DriftRow,
  computeTrades,
  partitionConvertible,
  rebalancingDrift,
} from "@portfolio/core";
import { getFxRates, makeFxRateFn } from "../../../services/fx.js";
import type { InstrumentMeta } from "../../../services/valuation.js";
import { corporateActionsFor } from "./helpers.js";
import { valuationNow } from "../../../lib/valuation-now.js";

export async function buildTradeLog(
  app: FastifyInstance,
  coreTxns: CoreTransaction[],
  prices: Record<string, { price: string; currency: string }>,
  target: string,
  method: TradeMethod,
  costBasisMode: CostBasisMode | undefined,
  instrumentsMeta?: Map<string, InstrumentMeta>,
  existingCorporateActions?: CorporateAction[],
  existingFxRates?: Record<string, string>,
  portfolioId?: string,
): Promise<TradeLog> {
  const now = valuationNow();
  const currencies = new Set<string>(coreTxns.map((t) => t.currency));
  for (const p of Object.values(prices)) currencies.add(p.currency);
  const fx = makeFxRateFn(
    existingFxRates ?? (await getFxRates(app.db, [...currencies], target)),
    target,
  );
  const cas =
    existingCorporateActions ??
    (await corporateActionsFor(
      app,
      coreTxns.map((t) => t.instrumentId),
    ));
  // Exclude instruments/cash rows whose currency has no FX rate (audit B2): the misses
  // are recorded into the request scope and reported as `fxMissingCurrencies`.
  const { convertible } = partitionConvertible(coreTxns, target, fx, (id) => prices[id]?.currency);
  let excludedForFx: ExcludedTrade[] = [];
  if (convertible.length < coreTxns.length) {
    const convertibleSet = new Set(convertible);
    const droppedInstrumentIds = new Set(
      coreTxns.filter((t) => t.instrumentId && !convertibleSet.has(t)).map((t) => t.instrumentId!),
    );
    if (droppedInstrumentIds.size > 0) {
      // Identity FX on purpose: the amounts are read back as the trade's own currency
      // (`trade.currency`), never as the display currency, and feed no total.
      excludedForFx = computeTrades({
        transactions: coreTxns,
        corporateActions: cas,
        prices: {},
        displayCurrency: target,
        fx: () => "1",
        method,
        now,
        costBasisMode,
        instruments: instrumentsMeta,
      })
        .trades.filter((t) => droppedInstrumentIds.has(t.instrumentId))
        .map((t) => ({
          ...(portfolioId !== undefined ? { portfolioId } : {}),
          instrumentId: t.instrumentId,
          currency: t.currency,
          status: t.status,
          entryDate: t.entryDate,
          exitDate: t.exitDate,
          invested: t.invested,
          realizedPnL: t.realizedPnL,
          dividends: t.dividends,
        }));
    }
  }
  const log = computeTrades({
    transactions: convertible,
    corporateActions: cas,
    prices,
    displayCurrency: target,
    fx,
    method,
    costBasisMode,
    instruments: instrumentsMeta,
    portfolioId,
    excludedCount: excludedForFx.length,
    now,
  });
  log.excludedForFx = excludedForFx;
  return log;
}

export function attachInstruments(log: TradeLog, meta: Map<string, InstrumentMeta>) {
  return {
    ...log,
    trades: log.trades.map((t) => ({
      ...t,
      instrument: meta.get(t.instrumentId) ?? null,
    })),
    excludedForFx: (log.excludedForFx ?? []).map((t) => ({
      ...t,
      instrument: meta.get(t.instrumentId) ?? null,
    })),
  };
}

export async function loadDrift(
  app: FastifyInstance,
  userId: string,
  portfolioId: string | null,
  allocation: {
    byAssetClass: { key: string; value: string; pct: number }[];
    byCurrency: { key: string; value: string; pct: number }[];
    byRegion: { key: string; value: string; pct: number }[];
    bySector: { key: string; value: string; pct: number }[];
  },
): Promise<Record<string, DriftRow[]>> {
  const rows = await app.db
    .select()
    .from(allocationTargets)
    .where(
      and(
        eq(allocationTargets.userId, userId),
        portfolioId
          ? eq(allocationTargets.portfolioId, portfolioId)
          : isNull(allocationTargets.portfolioId),
      ),
    );

  if (rows.length === 0) return {};

  const byDimension = new Map<string, { key: string; targetPct: number }[]>();
  for (const r of rows) {
    const existing = byDimension.get(r.dimension) ?? [];
    existing.push({ key: r.targetKey, targetPct: Number(r.targetPct) });
    byDimension.set(r.dimension, existing);
  }

  const DIMENSION_SLICES: Record<string, typeof allocation.byAssetClass> = {
    asset_class: allocation.byAssetClass,
    currency: allocation.byCurrency,
    region: allocation.byRegion,
    sector: allocation.bySector,
  };

  const result: Record<string, DriftRow[]> = {};
  for (const [dimension, targets] of byDimension) {
    const slices = DIMENSION_SLICES[dimension];
    if (!slices) continue;
    const drift = rebalancingDrift(slices, targets);
    if (drift.length > 0) result[dimension] = drift;
  }
  return result;
}
