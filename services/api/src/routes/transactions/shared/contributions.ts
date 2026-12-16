import type { FastifyInstance } from "fastify";
import {
  contributionStats,
  detectSparplans,
  xirr,
  type CashFlowPoint,
  gainSummary,
  type GainSummary,
  type ContributionStats,
  type CoreTransaction,
  type CorporateAction,
  type PortfolioSummary,
  type SparplanStats,
  partitionConvertible,
} from "@portfolio/core";
import { getFxRates, makeFxRateFn } from "../../../services/fx.js";
import { boundaryFlows, excludeFxMissingInstruments, type KindedCashFlowPoint } from "./flows.js";
import { instrumentMeta } from "./helpers.js";
import { Decimal } from "decimal.js";
import { valuationNow } from "../../../lib/valuation-now.js";

export function enrichContributions(
  stats: ContributionStats,
  currentValue: string,
  flows: KindedCashFlowPoint[],
  birthYear: number | null = null,
  portfolioType: "standard" | "child" = "standard",
  opts: {
    totalReturn?: boolean;
    retirementAge?: number | null;
  } = {},
) {
  // Money-as-Decimal: every money reduction/compare here runs through Decimal so
  // a long flow list can't accumulate float drift before the pct ratio is
  // computed. The two ratio outputs (simpleGainPct, totalReturnPct) stay as
  // numbers because they're percentages, not money — but their *inputs* are
  // Decimal-derived, so the precision is exact. #S2
  const net = new Decimal(stats.netContributed);
  const currentValueDec = new Decimal(currentValue);
  const simpleGainPct = net.gt(0) ? currentValueDec.minus(net).div(net).toNumber() : null;

  const gross = new Decimal(stats.totalContributed);
  // What came back out of the boundary (sale proceeds, dividends). A `merger` sell leg and
  // the dividend behind a `reinvestment` buy are NOT money the user received — their value
  // stayed invested and is already in `currentValue`, while `gross` (rightly) excludes the
  // merger/reinvestment buys. So those kinds count at their SIGNED amount: the merger sell
  // (+P) nets against its buy leg (−P), the reinvestment buy (−D) nets out the dividend
  // (+D) it was paid from (audit B8). The XIRR flow list below keeps every point — there
  // the pairs cancel naturally.
  const SWAP_KINDS = new Set(["merger", "reinvestment"]);
  const positiveFlows = flows.reduce((s, f) => {
    // A financing leg is already netted into `gross` (own money only, docs/loans.md): the
    // drawdown is borrowed money, never money received.
    if (f.financing) return s;
    const amt = new Decimal(f.amount);
    if (f.kind && SWAP_KINDS.has(f.kind)) return s.plus(amt);
    return amt.gt(0) ? s.plus(amt) : s;
  }, new Decimal(0));
  const totalReturnPct =
    (opts.totalReturn ?? true) && gross.gt(0)
      ? currentValueDec.plus(positiveFlows).minus(gross).div(gross).toNumber()
      : null;

  // xirr takes Number(amount) at its boundary (its Newton-Raphson iteration is
  // float-based), so the conversion here is a deliberate handoff to a float
  // algorithm — not a money computation in this file. #S2 leaves this alone.
  const asOf = valuationNow();
  const allFlows: CashFlowPoint[] = [...flows, { amount: currentValueDec.toNumber(), date: asOf }];
  const rate = flows.length ? xirr(allFlows) : NaN;
  const xirrVal = Number.isFinite(rate) ? rate : null;
  const seedAnnualReturn =
    xirrVal !== null && xirrVal > -0.5 && xirrVal < 0.5 ? xirrVal.toString() : "0.07";

  return {
    ...stats,
    currentValue,
    simpleGainPct,
    totalReturnPct,
    xirr: xirrVal,
    seedAnnualReturn,
    birthYear,
    portfolioType,
    retirementAge: opts.retirementAge ?? null,
    asOf: asOf.toISOString(),
  };
}

export async function buildContributions(
  app: FastifyInstance,
  coreTxns: CoreTransaction[],
  summary: PortfolioSummary,
  display: string,
  birthYear: number | null = null,
  portfolioType: "standard" | "child" = "standard",
  boundary: "inside" | "outside" = "outside",
  retirementAge: number | null = null,
  corporateActions: CorporateAction[] = [],
) {
  const ccys = [...new Set(coreTxns.map((t) => t.currency))];
  const rates = await getFxRates(app.db, ccys, display);
  const fx = makeFxRateFn(rates, display);
  // Exclude rows with no FX rate (audit B2) — reported as fxMissingCurrencies. Drop the
  // instruments the value side flagged `fxMissing` first (their QUOTE currency may be the
  // unrated one, which a transaction-currency check can't see), so contributions, XIRR
  // flows and `summary.netWorth` all exclude exactly the same instruments.
  const valued = excludeFxMissingInstruments(coreTxns, summary);
  const { convertible } = partitionConvertible(valued, display, fx);
  const stats = contributionStats({
    txns: convertible,
    displayCurrency: display,
    fx,
    boundary,
    corporateActions,
  });
  const flows = await boundaryFlows(app, valued, boundary, display, corporateActions);
  return enrichContributions(stats, summary.netWorth, flows, birthYear, portfolioType, {
    totalReturn: boundary === "outside",
    retirementAge,
  });
}

/**
 * One portfolio's contribution stats on the same instrument set the value side used
 * (fxMissing instruments excluded, unconvertible rows partitioned out — audit B2), so
 * `netContributed` pairs with `summary.netWorth` on a single boundary. Shared by
 * `buildContributions` consumers and the {@link GainSummary} on the summary/networth
 * responses (audit G2).
 */
export async function portfolioContributionStats(
  app: FastifyInstance,
  coreTxns: CoreTransaction[],
  summary: PortfolioSummary,
  display: string,
  boundary: "inside" | "outside",
  corporateActions: CorporateAction[] = [],
): Promise<ContributionStats> {
  const ccys = [...new Set(coreTxns.map((t) => t.currency))];
  const fx = makeFxRateFn(await getFxRates(app.db, ccys, display), display);
  const { convertible } = partitionConvertible(
    excludeFxMissingInstruments(coreTxns, summary),
    display,
    fx,
  );
  return contributionStats({
    txns: convertible,
    displayCurrency: display,
    fx,
    boundary,
    corporateActions,
  });
}

/** The single-portfolio {@link GainSummary} (audit G2). */
export async function buildGainSummary(
  app: FastifyInstance,
  coreTxns: CoreTransaction[],
  summary: PortfolioSummary,
  display: string,
  boundary: "inside" | "outside",
  corporateActions: CorporateAction[] = [],
): Promise<GainSummary> {
  const contribution = await portfolioContributionStats(
    app,
    coreTxns,
    summary,
    display,
    boundary,
    corporateActions,
  );
  return gainSummary({ summary, contribution, boundary });
}

export async function buildSparplanStats(
  app: FastifyInstance,
  coreTxns: CoreTransaction[],
  display: string,
): Promise<
  SparplanStats & {
    plans: (SparplanStats["plans"][number] & {
      symbol: string | null;
      name: string | null;
    })[];
  }
> {
  const ccys = [...new Set(coreTxns.map((t) => t.currency))];
  const rates = await getFxRates(app.db, ccys, display);
  const fx = makeFxRateFn(rates, display);
  const { convertible } = partitionConvertible(coreTxns, display, fx);
  const stats = detectSparplans({ txns: convertible, displayCurrency: display, fx });
  const meta = await instrumentMeta(
    app,
    stats.plans.map((p) => p.instrumentId),
  );
  return {
    ...stats,
    plans: stats.plans.map((p) => ({
      ...p,
      symbol: meta.get(p.instrumentId)?.symbol ?? null,
      name: meta.get(p.instrumentId)?.name ?? null,
    })),
  };
}
