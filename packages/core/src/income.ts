import { Decimal } from "decimal.js";
import { incomeFlow } from "./cash.js";
import { convert, type FxRateFn } from "./networth.js";
import { toMonthKey } from "./date-utils.js";
import type { CoreTransaction } from "./types.js";

/** Trailing dividend/coupon net income (`incomeFlow`) per instrument since `since`, in display currency. */
export function trailingIncomeByInstrument(
  txns: CoreTransaction[],
  since: Date,
  displayCurrency: string,
  fx: FxRateFn,
): Record<string, string> {
  const acc: Record<string, Decimal> = {};
  for (const t of txns) {
    if ((t.type === "dividend" || t.type === "coupon") && t.instrumentId && t.executedAt >= since) {
      const amt = convert(incomeFlow(t).toString(), t.currency, displayCurrency, fx);
      acc[t.instrumentId] = (acc[t.instrumentId] ?? new Decimal(0)).add(amt);
    }
  }
  return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, v.toString()]));
}

/** Trailing yield = trailing income ÷ market value, or null when value is zero. */
export function trailingYield(trailingIncome: string, marketValue: string): string | null {
  const mv = new Decimal(marketValue);
  if (mv.isZero()) return null;
  return new Decimal(trailingIncome).div(mv).toString();
}

/** One dividend/coupon cash event, enriched with the instrument's metadata. */
export interface IncomeEntry {
  instrumentId: string | null;
  symbol?: string | null;
  name?: string | null;
  displayName?: string | null;
  assetClass?: string | null;
  type: string;
  price: string;
  /** Tax withheld on this payment (`transactions.tax`), same currency; adds back to the gross. */
  tax?: string;
  currency: string;
  executedAt: Date;
}

export interface YearIncome {
  year: string;
  /** Net received: what the payments credited, after fees and withholding (`incomeFlow`). */
  total: string;
  paymentCount: number;
  /**
   * Tax taken from the year's income: the withholding on each payment plus every standalone tax
   * debit (the Vorabpauschale). `total + taxWithheld` is the year's income before tax.
   */
  taxWithheld: string;
  /**
   * Of `total`: account (cash) interest, i.e. `interest` rows with no paying instrument, net.
   * Already inside `total`; reported apart so a page can label it without re-deriving.
   */
  cashInterest: string;
}
export interface MonthIncome {
  month: string;
  total: string;
}
export interface InstrumentIncome {
  instrumentId: string | null;
  symbol: string | null;
  name: string | null;
  displayName: string | null;
  total: string;
  pct: number;
  /**
   * Number of income transactions for this instrument over its lifetime: the same rows `total`
   * sums (one per row, the unit the scope-wide `paymentCount` and `byYear[].paymentCount` use).
   * A payment held in two depots on the same day therefore counts twice.
   */
  paymentCount: number;
}
export interface AssetClassIncome {
  assetClass: string;
  total: string;
  pct: number;
}
export interface CurrencyIncome {
  currency: string;
  totalNative: string;
  totalNormalized: string;
}

export interface IncomeStats {
  byYear: YearIncome[];
  monthly: MonthIncome[];
  ttm: string;
  thisYear: string;
  lastYear: string;
  deltaAbs: string;
  deltaPct: number | null;
  forecastNextYear: string;
  /** Cash interest inside `forecastNextYear`: the trailing twelve months carried forward. */
  forecastNextYearCashInterest: string;
  forecastRestOfYear: string;
  /** Cash interest inside `forecastRestOfYear`: the carried-forward year's share still to come. */
  forecastRestOfYearCashInterest: string;
  forecastFullYear: string;
  lifetimeTotal: string;
  byInstrument: InstrumentIncome[];
  byAssetClass: AssetClassIncome[];
  byAssetClassTtm: AssetClassIncome[];
  byCurrency: CurrencyIncome[];
  byCurrencyTtm: CurrencyIncome[];
  paymentCount: number;
  averagePerPayment: string;
}

/**
 * Income that is not a payment from an instrument: account interest, a broker bonus, and the
 * standalone tax debit (the Vorabpauschale) that reduces income. `amount` is the signed net
 * `incomeFlow` of the row in `currency`.
 */
export interface OtherIncomeEntry {
  type: string;
  amount: string;
  /** Tax this row took: an interest payment's withholding, or a tax debit's own amount. */
  tax?: string;
  currency: string;
  executedAt: Date;
  /** The paying instrument, when there is one (an instrument's `interest`); none = cash. */
  instrumentId?: string | null;
}

export interface AggregateIncomeInput {
  events: IncomeEntry[];
  /**
   * Non-instrument income, counted in every TOTAL (lifetime, per year/month, trailing year, this
   * and last year, per currency, the "cash" class) so that the page agrees with the summary's
   * income, but never in the per-instrument bars or the yields, which are about securities. Cash
   * interest (an `interest` row with no instrument) also feeds the forecasts, carried forward at
   * the trailing twelve months' level; bonuses and tax debits are not projected.
   */
  otherEvents?: OtherIncomeEntry[];
  displayCurrency: string;
  fx: FxRateFn;
  now?: Date;
  forecastCoupons?: { amount: string; currency: string }[];
  restOfYearCoupons?: { amount: string; currency: string }[];
  projectedDividends?: { amount: string; currency: string }[];
  projectedDividendsNextYear?: { amount: string; currency: string }[];
  heldQty?: Map<string, string>;
  qtyAt?: (instrumentId: string, at: Date) => string;
}

const ZERO = () => new Decimal(0);

export function aggregateIncome(input: AggregateIncomeInput): IncomeStats {
  const { events, displayCurrency } = input;
  const fx: FxRateFn = input.fx;
  const now = input.now ?? new Date();

  const ttmStart = new Date(now);
  ttmStart.setUTCFullYear(ttmStart.getUTCFullYear() - 1);
  const currentYear = now.getUTCFullYear();

  const byYear = new Map<string, { total: Decimal; count: number; tax: Decimal; cash: Decimal }>();
  const byMonth = new Map<string, Decimal>();
  const byInstrument = new Map<
    string,
    {
      symbol: string | null;
      name: string | null;
      displayName: string | null;
      total: Decimal;
      paymentCount: number;
    }
  >();
  const byClass = new Map<string, Decimal>();
  const byClassTtm = new Map<string, Decimal>();
  const byCurrency = new Map<string, { native: Decimal; normalized: Decimal }>();
  const byCurrencyTtm = new Map<string, { native: Decimal; normalized: Decimal }>();

  const addToBreakdowns = (
    cls: string,
    currency: string,
    native: string,
    normalized: Decimal,
    inTtm: boolean,
  ) => {
    byClass.set(cls, (byClass.get(cls) ?? ZERO()).add(normalized));
    const cur = byCurrency.get(currency) ?? { native: ZERO(), normalized: ZERO() };
    byCurrency.set(currency, {
      native: cur.native.add(native),
      normalized: cur.normalized.add(normalized),
    });
    if (inTtm) {
      byClassTtm.set(cls, (byClassTtm.get(cls) ?? ZERO()).add(normalized));
      const curTtm = byCurrencyTtm.get(currency) ?? { native: ZERO(), normalized: ZERO() };
      byCurrencyTtm.set(currency, {
        native: curTtm.native.add(native),
        normalized: curTtm.normalized.add(normalized),
      });
    }
  };

  let lifetime = ZERO();
  let ttm = ZERO();
  let ttmDividends = ZERO();
  let thisYear = ZERO();
  let lastYear = ZERO();

  for (const e of events) {
    const amount = new Decimal(convert(e.price, e.currency, displayCurrency, fx));
    const year = String(e.executedAt.getUTCFullYear());
    const month = toMonthKey(e.executedAt);

    lifetime = lifetime.add(amount);

    const y = byYear.get(year) ?? { total: ZERO(), count: 0, tax: ZERO(), cash: ZERO() };
    byYear.set(year, {
      total: y.total.add(amount),
      count: y.count + 1,
      tax: y.tax.add(convert(e.tax ?? "0", e.currency, displayCurrency, fx)),
      cash: y.cash,
    });

    byMonth.set(month, (byMonth.get(month) ?? ZERO()).add(amount));

    const instKey = e.instrumentId ?? "—";
    const inst = byInstrument.get(instKey) ?? {
      symbol: e.symbol ?? null,
      name: e.name ?? null,
      displayName: e.displayName ?? null,
      total: ZERO(),
      paymentCount: 0,
    };
    byInstrument.set(instKey, {
      ...inst,
      total: inst.total.add(amount),
      paymentCount: inst.paymentCount + 1,
    });

    const inTtm = e.executedAt >= ttmStart;
    addToBreakdowns(e.assetClass ?? "equity", e.currency, e.price, amount, inTtm);

    if (inTtm) {
      ttm = ttm.add(amount);
      if (e.type === "dividend") {
        let scaledAmount = amount;
        if (e.instrumentId && input.heldQty) {
          const currentQtyStr = input.heldQty.get(e.instrumentId);
          if (currentQtyStr) {
            const currentQty = new Decimal(currentQtyStr);
            const histQtyStr = input.qtyAt ? input.qtyAt(e.instrumentId, e.executedAt) : "0";
            const histQty = new Decimal(histQtyStr);
            if (histQty.gt(0)) {
              scaledAmount = amount.mul(currentQty).div(histQty);
            }
          } else {
            scaledAmount = ZERO();
          }
        }
        ttmDividends = ttmDividends.add(scaledAmount);
      }
    }
    if (e.executedAt.getUTCFullYear() === currentYear) thisYear = thisYear.add(amount);
    else if (e.executedAt.getUTCFullYear() === currentYear - 1) lastYear = lastYear.add(amount);
  }

  // What the securities alone paid: the base the per-instrument bars are shares of (they must sum
  // to 100%, whatever interest and bonuses sit beside them).
  const securitiesLifetime = lifetime;
  let otherCount = 0;
  // Account/cash interest of the trailing twelve months: what the forecasts carry forward.
  let ttmCashInterest = ZERO();
  // What the payments alone add up to: the tax debit reduces the totals but is not a payment,
  // so it is out of the average's numerator as it is out of its denominator.
  let paymentsTotal = lifetime;
  for (const e of input.otherEvents ?? []) {
    const amount = new Decimal(convert(e.amount, e.currency, displayCurrency, fx));
    const year = String(e.executedAt.getUTCFullYear());
    lifetime = lifetime.add(amount);
    // A tax debit reduces the totals but is not a payment: it is not counted as one.
    const counts = e.type !== "tax";
    if (counts) {
      otherCount++;
      paymentsTotal = paymentsTotal.add(amount);
    }
    const y = byYear.get(year) ?? { total: ZERO(), count: 0, tax: ZERO(), cash: ZERO() };
    byYear.set(year, {
      total: y.total.add(amount),
      count: y.count + (counts ? 1 : 0),
      tax: y.tax.add(convert(e.tax ?? "0", e.currency, displayCurrency, fx)),
      cash: e.type === "interest" && e.instrumentId == null ? y.cash.add(amount) : y.cash,
    });
    const month = toMonthKey(e.executedAt);
    byMonth.set(month, (byMonth.get(month) ?? ZERO()).add(amount));
    const inTtm = e.executedAt >= ttmStart;
    addToBreakdowns("cash", e.currency, e.amount, amount, inTtm);
    if (inTtm) ttm = ttm.add(amount);
    if (inTtm && e.type === "interest" && e.instrumentId == null) {
      ttmCashInterest = ttmCashInterest.add(amount);
    }
    if (e.executedAt.getUTCFullYear() === currentYear) thisYear = thisYear.add(amount);
    else if (e.executedAt.getUTCFullYear() === currentYear - 1) lastYear = lastYear.add(amount);
  }

  const pct = (v: Decimal) => (lifetime.lte(0) ? 0 : v.div(lifetime).toNumber());
  const pctTtm = (v: Decimal) => (ttm.lte(0) ? 0 : v.div(ttm).toNumber());
  const pctOfSecurities = (v: Decimal) =>
    securitiesLifetime.lte(0) ? 0 : v.div(securitiesLifetime).toNumber();
  const formatByClass = (
    m: Map<string, Decimal>,
    share: (v: Decimal) => number,
  ): AssetClassIncome[] =>
    [...m.entries()]
      .map(([assetClass, total]) => ({
        assetClass,
        total: total.toString(),
        pct: share(total),
      }))
      .sort((a, b) => Number(b.total) - Number(a.total));
  const formatByCurrency = (
    m: Map<string, { native: Decimal; normalized: Decimal }>,
  ): CurrencyIncome[] =>
    [...m.entries()]
      .map(([currency, v]) => ({
        currency,
        totalNative: v.native.toString(),
        totalNormalized: v.normalized.toString(),
      }))
      .sort((a, b) => Number(b.totalNormalized) - Number(a.totalNormalized));
  const deltaAbs = thisYear.sub(lastYear);
  const couponForecast = (input.forecastCoupons ?? []).reduce(
    (s, c) => s.add(convert(c.amount, c.currency, displayCurrency, fx)),
    ZERO(),
  );
  const nextYearDividendForecast =
    input.projectedDividendsNextYear !== undefined
      ? input.projectedDividendsNextYear.reduce(
          (s, d) => s.add(convert(d.amount, d.currency, displayCurrency, fx)),
          ZERO(),
        )
      : // Fallback to the scaled on-position TTM: zero for sold-out instruments,
        // reflecting that no future income is expected from a closed position.
        ttmDividends;
  // Cash interest has no schedule: assume the last twelve months repeat. The rest of this year is
  // the share of the year still ahead, by whole UTC days.
  const forecastNextYearCashInterest = ttmCashInterest;
  const msPerDay = 86_400_000;
  const todayUtc = Date.UTC(currentYear, now.getUTCMonth(), now.getUTCDate());
  const daysLeft = Math.max(0, (Date.UTC(currentYear, 11, 31) - todayUtc) / msPerDay);
  const daysInYear = (Date.UTC(currentYear + 1, 0, 1) - Date.UTC(currentYear, 0, 1)) / msPerDay;
  const forecastRestOfYearCashInterest = ttmCashInterest.mul(daysLeft).div(daysInYear);
  const forecast = nextYearDividendForecast.add(couponForecast).add(forecastNextYearCashInterest);

  const restOfYearCouponSum = (input.restOfYearCoupons ?? []).reduce(
    (s, c) => s.add(convert(c.amount, c.currency, displayCurrency, fx)),
    ZERO(),
  );
  const projectedDividendSum = (input.projectedDividends ?? []).reduce(
    (s, d) => s.add(convert(d.amount, d.currency, displayCurrency, fx)),
    ZERO(),
  );
  const forecastRestOfYear = restOfYearCouponSum
    .add(projectedDividendSum)
    .add(forecastRestOfYearCashInterest);
  const forecastFullYear = thisYear.add(forecastRestOfYear);

  const count = events.length + otherCount;

  return {
    byYear: [...byYear.entries()]
      .map(([year, v]) => ({
        year,
        total: v.total.toString(),
        paymentCount: v.count,
        taxWithheld: v.tax.toString(),
        cashInterest: v.cash.toString(),
      }))
      .sort((a, b) => a.year.localeCompare(b.year)),
    monthly: [...byMonth.entries()]
      .map(([month, total]) => ({ month, total: total.toString() }))
      .sort((a, b) => a.month.localeCompare(b.month)),
    ttm: ttm.toString(),
    thisYear: thisYear.toString(),
    lastYear: lastYear.toString(),
    deltaAbs: deltaAbs.toString(),
    deltaPct: lastYear.isZero() ? null : deltaAbs.div(lastYear).toNumber(),
    forecastNextYear: forecast.toString(),
    forecastNextYearCashInterest: forecastNextYearCashInterest.toString(),
    forecastRestOfYear: forecastRestOfYear.toString(),
    forecastRestOfYearCashInterest: forecastRestOfYearCashInterest.toString(),
    forecastFullYear: forecastFullYear.toString(),
    lifetimeTotal: lifetime.toString(),
    byInstrument: [...byInstrument.entries()]
      .map(([instrumentId, v]) => ({
        instrumentId: instrumentId === "—" ? null : instrumentId,
        symbol: v.symbol,
        name: v.name,
        displayName: v.displayName,
        total: v.total.toString(),
        pct: pctOfSecurities(v.total),
        paymentCount: v.paymentCount,
      }))
      .sort((a, b) => Number(b.total) - Number(a.total)),
    byAssetClass: formatByClass(byClass, pct),
    byAssetClassTtm: formatByClass(byClassTtm, pctTtm),
    byCurrency: formatByCurrency(byCurrency),
    byCurrencyTtm: formatByCurrency(byCurrencyTtm),
    paymentCount: count,
    averagePerPayment: count > 0 ? paymentsTotal.div(count).toString() : "0",
  };
}
