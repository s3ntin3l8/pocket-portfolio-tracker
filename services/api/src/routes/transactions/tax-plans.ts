import type { FastifyInstance } from "fastify";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { Decimal } from "decimal.js";
import type { accountHolders } from "@portfolio/db";
import { holderTaxSettingsYear, portfolioTaxAllocationYear, portfolios } from "@portfolio/db";
import {
  allowanceUsageYTD,
  effectiveCapitalGainsTaxRate,
  mergeTradeLogs,
  partitionConvertible,
  taxSettingsFor,
  type AllowanceUsage,
  type CorporateAction,
  type CoreTransaction,
  type PortfolioSummary,
  type TradeLog,
} from "@portfolio/core";
import { mapPool } from "../../lib/promise-pool.js";
import { toDecimalSafe } from "../../lib/decimal-safe.js";
import { makeFxRateFn, type FxProvider } from "../../services/fx.js";
import type { InstrumentMeta } from "../../services/valuation.js";
import {
  collectVorabNeeds,
  estimateVorabFromPrices,
  loadVorabPrices,
} from "../../services/vorab-estimate.js";
import { buildTradeLog, loadValuation, PORTFOLIO_VALUATION_CONCURRENCY } from "./shared.js";
import {
  buildTfRates,
  computeIndonesianFinalTaxFromTradeLog,
  idExpectedForSources,
  convertLossCarryForward,
  foreignTaxCreditForYear,
  loadIdDepositFx,
  loadIdGoldFx,
  loadIdReportFx,
  lossCarryForwardFor,
  type DeTaxBook,
  type EurTaxAmountFn,
} from "./tax-helpers.js";

type HolderRow = typeof accountHolders.$inferSelect;

/** One depot's own FSA allocation for one tax year (`portfolio_tax_allocation_year`). */
export type DepotAllocationYear = {
  taxYear: number;
  taxAllowanceAnnual: string | null;
};

/**
 * The Freistellungsauftrag allocation of `portfolio` for `year` (docs/tax.md): the year's own
 * row (`portfolio_tax_allocation_year`) when a row exists for that year, else today's
 * `portfolios.taxAllowanceAnnual`. A year without a row keeps the pre-per-year behaviour.
 * A row for another year is ignored, so a mis-keyed lookup never reads another year's value.
 */
export function depotAllocationFor(
  portfolio: { taxAllowanceAnnual: string | null },
  yearRow: DepotAllocationYear | undefined,
  year: number,
): string | null {
  if (yearRow && yearRow.taxYear === year) return yearRow.taxAllowanceAnnual;
  return portfolio.taxAllowanceAnnual;
}

type PlanPortfolio = {
  id: string;
  cashCounted: boolean;
  taxAllowanceAnnual: string | null;
  country: string | null;
  cryptoTaxVenue: string | null;
  /** The depot's own allocation rows per tax year (`portfolio_tax_allocation_year`). */
  allocationYears: Map<number, DepotAllocationYear>;
};

/** One portfolio's trade log and the inputs the per-year tax reads, in the request's currency. */
export interface PortfolioTaxBook {
  portfolioId: string;
  /** Today's allocation (`portfolios.taxAllowanceAnnual`); fallback when a year has no row. */
  taxAllowanceAnnual: string | null;
  /** This depot's per-year allocation rows (`portfolio_tax_allocation_year`). */
  allocationYears: Map<number, DepotAllocationYear>;
  log: TradeLog;
  metaById: Map<string, InstrumentMeta>;
  coreTxns: CoreTransaction[];
  /** The convertible transactions the trade log was built from (German per-row figures). */
  deTxns: CoreTransaction[];
  summary: PortfolioSummary;
  corporateActions: CorporateAction[];
  portfolioCountry: string | null;
  cryptoTaxVenue: string | null;
  rateByCcy: Record<string, string>;
}

/**
 * Everything about one holder's tax that does not depend on the tax year: its portfolios, their
 * trade logs (with the estimated Vorabpauschale) and the merged log. `/networth/tax` computes one
 * year from it; the year ledger computes every year from the same plan.
 */
export interface HolderTaxPlan {
  holder: Pick<
    HolderRow,
    "id" | "name" | "taxAllowanceAnnual" | "capitalGainsTaxRate" | "churchTax" | "taxResidence"
  >;
  /** The holder's own settings per tax year (`holder_tax_settings_year`). */
  yearSettings: Map<number, typeof holderTaxSettingsYear.$inferSelect>;
  pfs: PlanPortfolio[];
  perPortfolio: PortfolioTaxBook[];
  mergedLog: TradeLog;
  meta: Map<string, InstrumentMeta>;
  /** Indonesian per-date FX loaders, loaded once per plan on first use. */
  idLoaders?: Promise<{
    depositFxAt: Awaited<ReturnType<typeof loadIdDepositFx>>;
    fxAt: Awaited<ReturnType<typeof loadIdReportFx>>;
    idrAt: Awaited<ReturnType<typeof loadIdGoldFx>>;
  }>;
}

/**
 * The holders `/networth/tax` reports on and their year-independent tax plans (docs/tax.md):
 * under DE, holders with an FSA allocation; under ID, every holder with a portfolio plus a
 * synthetic "Unallocated" holder for portfolios with none (only without a holder filter).
 * Valuations load once for every portfolio, the Vorabpauschale boundary prices in one query.
 */
export async function loadNetworthTaxPlans(
  app: FastifyInstance,
  ctx: {
    userId: string;
    holderId?: string;
    holderRows: HolderRow[];
    display: string;
    regime: "DE" | "ID";
    costBasisMode: Parameters<typeof loadValuation>[3];
    now: Date;
    /** The requested tax year: under DE the holder filter checks the depots' allocations for
     *  this year (per-year rows, else today's). Omitted by the year ledger (year-less), whose
     *  filter counts today's allocation or any non-zero per-year row. */
    year?: number;
  },
): Promise<HolderTaxPlan[]> {
  const { userId: id, holderId: filterHolderId, holderRows, display, regime, now } = ctx;
  // Every per-year depot allocation of the user's portfolios, in one query (DE reads them).
  // The join scopes the rows to the caller's own portfolios.
  const allocationRows =
    regime === "DE"
      ? await app.db
          .select({
            portfolioId: portfolioTaxAllocationYear.portfolioId,
            taxYear: portfolioTaxAllocationYear.taxYear,
            taxAllowanceAnnual: portfolioTaxAllocationYear.taxAllowanceAnnual,
          })
          .from(portfolioTaxAllocationYear)
          .innerJoin(portfolios, eq(portfolioTaxAllocationYear.portfolioId, portfolios.id))
          .where(eq(portfolios.userId, id))
      : [];
  const allocationYearsByPortfolio = new Map<string, Map<number, DepotAllocationYear>>();
  for (const r of allocationRows) {
    let byYear = allocationYearsByPortfolio.get(r.portfolioId);
    if (!byYear) {
      byYear = new Map();
      allocationYearsByPortfolio.set(r.portfolioId, byYear);
    }
    byYear.set(r.taxYear, { taxYear: r.taxYear, taxAllowanceAnnual: r.taxAllowanceAnnual });
  }
  // For ID regime, surface portfolios not yet linked to any account holder under a
  // synthetic "Unallocated" entry — they have ID tax obligations regardless of holder
  // membership, and excluding them was the W2 silent-zero bug. (DE regime: portfolios
  // without a holder can't carry an FSA allocation, so this surface is empty by design.)
  const unallocatedPortfolios: PlanPortfolio[] =
    regime === "ID" && filterHolderId == null
      ? (
          await app.db
            .select({
              id: portfolios.id,
              cashCounted: portfolios.cashCounted,
              taxAllowanceAnnual: portfolios.taxAllowanceAnnual,
              country: portfolios.country,
              cryptoTaxVenue: portfolios.cryptoTaxVenue,
            })
            .from(portfolios)
            .where(and(eq(portfolios.userId, id), isNull(portfolios.accountHolderId)))
        ).map((p) => ({ ...p, allocationYears: new Map<number, DepotAllocationYear>() }))
      : [];
  const effectiveHolders: HolderTaxPlan["holder"][] =
    unallocatedPortfolios.length > 0
      ? [
          {
            id: "__unallocated__",
            name: "Unallocated",
            taxAllowanceAnnual: null,
            capitalGainsTaxRate: null,
            churchTax: null,
            taxResidence: null,
          },
          ...holderRows,
        ]
      : [...holderRows];

  // Phase 0: each holder's portfolios + FSA allocation (cheap queries), dropping holders
  // the regime has nothing to say about.
  const holderPlans = (
    await mapPool(effectiveHolders, 2, async (holder) => {
      const pfs: PlanPortfolio[] =
        holder.id === "__unallocated__"
          ? unallocatedPortfolios
          : (
              await app.db
                .select({
                  id: portfolios.id,
                  cashCounted: portfolios.cashCounted,
                  taxAllowanceAnnual: portfolios.taxAllowanceAnnual,
                  country: portfolios.country,
                  cryptoTaxVenue: portfolios.cryptoTaxVenue,
                })
                .from(portfolios)
                .where(and(eq(portfolios.userId, id), eq(portfolios.accountHolderId, holder.id)))
            ).map((p) => ({
              ...p,
              allocationYears:
                allocationYearsByPortfolio.get(p.id) ?? new Map<number, DepotAllocationYear>(),
            }));
      if (pfs.length === 0) return null;
      const totalAllocated = pfs.reduce((sum, p) => {
        if (ctx.year !== undefined) {
          return sum.plus(
            toDecimalSafe(depotAllocationFor(p, p.allocationYears.get(ctx.year), ctx.year)),
          );
        }
        // Year-less (`/networth/years`, which resolves every year from this plan): today's
        // allocation, or any non-zero per-year row, so a depot whose only allocation is a
        // past-year row still surfaces its holder for that year.
        const today = toDecimalSafe(p.taxAllowanceAnnual);
        if (!today.isZero()) return sum.plus(today);
        const yearRow = [...p.allocationYears.values()].find(
          (r) => !toDecimalSafe(r.taxAllowanceAnnual).isZero(),
        );
        return sum.plus(toDecimalSafe(yearRow?.taxAllowanceAnnual));
      }, new Decimal(0));
      // Under DE, holders without any FSA allocation are filtered — the German summary
      // is meaningless without an allowance to allocate. A requested year checks that year's
      // allocations; the year ledger (no `year`) counts today's or any non-zero per-year row.
      // Under ID, every holder surfaces so the ID payload is reachable regardless of FSA
      // configuration.
      if (regime === "DE" && totalAllocated.isZero()) return null;
      return { holder, pfs };
    })
  ).filter((r): r is NonNullable<typeof r> => r != null);

  // Phase 1: valuations for every portfolio of every surfaced holder (bounded pool).
  const allPfs = holderPlans.flatMap((h) => h.pfs);
  const loaded = await mapPool(allPfs, PORTFOLIO_VALUATION_CONCURRENCY, (p) =>
    loadValuation(app, p.id, display, ctx.costBasisMode, p.cashCounted),
  );
  const valuationById = new Map(allPfs.map((p, i) => [p.id, loaded[i]!]));

  // Phase 2 needs every valuation from phase 1 (fund ids and first years come from the
  // loaded transactions), so valuations must load before the batched price query.
  // ONE boundary-price query for the union of fund ids and years (DE only).
  const vorabPriceOn =
    regime === "DE"
      ? await loadVorabPrices(
          app.db,
          loaded.map((v) => collectVorabNeeds(v.coreTxns, v.metaById)),
          now,
        )
      : null;

  // The per-year holder settings, in one query. Every id here comes from the caller's holders.
  const settingsHolderIds = holderPlans
    .map((h) => h.holder.id)
    .filter((hid) => hid !== "__unallocated__");
  const settingsRows =
    regime === "DE" && settingsHolderIds.length > 0
      ? await app.db
          .select()
          .from(holderTaxSettingsYear)
          .where(inArray(holderTaxSettingsYear.holderId, settingsHolderIds))
      : [];

  // Phase 3: per-holder trade logs (with the shared estimates).
  return mapPool(holderPlans, 2, async ({ holder, pfs }) => {
    const perPortfolio = await mapPool(pfs, PORTFOLIO_VALUATION_CONCURRENCY, async (p) => {
      const {
        coreTxns,
        prices,
        metaById,
        summary,
        fxRates: pFxRates,
        corporateActions: pCas,
      } = valuationById.get(p.id)!;
      const estimatedVorab = vorabPriceOn
        ? estimateVorabFromPrices(coreTxns, pCas, metaById, vorabPriceOn, now, app.log)
        : [];
      const logTxns = estimatedVorab.length > 0 ? [...coreTxns, ...estimatedVorab] : coreTxns;
      // The valuation's own rates, so the trade log and the German per-transaction rows
      // (foreign credit, year summary) convert with one rate map and drop the same
      // instruments for a missing rate (`partitionConvertible`, as `buildTradeLog` does).
      const log = await buildTradeLog(
        app,
        logTxns,
        prices,
        display,
        "fifo",
        ctx.costBasisMode,
        metaById,
        pCas,
        pFxRates,
      );
      const deTxns = partitionConvertible(
        logTxns,
        display,
        makeFxRateFn(pFxRates, display),
        (iid) => prices[iid]?.currency,
      ).convertible;
      return {
        portfolioId: p.id,
        taxAllowanceAnnual: p.taxAllowanceAnnual,
        allocationYears: p.allocationYears,
        log,
        metaById,
        coreTxns,
        deTxns,
        summary,
        corporateActions: pCas,
        portfolioCountry: p.country,
        cryptoTaxVenue: p.cryptoTaxVenue,
        rateByCcy: pFxRates as Record<string, string>,
      };
    });
    const meta = new Map<string, InstrumentMeta>();
    for (const { metaById } of perPortfolio) {
      for (const [k, v] of metaById) meta.set(k, v);
    }
    const mergedLog = mergeTradeLogs(
      perPortfolio.map((r) => ({
        ...r.log,
        trades: r.log.trades.map((t) => ({ ...t, portfolioId: r.portfolioId })),
      })),
      display,
      "fifo",
    );
    const yearSettings = new Map(
      settingsRows.filter((r) => r.holderId === holder.id).map((r) => [r.taxYear, r]),
    );
    return { holder, yearSettings, pfs, perPortfolio, mergedLog, meta };
  });
}

/**
 * The German inputs of a plan (docs/tax.md › German regime). Built once per plan; the holder's
 * settings (cap, rate, church tax) depend on the year, through `settingsFor(year)`.
 */
export function deTaxInputs(plan: HolderTaxPlan, toLog: EurTaxAmountFn | null) {
  const tfRates = buildTfRates(plan.mergedLog.trades, plan.meta);
  const assetClasses = Object.fromEntries(
    [...plan.meta.entries()].map(([iid, m]) => [iid, m.assetClass]),
  );
  // Euro amounts (cap, FSA slices, carry-forward): the distribution compares them
  // in EUR; the trade log is in `display`, so what is netted against it is converted
  // (no rate → unavailable, reported as fxMissing — never €1,000 read as 1,000 IDR).
  const settingsFor = (year: number) => {
    const rateSettings = taxSettingsFor(plan.holder, plan.yearSettings.get(year), year);
    const holderAllowanceCap = new Decimal(rateSettings.taxAllowanceAnnual);
    const allowanceAnnual = toLog
      ? new Decimal(toLog(holderAllowanceCap.toString())).toFixed(2)
      : "0";
    const taxRate = effectiveCapitalGainsTaxRate(rateSettings);
    return { rateSettings, taxRate, holderAllowanceCap, allowanceAnnual };
  };
  // German rows read the same convertible transactions the trade logs were built from.
  const books: DeTaxBook[] = plan.perPortfolio.map((p) => ({
    coreTxns: p.deTxns,
    portfolioCountry: p.portfolioCountry,
    metaById: p.metaById,
    fxRates: p.rateByCcy,
  }));
  return { tfRates, assetClasses, settingsFor, books };
}

/**
 * The holder's German allowance usage and estimated tax for `year`: `/networth/tax`'s
 * `allowanceUsage` (the year's loss carry-forward, the foreign credit for the year).
 * `forecastIncomeRestOfYear` only feeds the projected fields.
 */
export async function deUsageForYear(
  app: FastifyInstance,
  plan: HolderTaxPlan,
  inputs: ReturnType<typeof deTaxInputs>,
  year: number,
  display: string,
  toLog: EurTaxAmountFn | null,
  forecastIncomeRestOfYear = "0",
): Promise<{
  usage: AllowanceUsage;
  lossCarryForward: ReturnType<typeof convertLossCarryForward>;
}> {
  const lossCarryForward = convertLossCarryForward(
    await lossCarryForwardFor(app, plan.holder.id, year),
    toLog,
  );
  const { allowanceAnnual, taxRate, rateSettings } = inputs.settingsFor(year);
  const usage = allowanceUsageYTD({
    tradeLog: plan.mergedLog,
    tfRates: inputs.tfRates,
    allowanceAnnual,
    taxRate,
    rateSettings,
    year,
    forecastIncomeRestOfYear,
    assetClasses: inputs.assetClasses,
    lossCarryForward,
    foreignTaxCredit: await foreignTaxCreditForYear(
      app,
      inputs.books,
      display,
      year,
      inputs.tfRates,
    ),
  });
  return { usage, lossCarryForward };
}

/**
 * The holder's Indonesian final tax for `year` (`/networth/tax`'s `indonesianFinalTax`), on the
 * merged trade log. The per-date FX loaders do not depend on the year: they load once per plan.
 * `fxProvider` is `null` for a read-scoped PAT (cached rates only).
 */
export async function idTaxForYear(
  app: FastifyInstance,
  plan: HolderTaxPlan,
  year: number,
  display: string,
  fxProvider: FxProvider | null | undefined,
  /** Attach the rest-of-year `expected` payments (the Income forecast: costly, so only the
   *  report asks; the year ledger does not). */
  withExpected = false,
) {
  // The per-portfolio loadValuation returned fxRates for each portfolio's display
  // (its baseCurrency), not the networth-level `display`. Re-derive a display→
  // native→display map that covers every distinct native currency across all the
  // holder's portfolios. (mergeTradeLogs already folded the legs into display.)
  const displayRates = new Map<string, number>();
  for (const { rateByCcy } of plan.perPortfolio) {
    for (const [k, v] of Object.entries(rateByCcy ?? {})) displayRates.set(k, Number(v));
  }
  // Per portfolio: cash interest is classified by its own portfolio's country, and
  // its Rp7.5M exemption judged by its own portfolio's balance (one portfolio =
  // one bank).
  const incomeSources = plan.perPortfolio.map((p) => ({
    portfolioId: p.portfolioId,
    coreTxns: p.coreTxns,
    portfolioCountry: p.portfolioCountry,
  }));
  plan.idLoaders ??= (async () => ({
    depositFxAt: await loadIdDepositFx(app, incomeSources, fxProvider),
    fxAt: await loadIdReportFx(app, incomeSources, [plan.mergedLog], display, fxProvider),
    idrAt: await loadIdGoldFx(app, incomeSources, plan.meta, display, fxProvider),
  }))();
  const loaders = await plan.idLoaders;
  const idTax = computeIndonesianFinalTaxFromTradeLog({
    tradeLog: plan.mergedLog,
    incomeSources,
    cryptoBooks: plan.perPortfolio.map((p) => ({
      tradeLog: p.log,
      cryptoTaxVenue: p.cryptoTaxVenue,
      portfolioCountry: p.portfolioCountry,
    })),
    ...loaders,
    year,
    metaById: plan.meta,
    displayCurrency: display,
    fxRates: displayRates,
  });
  if (!withExpected) return idTax;
  const expected = await idExpectedForSources(
    app,
    plan.perPortfolio,
    plan.meta,
    display,
    displayRates,
    year,
  );
  return { ...idTax, expected };
}
