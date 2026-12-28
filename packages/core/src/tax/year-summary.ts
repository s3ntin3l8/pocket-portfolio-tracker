import { Decimal } from "decimal.js";
import { D, ZERO } from "../decimal.js";
import { allowanceUsageYTD, disposalsNet, walkDeYear, type DisposalTotals } from "./compute.js";
import {
  churchTaxKapestRate,
  DEFAULT_CAPITAL_GAINS_TAX_RATE,
  DEFAULT_CHURCH_TAX_RATE,
} from "./rates.js";
import type { AllowanceUsage, AllowanceUsageInput } from "./types.js";

/** How an income transaction is reported: a fund's dividend is a distribution. */
export type DeIncomeKind = "dividend" | "distribution" | "interest" | "coupon";

/** One income transaction of the year, gross (net received + withholding), in the trade log's
 *  currency and converted exactly as the trade log converts it. */
export interface DeIncomeRow {
  kind: DeIncomeKind;
  gross: string;
}

/**
 * The tax one transaction of the year withheld, in the trade log's currency. Either itemised
 * (the four tax amounts of its source document) or one unsplit amount (`notItemised`) — never
 * both, so nothing is counted twice. `notItemisedForeign` marks an unsplit amount that is
 * foreign withholding (it is credited as such, docs/tax.md "Foreign withholding").
 */
export interface DeWithholdingRow {
  kapitalertragsteuer?: string;
  solidaritaetszuschlag?: string;
  kirchensteuer?: string;
  quellensteuer?: string;
  notItemised?: string;
  notItemisedForeign?: boolean;
  /** The transaction it was withheld on, listed under each kind it contributes to. */
  transactionId?: string;
}

/** One income transaction with foreign withholding: what was withheld, what is creditable
 *  after the 25% row cap (before the year cap), and the source country (null = unknown). */
export interface DeForeignRow {
  country: string | null;
  /** The income transaction, listed under its country. */
  transactionId?: string;
  withheld: string;
  creditable: string;
}

export const WITHHELD_KINDS = [
  "kapitalertragsteuer",
  "solidaritaetszuschlag",
  "kirchensteuer",
  "quellensteuer",
  "notItemised",
] as const;
export type WithheldKind = (typeof WITHHELD_KINDS)[number];

export interface DeTaxYearSummaryInput extends Omit<AllowanceUsageInput, "foreignTaxCredit"> {
  /** The holder's own settings, used to split the estimated tax into its parts. */
  rateSettings: { capitalGainsTaxRate?: string | null; churchTax?: boolean | null };
  /** Where the holder settings used for the year came from (`taxSettingsFor`). */
  holderSettings?: "current" | "year";
  income: DeIncomeRow[];
  withholding: DeWithholdingRow[];
  foreign: DeForeignRow[];
}

export interface DeGainsLosses {
  gains: string;
  losses: string;
  net: string;
}

export interface DeDisposals {
  gross: DeGainsLosses;
  afterPartialExemption: DeGainsLosses;
}

export interface DeForeignTaxTotals {
  withheld: string;
  creditableBeforeCap: string;
  credited: string;
  notCreditable: string;
}

export interface DeTaxYearSummary {
  year: number;
  currency: string;
  /** Honest limits of every figure below (docs/tax.md "Year summary"). */
  basis: {
    /** "year": allowance, tax rate and church tax all come from the year's own settings or the
     *  statutory table. "current": at least one is the holder's setting today. */
    holderSettings: "current" | "year";
    /** Teilfreistellung rates are the instruments' metadata today, for every year. */
    partialExemptionRates: "current";
    /** Amounts in another currency are converted at today's rate, not the booking date's. */
    fxRate: "today";
  };
  disposals: { stock: DeDisposals; general: DeDisposals };
  partialExemption: {
    total: string;
    byInstrument: {
      instrumentId: string;
      rate: string;
      disposals: string;
      income: string;
      vorabpauschale: string;
      total: string;
    }[];
  };
  income: {
    dividends: string;
    distributions: string;
    interest: string;
    coupons: string;
    totalGross: string;
    totalAfterPartialExemption: string;
  };
  vorabpauschale: {
    booked: string;
    estimated: string;
    credited: string;
    net: string;
    netAfterPartialExemption: string;
  };
  pots: {
    stock: { net: string; carryForwardApplied: string; used: string };
    general: { net: string; carryForwardApplied: string; used: string };
  };
  withheld: {
    kapitalertragsteuer: string;
    solidaritaetszuschlag: string;
    kirchensteuer: string;
    quellensteuer: string;
    notItemised: string;
    total: string;
    transactions: { itemised: number; notItemised: number };
    /** The transactions behind each kind: every row with a non-zero amount of that kind (an
     *  itemised row appears under each of its kinds; a not-itemised row only there). */
    transactionIds: Record<WithheldKind, string[]>;
  };
  foreignTax: DeForeignTaxTotals & {
    byCountry: (DeForeignTaxTotals & { country: string | null; transactionIds: string[] })[];
    /**
     * Foreign tax the bank already credited during the year (bereits angerechnet). Not derived:
     * no source document's stored tax components carry it, for any broker, so it is stated as
     * unavailable. `creditableBeforeCap` is the "anrechenbare noch nicht angerechnete
     * ausländische Steuern" line only where the bank credited nothing during the year.
     */
    bankCredited: { status: "unavailable"; reason: "not_in_source_documents" };
  };
  estimatedTax: {
    total: string;
    abgeltungsteuer: string | null;
    solidaritaetszuschlag: string | null;
    kirchensteuer: string | null;
    split: "statutory" | "church_tax" | null;
    splitUnavailable: "custom_rate" | null;
  };
  withheldVsEstimated: {
    germanTaxWithheld: string;
    estimatedTax: string;
    difference: string;
    includesNotItemised: boolean;
  };
  filing: {
    capitalIncome: string;
    stockGains: string;
    lossesExcludingStocks: string;
    stockLosses: string;
    allowanceUsed: string;
    kapitalertragsteuer: string;
    solidaritaetszuschlag: string;
    kirchensteuer: string;
    foreignTaxCreditable: string;
  };
}

const KAPEST = D("0.25");
const cents = (d: Decimal): string => d.toFixed(2);
/**
 * Withheld minus credited, as the two are shown: the withheld amount rounded to the cent first
 * (the credit already is). A converted withholding of 1.4766 credited as 1.48 would otherwise
 * read "-0.00". A shortfall of one cent is rounding (a country's whole-cent share of the credit)
 * and reads 0.00; anything larger is a real over-credit and stays visible as a negative.
 */
const notCreditableOf = (withheld: Decimal, credited: Decimal): string => {
  const diff = D(cents(withheld)).minus(credited);
  return cents(diff.lt(ZERO) && diff.gte(D("-0.01")) ? ZERO : diff);
};
const sumOf = (xs: Iterable<Decimal>): Decimal => {
  let t = ZERO;
  for (const x of xs) t = t.plus(x);
  return t;
};

function gainsLosses(t: DisposalTotals): DeGainsLosses {
  return { gains: cents(t.gains), losses: cents(t.losses), net: cents(disposalsNet(t)) };
}

/**
 * Split `estimatedTax` into Abgeltungsteuer, Solidaritätszuschlag and Kirchensteuer with the
 * same rate the total was computed with. Each part is rounded to the cent and the
 * Solidaritätszuschlag takes the rounding residual, so the parts always sum to the total.
 *
 * - Statutory 26.375%: the foreign credit reduces the 25% KapESt and Soli is 5.5% of what
 *   remains — the total is `(25% × excess − credit) × 1.055`, exactly how
 *   {@link allowanceUsageYTD} computes it, so Soli (the residual) is 5.5% of the reduced KapESt.
 * - Church tax without an explicit rate: split like the statutory rate. Abgeltungsteuer is
 *   `e × excess − credit` (e = 25% / (1 + 25%·k)), Kirchensteuer is k of that rounded figure
 *   and Soli takes the residual; church tax is capped at what the total leaves, so Soli is never
 *   negative.
 * - An explicitly configured rate is one number the user entered; it is not split (null).
 */
function splitEstimatedTax(
  usage: AllowanceUsage,
  settings: DeTaxYearSummaryInput["rateSettings"],
): DeTaxYearSummary["estimatedTax"] {
  const total = D(usage.estimatedTax);
  const explicit =
    settings.capitalGainsTaxRate != null && settings.capitalGainsTaxRate.trim() !== "";
  /** `rate × excess − applied credit`, in cents and never more than the total. */
  const reducedKapest = (rate: Decimal): Decimal => {
    const kapest = Decimal.max(
      ZERO,
      D(usage.taxableExcess).times(rate).minus(D(usage.foreignTaxCredit)),
    );
    return D(cents(Decimal.min(kapest, total)));
  };
  if (D(usage.taxRate).eq(DEFAULT_CAPITAL_GAINS_TAX_RATE)) {
    const ab = reducedKapest(KAPEST);
    return {
      total: cents(total),
      abgeltungsteuer: cents(ab),
      solidaritaetszuschlag: cents(total.minus(ab)),
      kirchensteuer: "0.00",
      split: "statutory",
      splitUnavailable: null,
    };
  }
  if (!explicit && settings.churchTax) {
    const k = D(DEFAULT_CHURCH_TAX_RATE);
    const ab = reducedKapest(churchTaxKapestRate(k));
    // Abgeltungsteuer and church tax both round half-up, which can overshoot a total of a few
    // cents: cap church tax at what is left, so Soli never goes negative.
    const church = D(cents(Decimal.min(ab.times(k), total.minus(ab))));
    return {
      total: cents(total),
      abgeltungsteuer: cents(ab),
      solidaritaetszuschlag: cents(total.minus(ab).minus(church)),
      kirchensteuer: cents(church),
      split: "church_tax",
      splitUnavailable: null,
    };
  }
  return {
    total: cents(total),
    abgeltungsteuer: null,
    solidaritaetszuschlag: null,
    kirchensteuer: null,
    split: null,
    splitUnavailable: "custom_rate",
  };
}

/** The year cap is applied to the total credit; each country gets its share of what was
 *  credited in proportion to its creditable amount, in whole cents by largest remainder (so the
 *  shares sum to the credit exactly and none is negative). */
function foreignByCountry(
  rows: DeForeignRow[],
  credited: Decimal,
): DeTaxYearSummary["foreignTax"]["byCountry"] {
  const groups = new Map<
    string | null,
    { withheld: Decimal; creditable: Decimal; ids: Set<string> }
  >();
  for (const r of rows) {
    const g = groups.get(r.country) ?? { withheld: ZERO, creditable: ZERO, ids: new Set() };
    g.withheld = g.withheld.plus(D(r.withheld));
    g.creditable = g.creditable.plus(D(r.creditable));
    // Listed iff it adds to the bucket, as `withheld`'s lists are.
    if (r.transactionId && !D(r.withheld).isZero()) g.ids.add(r.transactionId);
    groups.set(r.country, g);
  }
  // Known countries alphabetically, the unknown bucket (null) last.
  const keys = [...groups.keys()].sort((a, b) =>
    a === null ? 1 : b === null ? -1 : a.localeCompare(b),
  );
  const totalCreditable = sumOf([...groups.values()].map((g) => g.creditable));
  const totalCents = D(cents(credited)).times(100);
  const shares = keys.map((country) => {
    const exact = totalCreditable.gt(ZERO)
      ? totalCents.times(groups.get(country)!.creditable).div(totalCreditable)
      : ZERO;
    const whole = exact.floor();
    return { country, whole, rest: exact.minus(whole) };
  });
  let left = totalCents.minus(sumOf(shares.map((x) => x.whole)));
  for (const x of [...shares].sort((a, b) => b.rest.comparedTo(a.rest))) {
    if (left.lte(ZERO)) break;
    x.whole = x.whole.plus(1);
    left = left.minus(1);
  }
  return shares.map(({ country, whole }) => {
    const g = groups.get(country)!;
    const share = whole.div(100);
    return {
      country,
      withheld: cents(g.withheld),
      creditableBeforeCap: cents(g.creditable),
      credited: cents(share),
      notCreditable: notCreditableOf(g.withheld, share),
      transactionIds: [...g.ids],
    };
  });
}

/**
 * The German figures for one holder's tax year (docs/tax.md "Year summary"): gains and losses
 * per pot before and after Teilfreistellung, the exempt amounts, income by kind, the
 * Vorabpauschale, the tax withheld, the foreign tax and the estimated tax split into its parts.
 * Built on the same walk as {@link allowanceUsageYTD}, which it also returns, so its pot nets and
 * its credited foreign tax are those of the allowance usage.
 */
export function deTaxYearSummary(input: DeTaxYearSummaryInput): {
  usage: AllowanceUsage;
  summary: DeTaxYearSummary;
} {
  const year = input.year ?? new Date().getUTCFullYear();
  const creditable = sumOf(input.foreign.map((r) => D(r.creditable)));
  // Rounded to the cent as `foreignTaxCreditForYear` rounds it for `/networth/tax`, so the two
  // routes compute the same estimated tax.
  const walk = walkDeYear(input, year);
  const usage = allowanceUsageYTD({ ...input, year, foreignTaxCredit: cents(creditable) }, walk);

  const kinds: Record<DeIncomeKind, Decimal> = {
    dividend: ZERO,
    distribution: ZERO,
    interest: ZERO,
    coupon: ZERO,
  };
  for (const r of input.income) kinds[r.kind] = kinds[r.kind].plus(D(r.gross));
  const incomeGross = sumOf(Object.values(kinds));
  const incomeExempt = sumOf([...walk.exemptions.values()].map((e) => e.income));
  const incomeAfter = incomeGross.minus(incomeExempt);

  const vorabNetGross = walk.vorabBookedGross
    .plus(walk.vorabEstimatedGross)
    .minus(walk.vorabCreditedGross);
  const vorabNet = walk.vorabAccrued.minus(walk.vorabCredited);

  const byInstrument = [...walk.exemptions.entries()]
    .filter(([, e]) => !e.disposals.isZero() || !e.income.isZero() || !e.vorabpauschale.isZero())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([instrumentId, e]) => ({
      instrumentId,
      rate: e.rate,
      disposals: cents(e.disposals),
      income: cents(e.income),
      vorabpauschale: cents(e.vorabpauschale),
      total: cents(e.disposals.plus(e.income).plus(e.vorabpauschale)),
    }));
  const exemptTotal = sumOf(
    [...walk.exemptions.values()].map((e) => e.disposals.plus(e.income).plus(e.vorabpauschale)),
  );

  const w = {
    kapitalertragsteuer: ZERO,
    solidaritaetszuschlag: ZERO,
    kirchensteuer: ZERO,
    quellensteuer: ZERO,
    notItemised: ZERO,
    notItemisedDomestic: ZERO,
  };
  let itemised = 0;
  let notItemised = 0;
  const ids = Object.fromEntries(WITHHELD_KINDS.map((k) => [k, new Set<string>()])) as Record<
    WithheldKind,
    Set<string>
  >;
  for (const r of input.withholding) {
    if (r.transactionId) {
      for (const k of WITHHELD_KINDS) {
        if (r[k] !== undefined && !D(r[k]!).isZero()) ids[k].add(r.transactionId);
      }
    }
    if (r.notItemised !== undefined) {
      notItemised++;
      w.notItemised = w.notItemised.plus(D(r.notItemised));
      if (!r.notItemisedForeign)
        w.notItemisedDomestic = w.notItemisedDomestic.plus(D(r.notItemised));
      continue;
    }
    itemised++;
    w.kapitalertragsteuer = w.kapitalertragsteuer.plus(D(r.kapitalertragsteuer ?? "0"));
    w.solidaritaetszuschlag = w.solidaritaetszuschlag.plus(D(r.solidaritaetszuschlag ?? "0"));
    w.kirchensteuer = w.kirchensteuer.plus(D(r.kirchensteuer ?? "0"));
    w.quellensteuer = w.quellensteuer.plus(D(r.quellensteuer ?? "0"));
  }
  const withheldTotal = w.kapitalertragsteuer
    .plus(w.solidaritaetszuschlag)
    .plus(w.kirchensteuer)
    .plus(w.quellensteuer)
    .plus(w.notItemised);
  const germanWithheld = w.kapitalertragsteuer
    .plus(w.solidaritaetszuschlag)
    .plus(w.kirchensteuer)
    .plus(w.notItemisedDomestic);

  const foreignWithheld = sumOf(input.foreign.map((r) => D(r.withheld)));
  const credited = D(usage.foreignTaxCredit);
  const estimated = splitEstimatedTax(usage, input.rateSettings);

  const stockNet = disposalsNet(walk.stock.adjusted);
  const generalNet = disposalsNet(walk.general.adjusted).plus(incomeAfter).plus(vorabNet);

  const summary: DeTaxYearSummary = {
    year,
    currency: input.tradeLog.displayCurrency,
    basis: {
      holderSettings: input.holderSettings ?? "current",
      partialExemptionRates: "current",
      fxRate: "today",
    },
    disposals: {
      stock: {
        gross: gainsLosses(walk.stock.gross),
        afterPartialExemption: gainsLosses(walk.stock.adjusted),
      },
      general: {
        gross: gainsLosses(walk.general.gross),
        afterPartialExemption: gainsLosses(walk.general.adjusted),
      },
    },
    partialExemption: { total: cents(exemptTotal), byInstrument },
    income: {
      dividends: cents(kinds.dividend),
      distributions: cents(kinds.distribution),
      interest: cents(kinds.interest),
      coupons: cents(kinds.coupon),
      totalGross: cents(incomeGross),
      totalAfterPartialExemption: cents(incomeAfter),
    },
    vorabpauschale: {
      booked: cents(walk.vorabBookedGross),
      estimated: cents(walk.vorabEstimatedGross),
      credited: cents(walk.vorabCreditedGross),
      net: cents(vorabNetGross),
      netAfterPartialExemption: cents(vorabNet),
    },
    pots: {
      stock: {
        net: cents(stockNet),
        carryForwardApplied: usage.stockPot.carryForwardApplied,
        used: usage.stockPot.used,
      },
      general: {
        net: cents(generalNet),
        carryForwardApplied: usage.generalPot.carryForwardApplied,
        used: usage.generalPot.used,
      },
    },
    withheld: {
      kapitalertragsteuer: cents(w.kapitalertragsteuer),
      solidaritaetszuschlag: cents(w.solidaritaetszuschlag),
      kirchensteuer: cents(w.kirchensteuer),
      quellensteuer: cents(w.quellensteuer),
      notItemised: cents(w.notItemised),
      total: cents(withheldTotal),
      transactions: { itemised, notItemised },
      transactionIds: Object.fromEntries(WITHHELD_KINDS.map((k) => [k, [...ids[k]]])) as Record<
        WithheldKind,
        string[]
      >,
    },
    foreignTax: {
      withheld: cents(foreignWithheld),
      creditableBeforeCap: cents(creditable),
      credited: cents(credited),
      notCreditable: notCreditableOf(foreignWithheld, credited),
      byCountry: foreignByCountry(input.foreign, credited),
      bankCredited: { status: "unavailable", reason: "not_in_source_documents" },
    },
    estimatedTax: estimated,
    withheldVsEstimated: {
      germanTaxWithheld: cents(germanWithheld),
      estimatedTax: estimated.total,
      difference: cents(D(estimated.total).minus(germanWithheld)),
      includesNotItemised: !w.notItemisedDomestic.isZero(),
    },
    filing: {
      capitalIncome: cents(
        walk.stock.adjusted.gains
          .plus(walk.general.adjusted.gains)
          .plus(incomeAfter)
          .plus(vorabNet),
      ),
      stockGains: cents(walk.stock.adjusted.gains),
      lossesExcludingStocks: cents(walk.general.adjusted.losses),
      stockLosses: cents(walk.stock.adjusted.losses),
      allowanceUsed: usage.usedYtd,
      kapitalertragsteuer: cents(w.kapitalertragsteuer),
      solidaritaetszuschlag: cents(w.solidaritaetszuschlag),
      kirchensteuer: cents(w.kirchensteuer),
      foreignTaxCreditable: cents(creditable),
    },
  };
  return { usage, summary };
}
