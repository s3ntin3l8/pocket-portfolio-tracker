import { Decimal } from "decimal.js";
import { D, ZERO } from "../decimal.js";
import { effectiveMultiplier, computePotsUsage, isSection23Class } from "../tax-helpers.js";
import type { YearTax } from "../trade-log.js";
import {
  churchTaxKapestRate,
  DEFAULT_CAPITAL_GAINS_TAX_RATE,
  DEFAULT_CHURCH_TAX_RATE,
  effectiveCapitalGainsTaxRate,
} from "./rates.js";
import type { AllowanceUsageInput, AllowanceUsage } from "./types.js";

const STATUTORY_RATE = D(DEFAULT_CAPITAL_GAINS_TAX_RATE);
const KAPEST = D("0.25");
const SOLI_ON_KAPEST = D("1.055");
const CHURCH_K = D(DEFAULT_CHURCH_TAX_RATE);
const CHURCH_RATE = D(effectiveCapitalGainsTaxRate({ churchTax: true }));

/**
 * Tax on the taxable excess after a §32d Abs. 5 foreign-tax credit.
 *
 * At the statutory 26.375% the credit reduces the 25% Kapitalertragsteuer and the
 * 5.5% Solidaritätszuschlag is recomputed on what remains. Church tax without an
 * explicit rate works the same way: the credit reduces the KapESt `e × excess`
 * (e = 25% / (1 + 25%·k)), and Soli and church tax are computed on the remainder, so
 * the total is `(e × excess − credit) × (1 + 5.5% + k)`. Any other rate (one the holder
 * entered, or a call without `rateSettings`) is reduced by the credit and floored at
 * zero — that rate is not split back into its parts.
 */
export function taxAfterForeignCredit(
  excess: Decimal,
  rate: Decimal,
  credit: Decimal,
  rateSettings?: AllowanceUsageInput["rateSettings"],
): { tax: Decimal; applied: Decimal } {
  if (excess.lte(ZERO)) return { tax: ZERO, applied: ZERO };
  const offered = Decimal.max(ZERO, credit);
  if (rate.eq(STATUTORY_RATE)) {
    const kapest = excess.times(KAPEST);
    const applied = Decimal.min(offered, kapest);
    return { tax: kapest.minus(applied).times(SOLI_ON_KAPEST), applied };
  }
  if (
    rateSettings?.churchTax &&
    !rateSettings.capitalGainsTaxRate?.trim() &&
    rate.eq(CHURCH_RATE)
  ) {
    const kapest = excess.times(churchTaxKapestRate(CHURCH_K));
    const applied = Decimal.min(offered, kapest);
    const onKapest = SOLI_ON_KAPEST.plus(CHURCH_K);
    return { tax: kapest.minus(applied).times(onKapest), applied };
  }
  const grossTax = Decimal.max(ZERO, excess.times(rate));
  const applied = Decimal.min(offered, grossTax);
  return { tax: grossTax.minus(applied), applied };
}

/** Gains and losses of one pot's disposals: each sale's result (its FIFO legs summed) is a gain
 *  or a loss, so one sale never counts on both sides. `losses` is a positive magnitude. */
export interface DisposalTotals {
  gains: Decimal;
  losses: Decimal;
}

/** What Teilfreistellung exempted for one instrument in the year (signed: an exempt part of a
 *  loss is negative, and so is the exempt part of a Vorabpauschale disposal credit). */
export interface InstrumentExemption {
  rate: string;
  disposals: Decimal;
  income: Decimal;
  vorabpauschale: Decimal;
}

/**
 * One walk over a trade log for a German tax year, shared by {@link allowanceUsageYTD} and the
 * year summary so the two can never disagree: the pot subtotals the allowance is netted from
 * are sums of exactly the figures the summary breaks down.
 */
export interface DeYearWalk {
  /** The tax year walked. */
  year: number;
  /** Stock pot (Aktien) disposals, before and after Teilfreistellung (shares have none). */
  stock: { gross: DisposalTotals; adjusted: DisposalTotals };
  /** General pot disposals (funds, bonds, ...), before and after Teilfreistellung. */
  general: { gross: DisposalTotals; adjusted: DisposalTotals };
  /** Vorabpauschale accrued in the year, gross; split by broker-booked vs estimated. */
  vorabBookedGross: Decimal;
  vorabEstimatedGross: Decimal;
  /** Disposal credit (§19 Abs. 1 InvStG) in the year, gross. */
  vorabCreditedGross: Decimal;
  vorabAccrued: Decimal;
  vorabCredited: Decimal;
  vorabEstimated: boolean;
  /** All income of the year (net + withholding), before Teilfreistellung. */
  incomeGross: Decimal;
  /** The same after Teilfreistellung: what goes into the general pot. */
  incomeAdjusted: Decimal;
  /** Teilfreistellung per instrument with a non-zero rate and something exempted. */
  exemptions: Map<string, InstrumentExemption>;
}

const emptyTotals = (): DisposalTotals => ({ gains: ZERO, losses: ZERO });

function addResult(t: DisposalTotals, result: Decimal): void {
  if (result.gt(ZERO)) t.gains = t.gains.plus(result);
  else if (result.lt(ZERO)) t.losses = t.losses.plus(result.neg());
}

export function walkDeYear(
  input: Pick<AllowanceUsageInput, "tradeLog" | "tfRates" | "assetClasses">,
  year: number,
): DeYearWalk {
  const assetClasses = input.assetClasses ?? {};
  const walk: DeYearWalk = {
    year,
    stock: { gross: emptyTotals(), adjusted: emptyTotals() },
    general: { gross: emptyTotals(), adjusted: emptyTotals() },
    vorabBookedGross: ZERO,
    vorabEstimatedGross: ZERO,
    vorabCreditedGross: ZERO,
    vorabAccrued: ZERO,
    vorabCredited: ZERO,
    vorabEstimated: false,
    incomeGross: ZERO,
    incomeAdjusted: ZERO,
    exemptions: new Map(),
  };
  const exemption = (instrumentId: string): InstrumentExemption => {
    let e = walk.exemptions.get(instrumentId);
    if (!e) {
      e = {
        rate: D(input.tfRates[instrumentId] ?? "0").toString(),
        disposals: ZERO,
        income: ZERO,
        vorabpauschale: ZERO,
      };
      walk.exemptions.set(instrumentId, e);
    }
    return e;
  };

  for (const trade of input.tradeLog.trades) {
    const assetClass = assetClasses[trade.instrumentId];
    if (isSection23Class(assetClass)) continue;
    const pot = assetClass === "equity" ? walk.stock : walk.general;

    const multiplier = effectiveMultiplier(input.tfRates[trade.instrumentId] ?? "0");
    const exempts = !multiplier.eq(1);

    // One sale = the legs of one sell date within this episode (FIFO splits a sale into one
    // leg per consumed lot; their signs can differ, the sale's result is their sum).
    const sales = new Map<string, Decimal>();
    for (const leg of trade.legs) {
      if (leg.taxYear !== year) continue;
      sales.set(leg.sellDate, (sales.get(leg.sellDate) ?? ZERO).plus(D(leg.gain)));

      const credit = D(leg.vorabCredit ?? "0");
      if (credit.gt(ZERO)) {
        walk.vorabCreditedGross = walk.vorabCreditedGross.plus(credit);
        walk.vorabCredited = walk.vorabCredited.plus(credit.times(multiplier));
        if (exempts) {
          const e = exemption(trade.instrumentId);
          e.vorabpauschale = e.vorabpauschale.minus(credit.minus(credit.times(multiplier)));
        }
      }
    }
    for (const gross of sales.values()) {
      const adjusted = gross.times(multiplier);
      addResult(pot.gross, gross);
      addResult(pot.adjusted, adjusted);
      if (exempts) {
        const e = exemption(trade.instrumentId);
        e.disposals = e.disposals.plus(gross.minus(adjusted));
      }
    }

    for (const va of trade.vorabByYear ?? []) {
      if (va.year !== year) continue;
      const amt = D(va.amount);
      if (amt.gt(ZERO)) {
        if (va.estimated) {
          walk.vorabEstimatedGross = walk.vorabEstimatedGross.plus(amt);
          walk.vorabEstimated = true;
        } else {
          walk.vorabBookedGross = walk.vorabBookedGross.plus(amt);
        }
        walk.vorabAccrued = walk.vorabAccrued.plus(amt.times(multiplier));
        if (exempts) {
          const e = exemption(trade.instrumentId);
          e.vorabpauschale = e.vorabpauschale.plus(amt.minus(amt.times(multiplier)));
        }
      }
    }
  }

  // Income pool. dividendsByYear is the gross-able total; the instrument-attributed part
  // (incomeByInstrumentYear) gets that instrument's Teilfreistellung (30% equity ETF,
  // 15% mutual fund, or the per-instrument override) — fund DISTRIBUTIONS are partially
  // exempt just like fund gains. Instrument-less income (e.g. account interest) and
  // fixtures without the per-instrument split stay unadjusted.
  const incomeEntry: YearTax | undefined = input.tradeLog.dividendsByYear.find(
    (e) => e.year === year,
  );
  walk.incomeGross = incomeEntry ? D(incomeEntry.amount).plus(D(incomeEntry.tax)) : ZERO;
  let incomeAdjusted = walk.incomeGross;
  for (const e of input.tradeLog.incomeByInstrumentYear ?? []) {
    if (e.year !== year) continue;
    const gross = D(e.amount).plus(D(e.tax));
    const exempt = gross.minus(
      gross.times(effectiveMultiplier(input.tfRates[e.instrumentId] ?? "0")),
    );
    incomeAdjusted = incomeAdjusted.minus(exempt);
    if (!exempt.isZero()) {
      const x = exemption(e.instrumentId);
      x.income = x.income.plus(exempt);
    }
  }
  walk.incomeAdjusted = incomeAdjusted;
  return walk;
}

/** Net of a pot's disposals after Teilfreistellung (gains − losses). */
export function disposalsNet(t: DisposalTotals): Decimal {
  return t.gains.minus(t.losses);
}

/** `walk` lets a caller that already walked this same input (the year summary) reuse it
 *  instead of walking the trade log a second time. It must be `walkDeYear(input, year)`; a walk
 *  of another year throws rather than produce the wrong pots. */
export function allowanceUsageYTD(input: AllowanceUsageInput, walk?: DeYearWalk): AllowanceUsage {
  const year = input.year ?? new Date().getUTCFullYear();
  const allowance = D(input.allowanceAnnual);
  const taxRate = D(input.taxRate ?? DEFAULT_CAPITAL_GAINS_TAX_RATE);
  const currency = input.tradeLog.displayCurrency;

  if (walk && walk.year !== year) {
    throw new Error(`allowanceUsageYTD: a walk of ${walk.year} passed for tax year ${year}`);
  }
  walk ??= walkDeYear(input, year);
  const stockSubtotal = disposalsNet(walk.stock.adjusted);
  const generalTradeSubtotal = disposalsNet(walk.general.adjusted);
  const { vorabAccrued, vorabCredited, vorabEstimated } = walk;
  const incomeGross = walk.incomeAdjusted;
  const positiveIncome = Decimal.max(ZERO, incomeGross);

  const vorabNet = vorabAccrued.minus(vorabCredited);
  const generalSubtotalNoForecast = generalTradeSubtotal.plus(incomeGross).plus(vorabNet);
  const forecastGross = Decimal.max(ZERO, D(input.forecastIncomeRestOfYear ?? "0"));
  const generalSubtotalWithForecast = generalSubtotalNoForecast.plus(forecastGross);

  const stockCF = Decimal.max(ZERO, D(input.lossCarryForward?.stock ?? "0"));
  const generalCF = Decimal.max(ZERO, D(input.lossCarryForward?.general ?? "0"));
  // One-way loss netting (see computePotsUsage): general-pot losses offset stock gains;
  // stock losses never offset general gains. Projected (with rest-of-year forecast
  // income) is netted separately because the forecast can flip the general pot positive.
  const { stockUsed, generalUsed: generalUsedYtd } = computePotsUsage(
    stockSubtotal,
    generalSubtotalNoForecast,
    input.lossCarryForward,
  );
  const { stockUsed: stockUsedProjected, generalUsed: generalUsedProjected } = computePotsUsage(
    stockSubtotal,
    generalSubtotalWithForecast,
    input.lossCarryForward,
  );

  const rawUsed = stockUsed.plus(generalUsedYtd);
  const usedYtd = Decimal.min(rawUsed, allowance);
  const remaining = Decimal.max(ZERO, allowance.minus(usedYtd));
  const taxSavingAvailable = remaining.times(taxRate);
  const taxableExcess = Decimal.max(ZERO, rawUsed.minus(allowance));
  const afterCredit = taxAfterForeignCredit(
    taxableExcess,
    taxRate,
    D(input.foreignTaxCredit ?? "0"),
    input.rateSettings,
  );

  const rawProjected = stockUsedProjected.plus(generalUsedProjected);
  const projectedUsedFullYear = Decimal.min(rawProjected, allowance);
  const projectedRemaining = Decimal.max(ZERO, allowance.minus(projectedUsedFullYear));
  const projectedTaxSavingAvailable = projectedRemaining.times(taxRate);

  return {
    year,
    allowanceAnnual: allowance.toFixed(2),
    realizedGainsAdjusted: stockSubtotal.plus(generalTradeSubtotal).toFixed(2),
    incomeYtd: positiveIncome.toFixed(2),
    vorabpauschaleAccrued: vorabAccrued.toFixed(2),
    vorabpauschaleCredited: vorabCredited.toFixed(2),
    ...(vorabEstimated ? { vorabpauschaleEstimated: true } : {}),
    stockPot: {
      netGainLoss: stockSubtotal.toFixed(2),
      carryForwardApplied: stockCF.toFixed(2),
      used: stockUsed.toFixed(2),
    },
    generalPot: {
      netGainLoss: generalSubtotalNoForecast.toFixed(2),
      carryForwardApplied: generalCF.toFixed(2),
      used: generalUsedYtd.toFixed(2),
    },
    usedYtd: usedYtd.toFixed(2),
    taxableExcess: taxableExcess.toFixed(2),
    foreignTaxCredit: afterCredit.applied.toFixed(2),
    estimatedTax: afterCredit.tax.toFixed(2),
    remaining: remaining.toFixed(2),
    taxRate: taxRate.toString(),
    taxSavingAvailable: taxSavingAvailable.toFixed(2),
    currency,
    forecastIncomeRestOfYear: forecastGross.toFixed(2),
    projectedUsedFullYear: projectedUsedFullYear.toFixed(2),
    projectedRemaining: projectedRemaining.toFixed(2),
    projectedTaxSavingAvailable: projectedTaxSavingAvailable.toFixed(2),
  };
}
