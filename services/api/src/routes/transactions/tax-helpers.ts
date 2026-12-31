import type { FastifyInstance } from "fastify";
import { Decimal } from "decimal.js";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  dividendEvents,
  instruments,
  lossCarryforward,
  portfolios,
  transactionSources,
} from "@portfolio/db";
import type {
  CoreTransaction,
  FxRateFn,
  PortfolioSummary,
  IncomeEntry,
  TradeLog,
  IndonesianFinalTax,
  IdCashIncomeSource,
  IdDisposalInput,
  IdDisposalLot,
  IdExpectedInput,
  IdExpectedPayment,
  IdIncomeInput,
  IdIncomeTaxBasis,
  IdCryptoDisposalInput,
  IdGoldDisposalInput,
  IdYearInput,
  DeForeignRow,
  DeIncomeKind,
  DeIncomeRow,
  DeWithholdingRow,
  CorporateAction,
} from "@portfolio/core";
import {
  cashFlow,
  computeHoldings,
  dividendRunRateSamples,
  projectCoupons,
  projectDividends,
  convert,
  toDateKey,
  tryConvert,
  indonesianFinalTax,
  classifyIdIncome,
  idExpectedPayments,
  incomeSourceCountry,
  isIndonesianInstrument,
  idCryptoVenue,
  excludeMissingFx,
  defaultPartialExemptionRate,
  idCashBalancesAtPayments,
  idDepositBalanceIdr,
  ID_SALES_TAX_RATE,
  blendAnnouncedDividends,
  dividendIntervalMonths,
} from "@portfolio/core";
import {
  getFxRates,
  getFxRatesForDates,
  makeFxRateFn,
  recordFxMissing,
  type FxProvider,
} from "../../services/fx.js";
import type { InstrumentMeta } from "../../services/valuation.js";
import { valuationNow } from "../../lib/valuation-now.js";
import { parseCouponRateSchedule } from "../../services/instruments.js";
import { buildIncomeStats } from "./income-helpers.js";

/** English label of income with no paying instrument, for the ID payload's `symbol`. Keyed by
 *  core's cash income types, so a type added there fails to compile until it has a label. */
const CASH_INCOME_LABEL: Record<IdCashIncomeSource["type"], string> = {
  dividend: "Cash dividend",
  coupon: "Cash coupon",
  interest: "Cash interest",
};

/**
 * German tax amounts the user enters — the Sparerpauschbetrag / Freistellungsauftrag
 * (`accountHolders.taxAllowanceAnnual`, `portfolios.taxAllowanceAnnual`) and the loss
 * carry-forward from the tax certificate — are euro figures by law. The DE trade log they are
 * netted against is in the display (or portfolio base) currency.
 */
export const DE_TAX_AMOUNT_CURRENCY = "EUR";

/** Converts a euro tax amount into the trade log's currency. */
export type EurTaxAmountFn = (eur: string) => string;

/**
 * A converter from {@link DE_TAX_AMOUNT_CURRENCY} into `currency` (the DE trade log's
 * currency), or `null` when EUR has no FX rate into it. Never 1:1 (audit B2): a missing rate
 * is recorded in the request's `fxMissingCurrencies` (via `makeFxRateFn`), and the caller
 * treats the euro amounts as unavailable — no allowance, no carry-forward — rather than
 * netting €1,000 as if it were 1,000 of another currency. Uses the request's FX provider, so
 * a read-scoped PAT stays on cached rates.
 */
export async function eurTaxAmountsIn(
  app: FastifyInstance,
  currency: string,
  now: Date = valuationNow(),
): Promise<EurTaxAmountFn | null> {
  if (currency === DE_TAX_AMOUNT_CURRENCY) return (eur) => eur;
  const rates = await getFxRates(app.db, [DE_TAX_AMOUNT_CURRENCY], currency, now);
  const fx = makeFxRateFn(rates, currency);
  if (fx(DE_TAX_AMOUNT_CURRENCY, currency) === null) return null;
  return (eur) => convert(eur, DE_TAX_AMOUNT_CURRENCY, currency, fx);
}

/**
 * {@link eurTaxAmountsIn} plus its inverse, for figures that go back to EUR (the per-depot FSA
 * usage, docs/tax.md): `toEur` divides by the very rate `toLog` multiplies by, so an amount
 * converted there and back is unchanged. `null` without a rate, like `toLog`.
 */
export function eurTaxRoundTrip(
  toLog: EurTaxAmountFn | null,
): { toLog: EurTaxAmountFn; toEur: (amount: string) => string } | null {
  if (!toLog) return null;
  const rate = new Decimal(toLog("1"));
  if (rate.lte(0)) return null;
  return { toLog, toEur: (amount) => new Decimal(amount).div(rate).toString() };
}

/** {@link lossCarryForwardFor}'s euro figures in the trade log's currency (none without a rate). */
export function convertLossCarryForward(
  cf: { stock?: string; general?: string } | undefined,
  toLog: EurTaxAmountFn | null,
): { stock?: string; general?: string } | undefined {
  if (!cf) return undefined;
  if (!toLog) return {};
  return {
    ...(cf.stock !== undefined ? { stock: toLog(cf.stock) } : {}),
    ...(cf.general !== undefined ? { general: toLog(cf.general) } : {}),
  };
}

/**
 * The holder's loss carry-forward applies to a single depot's tax view only when the holder has
 * exactly one depot: one certificate figure can't be applied to each of several depots
 * independently (see docs/tax.md). Shared by `/portfolios/:id/tax` and the Sparplan harvest cap
 * so the two can't drift apart.
 */
export function carryForwardAppliesToDepot(holderDepotCount: number): boolean {
  return holderDepotCount <= 1;
}

/**
 * {@link lossCarryForwardFor} for one depot of `holderId`, or `undefined` when it doesn't apply
 * ({@link carryForwardAppliesToDepot}) or nothing was recorded — the depot count is only queried
 * when there is a carry-forward to apply.
 */
export async function depotLossCarryForward(
  app: FastifyInstance,
  userId: string,
  holderId: string,
  taxYear: number,
): Promise<{ stock?: string; general?: string } | undefined> {
  const cf = await lossCarryForwardFor(app, holderId, taxYear);
  if (cf.stock === undefined && cf.general === undefined) return undefined;
  const depots = await app.db
    .select({ id: portfolios.id })
    .from(portfolios)
    .where(and(eq(portfolios.userId, userId), eq(portfolios.accountHolderId, holderId)));
  return carryForwardAppliesToDepot(depots.length) ? cf : undefined;
}

/** Loss carry-forward amounts from the tax certificate, in {@link DE_TAX_AMOUNT_CURRENCY}. */
export async function lossCarryForwardFor(
  app: FastifyInstance,
  holderId: string,
  taxYear: number,
): Promise<{ stock?: string; general?: string }> {
  const rows = await app.db
    .select({ pot: lossCarryforward.pot, amount: lossCarryforward.amount })
    .from(lossCarryforward)
    .where(and(eq(lossCarryforward.holderId, holderId), eq(lossCarryforward.taxYear, taxYear)));
  const result: { stock?: string; general?: string } = {};
  for (const r of rows) {
    if (r.pot === "stock") result.stock = r.amount;
    else if (r.pot === "general") result.general = r.amount;
  }
  return result;
}

/**
 * Compute the gross rest-of-year (today → Dec 31) dividend + coupon income forecast for
 * one portfolio, in `display` currency.  Used by the tax endpoints to feed
 * `forecastIncomeRestOfYear` into `allowanceUsageYTD`.
 *
 * - Projected-from-history dividends are grossed up via each instrument's trailing-12-month
 *   withholding ratio (gross = net + tax, default ratio 1.0 when no withholding recorded).
 * - Announced dividend_events amounts and projected bond coupons are already gross.
 * - Returns "0" when `year` is not the current UTC calendar year.
 */
export async function restOfYearForecastGross(
  app: FastifyInstance,
  coreTxns: CoreTransaction[],
  summary: PortfolioSummary,
  display: string,
  year: number,
  now: Date = valuationNow(),
  corporateActions: CorporateAction[] = [],
): Promise<string> {
  if (year !== now.getUTCFullYear()) return "0";

  const heldIds = summary.holdings.filter((h) => Number(h.quantity) > 0).map((h) => h.instrumentId);
  if (heldIds.length === 0) return "0";

  const heldQtyMap = new Map<string, string>(
    summary.holdings.filter((h) => Number(h.quantity) > 0).map((h) => [h.instrumentId, h.quantity]),
  );

  // Historical shared quantity at each date, split-adjusted like the income route's, so
  // per-share figures stay correct when the position changed by more than the band's ratio.
  const holdingsCache = new Map<number, Map<string, string>>();
  const qtyAt = (instrumentId: string, at: Date): string => {
    const key = at.getTime();
    let snapshot = holdingsCache.get(key);
    if (!snapshot) {
      snapshot = new Map(
        computeHoldings(coreTxns, corporateActions, at).map((h) => [h.instrumentId, h.quantity]),
      );
      holdingsCache.set(key, snapshot);
    }
    return snapshot.get(instrumentId) ?? "0";
  };

  const pastDivEvents: IncomeEntry[] = coreTxns
    .filter((t) => t.type === "dividend" && t.instrumentId)
    .map((t) => ({
      instrumentId: t.instrumentId,
      symbol: null,
      name: null,
      assetClass: null,
      type: t.type,
      // Net total cash of the payment (`cashFlow` equals `incomeFlow` for dividends, and
      // scales a per-unit row by its quantity), matching the income route's history so
      // projectDividends and dividendRunRateSamples both see the total rather than t.price.
      price: cashFlow(t).toString(),
      currency: t.currency,
      executedAt: t.executedAt,
    }));

  const yearAgo = new Date(now);
  yearAgo.setUTCFullYear(yearAgo.getUTCFullYear() - 1);
  // Trailing-12-month net/tax per instrument, as Decimal (audit B12) — they feed a
  // money total returned to the client, so no float sums anywhere in this function.
  const grossUpNet = new Map<string, Decimal>();
  const grossUpTax = new Map<string, Decimal>();
  for (const t of coreTxns) {
    if (t.type !== "dividend" || !t.instrumentId || t.executedAt < yearAgo) continue;
    const net = cashFlow(t);
    const tax = new Decimal(t.tax ?? "0");
    if (net.lte(0)) continue;
    grossUpNet.set(t.instrumentId, (grossUpNet.get(t.instrumentId) ?? new Decimal(0)).add(net));
    grossUpTax.set(t.instrumentId, (grossUpTax.get(t.instrumentId) ?? new Decimal(0)).add(tax));
  }

  const projectedDivs = projectDividends(pastDivEvents, heldQtyMap, qtyAt, now);

  const todayStr = toDateKey(now);
  const yearEndStr = toDateKey(new Date(Date.UTC(now.getUTCFullYear(), 11, 31)));

  const announcedRows =
    heldIds.length > 0
      ? await app.db
          .select()
          .from(dividendEvents)
          .where(inArray(dividendEvents.instrumentId, heldIds))
      : [];

  const futureByInstrument = new Map<
    string,
    { exDate: string; payDate: string; amount: string; currency: string; perShare: string }[]
  >();
  for (const row of announcedRows) {
    const qty = heldQtyMap.get(row.instrumentId);
    if (!qty) continue;
    const totalAmount = new Decimal(row.amountPerShare).mul(qty).toString();
    const list = futureByInstrument.get(row.instrumentId) ?? [];
    list.push({
      exDate: row.exDate,
      payDate: row.payDate ?? row.exDate,
      amount: totalAmount,
      currency: row.currency,
      perShare: row.amountPerShare,
    });
    futureByInstrument.set(row.instrumentId, list);
  }

  const blendedProjected = blendAnnouncedDividends(
    projectedDivs,
    [...futureByInstrument.entries()].flatMap(([instrumentId, rows]) =>
      rows
        .filter((r) => r.exDate > todayStr && r.exDate <= yearEndStr)
        .map((r) => ({
          instrumentId,
          date: r.payDate,
          perShare: r.perShare,
          currency: r.currency,
        })),
    ),
    dividendIntervalMonths(pastDivEvents, now),
    dividendRunRateSamples(pastDivEvents, qtyAt, now),
  );
  const announcedRestOfYear = [...futureByInstrument.values()]
    .flat()
    .filter((d) => d.exDate > todayStr && d.exDate <= yearEndStr);

  const bondRows =
    heldIds.length > 0
      ? await app.db
          .select()
          .from(instruments)
          .where(and(inArray(instruments.id, heldIds), eq(instruments.assetClass, "bond")))
      : [];
  const qtyById = new Map(summary.holdings.map((h) => [h.instrumentId, h.quantity]));
  // Same rule as the income forecast: a floating-rate bond (SBR/ST) may carry no flat
  // coupon rate — its schedule's floor rate is then the base rate.
  const bondPositions = bondRows
    .map((b) => ({ b, schedule: parseCouponRateSchedule(b.couponRateSchedule) }))
    .filter(({ b, schedule }) => b.faceValue && b.maturityDate && (b.couponRate || schedule))
    .map(({ b, schedule }) => ({
      instrumentId: b.id,
      symbol: b.symbol,
      name: b.name,
      quantity: qtyById.get(b.id) ?? "0",
      faceValue: b.faceValue as string,
      couponRate: (b.couponRate ?? schedule?.floorRate) as string,
      couponSchedule: b.couponSchedule,
      couponRateSchedule: schedule,
      maturityDate: b.maturityDate as string,
      currency: b.currency,
    }));
  const yearEnd = new Date(Date.UTC(now.getUTCFullYear(), 11, 31, 23, 59, 59, 999));
  const restOfYearCoupons = projectCoupons(bondPositions, yearEnd, now).filter(
    (c) => c.date > todayStr,
  );

  const allCcys = new Set<string>([
    ...blendedProjected.map((d) => d.currency),
    ...announcedRestOfYear.map((d) => d.currency),
    ...restOfYearCoupons.map((c) => c.currency),
  ]);
  if (allCcys.size === 0) return "0";

  const rates = await getFxRates(app.db, [...allCcys], display);
  // A projection is a pure sum: unconvertible amounts are excluded (audit B2) and
  // reported via the request's fxMissingCurrencies.
  const fx = excludeMissingFx(makeFxRateFn(rates, display));

  let totalGross = new Decimal(0);

  for (const d of blendedProjected) {
    const net = new Decimal(convert(d.amount, d.currency, display, fx));
    const instrumentId = d.instrumentId;
    const netSum = grossUpNet.get(instrumentId) ?? new Decimal(0);
    const taxSum = grossUpTax.get(instrumentId) ?? new Decimal(0);
    // gross = net × (net + tax) / net — multiply before dividing so a ratio like 1/3 isn't
    // rounded first. No withholding recorded → ratio 1.
    totalGross = totalGross.add(netSum.gt(0) ? net.mul(netSum.add(taxSum)).div(netSum) : net);
  }

  for (const d of announcedRestOfYear) {
    totalGross = totalGross.add(convert(d.amount, d.currency, display, fx));
  }

  for (const c of restOfYearCoupons) {
    totalGross = totalGross.add(convert(c.amount, c.currency, display, fx));
  }

  return totalGross.gt(0) ? totalGross.toFixed(2) : "0";
}

export function buildTfRates(
  trades: { instrumentId: string }[],
  metaById: Map<string, InstrumentMeta>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const t of trades) {
    const meta = metaById.get(t.instrumentId);
    if (!meta) continue;
    const rate = meta.partialExemptionRate ?? defaultPartialExemptionRate(meta.assetClass);
    if (rate !== null) result[t.instrumentId] = rate;
  }
  return result;
}

const FOREIGN_CREDIT_CATEGORIES = new Set([
  "domestic_dividend",
  "bond_interest",
  "deposit_interest",
]);

/** The four taxes a source document can itemise. `stueckzinsen` (accrued interest) is not a tax. */
const ITEMISED_TAX_KEYS = [
  "kapitalertragsteuer",
  "solidaritaetszuschlag",
  "kirchensteuer",
  "quellensteuer",
] as const;
type ItemisedTaxKey = (typeof ITEMISED_TAX_KEYS)[number];

/** The taxes a transaction's source document itemised, native currency. */
export type ItemisedTax = Partial<Record<ItemisedTaxKey, string>>;

const DECIMAL = /^-?\d+(\.\d+)?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function itemisedFrom(value: unknown): ItemisedTax | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: ItemisedTax = {};
  for (const key of ITEMISED_TAX_KEYS) {
    const v = (value as Record<string, unknown>)[key];
    if (typeof v !== "string" && typeof v !== "number") continue;
    const s = String(v).trim();
    if (!DECIMAL.test(s)) continue;
    out[key] = s;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * The itemised taxes of each transaction, from its source documents
 * (`transaction_sources.tax_components`). **One breakdown per transaction:** a transaction
 * enriched from two documents (a CSV and a PDF of the same dividend) carries the same taxes
 * twice, so summing its sources would count them twice. The source that itemises the most of
 * the four taxes wins; a tie goes to the earliest. A source that itemises none of them (only
 * `stueckzinsen`, or nothing) is no breakdown. Estimated rows (no database id) are skipped.
 */
export async function loadItemisedTaxes(
  app: FastifyInstance,
  transactionIds: string[],
): Promise<Map<string, ItemisedTax>> {
  const ids = [...new Set(transactionIds.filter((id) => UUID.test(id)))];
  const out = new Map<string, ItemisedTax>();
  if (ids.length === 0) return out;
  const rows = await app.db
    .select({
      transactionId: transactionSources.transactionId,
      taxComponents: transactionSources.taxComponents,
    })
    .from(transactionSources)
    .where(inArray(transactionSources.transactionId, ids))
    .orderBy(asc(transactionSources.createdAt), asc(transactionSources.id));
  for (const row of rows) {
    const parsed = itemisedFrom(row.taxComponents);
    if (!parsed) continue;
    const current = out.get(row.transactionId);
    if (!current || Object.keys(parsed).length > Object.keys(current).length) {
      out.set(row.transactionId, parsed);
    }
  }
  return out;
}

/** One depot's transactions and what the German year summary needs to read them. `coreTxns`
 *  must be the same convertible set the trade log was built from. */
export interface DeTaxBook {
  coreTxns: CoreTransaction[];
  portfolioCountry: string | null;
  metaById: Map<string, InstrumentMeta>;
  fxRates: Record<string, string>;
}

const isIncomeType = (type: string): type is "dividend" | "coupon" | "interest" =>
  type === "dividend" || type === "coupon" || type === "interest";

function incomeCategory(book: DeTaxBook, t: CoreTransaction) {
  const meta = t.instrumentId ? book.metaById.get(t.instrumentId) : undefined;
  const instrument = t.instrumentId ? (meta ?? { market: "", assetClass: "", isin: null }) : null;
  const input = {
    type: t.type as "dividend" | "coupon" | "interest",
    currency: t.currency,
    instrument,
    portfolioCountry: book.portfolioCountry,
  };
  return { category: classifyIdIncome(input), country: incomeSourceCountry(input) };
}

/**
 * Foreign withholding per income transaction of a German year (§32d Abs. 5 EStG): what was
 * withheld and what is creditable, capped at 25% of the row's taxable gross (after
 * Teilfreistellung), plus the source country (null = unknown). The year cap — no more than the
 * German tax on the taxable excess — is applied by `allowanceUsageYTD` on the total.
 *
 * An itemised breakdown credits only `quellensteuer`. Without one, `transactions.tax` is
 * credited only for Indonesian income (domestic dividend, bond interest, bank interest). A
 * German share's tax is not a credit, and nothing is imputed at 10% or 20%. Sales taxes (the
 * 0.1%, crypto, bond discount) are not income rows, so they are not here. Amounts use the same
 * valuation FX as the trade log. A missing rate drops the row.
 */
export function foreignWithholdingRows(
  books: DeTaxBook[],
  itemised: Map<string, ItemisedTax>,
  displayCurrency: string,
  year: number,
  tfRates: Record<string, string | number>,
): DeForeignRow[] {
  const out: DeForeignRow[] = [];
  for (const book of books) {
    const fx = makeFxRateFn(book.fxRates, displayCurrency);
    for (const t of book.coreTxns) {
      if (!isIncomeType(t.type) || t.executedAt.getUTCFullYear() !== year || !t.id) continue;
      const parts = itemised.get(t.id);
      const { category, country } = incomeCategory(book, t);
      let native = new Decimal(0);
      if (parts) {
        if (parts.quellensteuer && new Decimal(parts.quellensteuer).gt(0)) {
          native = new Decimal(parts.quellensteuer);
        }
      } else if (new Decimal(t.tax ?? "0").gt(0) && FOREIGN_CREDIT_CATEGORIES.has(category)) {
        native = new Decimal(t.tax!);
      }
      if (native.lte(0)) continue;

      const net = tryConvert(cashFlow(t).toString(), t.currency, displayCurrency, fx);
      const tax = tryConvert(t.tax ?? "0", t.currency, displayCurrency, fx);
      const withheld = tryConvert(native.toString(), t.currency, displayCurrency, fx);
      if (net === null || tax === null || withheld === null) continue;
      const gross = new Decimal(net).add(tax);
      const tf = new Decimal(t.instrumentId ? (tfRates[t.instrumentId] ?? "0") : "0");
      const taxable = gross.mul(Decimal.max(new Decimal(0), new Decimal(1).minus(tf)));
      const creditable = Decimal.min(
        new Decimal(withheld),
        Decimal.max(taxable.mul("0.25"), new Decimal(0)),
      );
      out.push({
        country,
        withheld,
        creditable: creditable.toString(),
        transactionId: t.id,
      });
    }
  }
  return out;
}

/**
 * Creditable foreign withholding for a German year (§32d Abs. 5 EStG), already capped at 25%
 * of each row's taxable gross: the sum of {@link foreignWithholdingRows}' `creditable`.
 */
export async function foreignTaxCreditForYear(
  app: FastifyInstance,
  books: DeTaxBook[],
  displayCurrency: string,
  year: number,
  tfRates: Record<string, string | number>,
): Promise<string> {
  const ids = books.flatMap((book) =>
    book.coreTxns
      .filter((t) => isIncomeType(t.type) && t.executedAt.getUTCFullYear() === year && t.id)
      .map((t) => t.id!),
  );
  if (ids.length === 0) return "0.00";
  const rows = foreignWithholdingRows(
    books,
    await loadItemisedTaxes(app, ids),
    displayCurrency,
    year,
    tfRates,
  );
  return rows.reduce((acc, r) => acc.add(r.creditable), new Decimal(0)).toFixed(2);
}

/** Every transaction id of `books` in `year` (what {@link loadItemisedTaxes} needs). */
export function yearTransactionIds(books: DeTaxBook[], year: number): string[] {
  return books.flatMap((b) =>
    b.coreTxns.filter((t) => t.executedAt.getUTCFullYear() === year && t.id).map((t) => t.id!),
  );
}

/**
 * Income of a German year by kind, gross (net received + withholding), converted exactly as the
 * trade log converts it (`cashFlow` + `tax`, valuation FX): its sum is the trade log's income for
 * the year. A dividend paid by a fund (`etf`, `mutual_fund`) is a distribution.
 */
export function deIncomeRows(
  books: DeTaxBook[],
  displayCurrency: string,
  year: number,
): DeIncomeRow[] {
  const out: DeIncomeRow[] = [];
  for (const book of books) {
    const fx = makeFxRateFn(book.fxRates, displayCurrency);
    for (const t of book.coreTxns) {
      if (!isIncomeType(t.type) || t.executedAt.getUTCFullYear() !== year) continue;
      const net = tryConvert(cashFlow(t).toString(), t.currency, displayCurrency, fx);
      const tax = tryConvert(t.tax ?? "0", t.currency, displayCurrency, fx);
      if (net === null || tax === null) continue;
      const assetClass = t.instrumentId ? book.metaById.get(t.instrumentId)?.assetClass : undefined;
      const kind: DeIncomeKind =
        t.type === "coupon"
          ? "coupon"
          : t.type === "interest"
            ? "interest"
            : assetClass === "etf" || assetClass === "mutual_fund"
              ? "distribution"
              : "dividend";
      out.push({ kind, gross: new Decimal(net).add(tax).toString() });
    }
  }
  return out;
}

/**
 * The tax every transaction of a German year withheld: its itemised taxes when a source
 * document has them, otherwise the one recorded amount (`transactions.tax`, or the amount of a
 * standalone `tax` debit) as "not itemised". Never both. An unsplit amount on income that
 * {@link foreignWithholdingRows} credits as foreign withholding is marked foreign. Estimated rows
 * withheld nothing. Valuation FX; a missing rate drops the row (and names the currency).
 */
export function deWithholdingRows(
  books: DeTaxBook[],
  itemised: Map<string, ItemisedTax>,
  displayCurrency: string,
  year: number,
): DeWithholdingRow[] {
  const out: DeWithholdingRow[] = [];
  for (const book of books) {
    const fx = makeFxRateFn(book.fxRates, displayCurrency);
    for (const t of book.coreTxns) {
      if (t.executedAt.getUTCFullYear() !== year || t.estimated) continue;
      const parts = t.id ? itemised.get(t.id) : undefined;
      if (parts) {
        const row: DeWithholdingRow = t.id ? { transactionId: t.id } : {};
        let ok = true;
        for (const key of ITEMISED_TAX_KEYS) {
          if (parts[key] === undefined) continue;
          const v = tryConvert(parts[key]!, t.currency, displayCurrency, fx);
          if (v === null) ok = false;
          else row[key] = v;
        }
        if (ok) out.push(row);
        continue;
      }
      const recorded = t.type === "tax" ? t.price : (t.tax ?? "0");
      if (new Decimal(recorded).isZero()) continue;
      const v = tryConvert(recorded, t.currency, displayCurrency, fx);
      if (v === null) continue;
      // Not German tax: Indonesian withholding on income (credited as foreign tax), and the
      // Indonesian sales taxes recorded on a sale of an Indonesian instrument (0.1% share levy,
      // crypto, bond discount), which are no credit at all.
      const meta = t.instrumentId ? book.metaById.get(t.instrumentId) : undefined;
      const foreign = isIncomeType(t.type)
        ? new Decimal(recorded).gt(0) &&
          FOREIGN_CREDIT_CATEGORIES.has(incomeCategory(book, t).category)
        : t.type === "sell" && meta !== undefined && isIndonesianInstrument(meta);
      out.push({
        notItemised: v,
        ...(foreign ? { notItemisedForeign: true } : {}),
        ...(t.id ? { transactionId: t.id } : {}),
      });
    }
  }
  return out;
}

/** One portfolio's income transactions and its country, the unit cash interest is judged by. */
export interface IdIncomeSource {
  /** The portfolio these transactions belong to: a cash income row carries it. */
  portfolioId: string;
  coreTxns: CoreTransaction[];
  /** The portfolio's country (ISO 3166-1 alpha-2); null when unset. */
  portfolioCountry: string | null;
}

/** Bank interest is cash interest (no paying instrument) that classifies as Indonesian. */
function isIdBankInterest(t: CoreTransaction, portfolioCountry: string | null): boolean {
  return (
    t.type === "interest" &&
    !t.instrumentId &&
    classifyIdIncome({ type: t.type, currency: t.currency, instrument: null, portfolioCountry }) ===
      "deposit_interest"
  );
}

/** FX into IDR as of a payment's date, for the Rp7.5M balance test. */
export type IdDepositFxAt = (at: Date) => FxRateFn;

/**
 * FX into IDR for every Indonesian bank-interest payment of `sources`, by payment date: what
 * the Rp7.5M exemption (PMK 212/2018 Art. 7(a)) converts the paying portfolio's cash with
 * (every currency of it, at the payment date's rate). ONE `getFxRatesForDates` load over the
 * union of currencies and payment dates of `sources`, whatever the number of portfolios —
 * per call, so `/networth/tax`, which calls it once per account holder, loads once per holder
 * (each holder's own sets; a later holder's overlap is served from the rates just cached).
 * {@link computeIndonesianFinalTaxFromTradeLog} then takes each payment's balance from its
 * own portfolio's transactions (`idCashBalancesAtPayments`) — one portfolio stands for one bank,
 * an approximation, since the rule is per bank and Pocket doesn't know which portfolios share
 * one. A currency with no IDR rate makes that balance unknown (taxed at 20%) and is reported
 * in the request's `fxMissingCurrencies`.
 *
 * `fxProvider` follows the history routes: `null` for a read-scoped PAT (cached rates only,
 * audit A7), `undefined` for the request default.
 */
export async function loadIdDepositFx(
  app: FastifyInstance,
  sources: IdIncomeSource[],
  fxProvider?: FxProvider | null,
): Promise<IdDepositFxAt> {
  const currencies = new Set<string>();
  const dates = new Set<string>();
  for (const { coreTxns, portfolioCountry } of sources) {
    const payments = coreTxns.filter((t) => isIdBankInterest(t, portfolioCountry));
    if (payments.length === 0) continue;
    // Only currencies a balance can hold: rows at or before the last payment.
    const last = payments.reduce((m, t) => Math.max(m, t.executedAt.getTime()), -Infinity);
    for (const t of coreTxns) if (t.executedAt.getTime() <= last) currencies.add(t.currency);
    for (const t of payments) dates.add(toDateKey(t.executedAt));
  }
  const ratesByDate =
    dates.size === 0
      ? new Map<string, Record<string, string>>()
      : await getFxRatesForDates(app.db, [...currencies], "IDR", [...dates], fxProvider);
  return (at) => makeFxRateFn(ratesByDate.get(toDateKey(at)) ?? {}, "IDR");
}

/** FX into the report currency as of a payment or sale date. */
export type IdTaxFxAt = (at: Date) => FxRateFn;

/**
 * FX for the Indonesian report's own amounts: each income row, sale, bond discount,
 * and crypto disposal converts at that row's date. The Rp7.5M test stays on
 * {@link loadIdDepositFx}. Performance and the German income pool are not touched.
 * A currency with no rate in the carry-forward window is omitted; {@link makeFxRateFn}
 * records it and the row is left out, never counted 1:1.
 */
export async function loadIdReportFx(
  app: FastifyInstance,
  sources: IdIncomeSource[],
  logs: TradeLog[],
  displayCurrency: string,
  fxProvider?: FxProvider | null,
): Promise<IdTaxFxAt> {
  const currencies = new Set<string>();
  const dates = new Set<string>();
  for (const { coreTxns } of sources) {
    for (const t of coreTxns) {
      if (
        t.type !== "dividend" &&
        t.type !== "coupon" &&
        t.type !== "interest" &&
        t.type !== "sell"
      ) {
        continue;
      }
      if (t.currency !== displayCurrency) currencies.add(t.currency);
      dates.add(toDateKey(t.executedAt));
    }
  }
  for (const log of logs) {
    for (const tr of log.trades) {
      if (tr.currency !== displayCurrency) currencies.add(tr.currency);
      for (const l of tr.legs) {
        if (l.nativeCurrency && l.nativeCurrency !== displayCurrency)
          currencies.add(l.nativeCurrency);
        dates.add(l.sellDate);
      }
    }
  }
  // Include today so a book that only has a current rate (the valuation cache, and the
  // tests that insert one row dated today) still converts earlier payments: getFxRatesForDates
  // carries the earliest known rate back, but only across dates it was asked for, and it
  // does not load a rate later than the latest of those dates.
  if (dates.size > 0) dates.add(toDateKey(valuationNow()));
  const ratesByDate =
    dates.size === 0 || currencies.size === 0
      ? new Map<string, Record<string, string>>()
      : await getFxRatesForDates(app.db, [...currencies], displayCurrency, [...dates], fxProvider);
  return (at) => makeFxRateFn(ratesByDate.get(toDateKey(at)) ?? {}, displayCurrency);
}

/**
 * FX into IDR for gold-bar sales that are not themselves in IDR, so the Rp10,000,000
 * test has a rupiah gross. No load when the report is already IDR, or every in-scope
 * sale is. A missing rate leaves that sale unestimated (a recorded withholding is
 * still shown) and names the currency.
 */
export async function loadIdGoldFx(
  app: FastifyInstance,
  sources: IdIncomeSource[],
  metaById: Map<string, { market: string; assetClass: string; isin?: string | null }>,
  displayCurrency: string,
  fxProvider?: FxProvider | null,
): Promise<IdTaxFxAt> {
  const currencies = new Set<string>();
  const dates = new Set<string>();
  if (displayCurrency.toUpperCase() !== "IDR") {
    for (const { coreTxns, portfolioCountry } of sources) {
      for (const t of coreTxns) {
        if (t.type !== "sell" || !t.instrumentId) continue;
        const meta = metaById.get(t.instrumentId);
        if (!meta || !goldSaleInScope(meta, t.currency, portfolioCountry)) continue;
        if (t.currency.toUpperCase() === "IDR") continue;
        currencies.add(t.currency.toUpperCase());
        dates.add(toDateKey(t.executedAt));
      }
    }
  }
  if (dates.size > 0) dates.add(toDateKey(valuationNow()));
  const ratesByDate =
    dates.size === 0 || currencies.size === 0
      ? new Map<string, Record<string, string>>()
      : await getFxRatesForDates(app.db, [...currencies], "IDR", [...dates], fxProvider);
  return (at) => makeFxRateFn(ratesByDate.get(toDateKey(at)) ?? {}, "IDR");
}

/** null means the amount cannot be expressed in the report currency. */
type DatedFx = (amount: Decimal, currency: string, at: Date) => Decimal | null;

function saleInstant(sellDate: string): Date {
  return new Date(`${sellDate}T00:00:00.000Z`);
}

/** Native sale figures at the sale date, or the trade log's display figures when
 *  no dated FX was loaded. null drops the leg (missing rate — already recorded). */
function legAtSale(
  leg: {
    sellDate: string;
    grossProceeds?: string;
    proceeds: string;
    cleanCost?: string;
    cost: string;
    recordedSalesTax?: string;
    nativeGrossProceeds?: string;
    nativeCleanCost?: string;
    nativeRecordedSalesTax?: string;
    nativeCurrency?: string;
  },
  convert: DatedFx | null,
): { gross: Decimal; cleanCost: Decimal; recorded: Decimal | null } | null {
  if (convert && leg.nativeGrossProceeds && leg.nativeCurrency) {
    const at = saleInstant(leg.sellDate);
    const gross = convert(new Decimal(leg.nativeGrossProceeds), leg.nativeCurrency, at);
    const clean = convert(new Decimal(leg.nativeCleanCost ?? "0"), leg.nativeCurrency, at);
    if (gross === null || clean === null) return null;
    // Zero or blank is not an exemption: the caller estimates 0.1% (or the discount rate).
    if (!leg.nativeRecordedSalesTax) return { gross, cleanCost: clean, recorded: null };
    const recorded = convert(new Decimal(leg.nativeRecordedSalesTax), leg.nativeCurrency, at);
    if (recorded === null) return null;
    if (!recorded.gt(0)) return { gross, cleanCost: clean, recorded: null };
    return { gross, cleanCost: clean, recorded };
  }
  const recordedRaw =
    leg.recordedSalesTax != null && leg.recordedSalesTax !== ""
      ? new Decimal(leg.recordedSalesTax)
      : null;
  return {
    gross: new Decimal(leg.grossProceeds ?? leg.proceeds),
    cleanCost: new Decimal(leg.cleanCost ?? leg.cost),
    recorded: recordedRaw != null && recordedRaw.gt(0) ? recordedRaw : null,
  };
}

/** A lot bought within a year of maturity is treated as a short-term paper (SPN and
 *  the like), which PP 91/2021 does not call an obligasi. No issue date is stored, so
 *  this uses the lot's own acquisition. Unknown maturity is not short. */
function idShortBond(acqDate: string, maturityDate: string | null | undefined): boolean {
  if (!maturityDate) return false;
  const acq = Date.parse(`${acqDate}T00:00:00Z`);
  const maturity = Date.parse(`${maturityDate}T00:00:00Z`);
  if (Number.isNaN(acq) || Number.isNaN(maturity)) return false;
  const days = (maturity - acq) / 86_400_000;
  return days >= 0 && days <= 366;
}

/** Bond and sukuk discount rows (PP 91/2021 Art. 2(3)). One per trade-log leg.
 *  Price is clean: sale value minus fee-excluded cost, both in the sale currency,
 *  then converted at the sale date when `convert` is set. A par redemption adds
 *  nothing. Not the 0.1% share tax. A leg that cannot be converted is omitted. */
function idBondDiscountRows(
  tradeLog: TradeLog,
  metaById: Map<string, InstrumentMeta>,
  displayCurrency: string,
  convert: DatedFx | null,
): IdIncomeInput[] {
  const rows: IdIncomeInput[] = [];
  for (const t of tradeLog.trades) {
    const meta = metaById.get(t.instrumentId);
    if (!meta || meta.assetClass !== "bond" || !isIndonesianInstrument(meta)) continue;
    for (const l of t.legs) {
      if (idShortBond(l.acqDate, meta.maturityDate)) continue;
      const figures = legAtSale(l, convert);
      if (!figures) continue;
      const discount = figures.gross.minus(figures.cleanCost);
      if (discount.isZero()) continue;
      const recorded = figures.recorded ?? new Decimal(0);
      rows.push({
        instrumentId: t.instrumentId,
        symbol: meta.symbol || t.instrumentId.slice(0, 8),
        currency: displayCurrency,
        category: "bond_discount",
        year: l.taxYear,
        on: l.sellDate,
        gross: discount.toFixed(2),
        recordedTax: recorded.toFixed(2),
      });
    }
  }
  return rows;
}

function goldSaleInScope(
  meta: { market: string; assetClass: string; isin?: string | null },
  currency: string,
  portfolioCountry: string | null,
): boolean {
  if (meta.assetClass !== "gold") return false;
  if (currency.toUpperCase() === "IDR") return true;
  if (isIndonesianInstrument(meta)) return true;
  return (portfolioCountry ?? "").trim().toUpperCase() === "ID";
}

/** Gold-bar sales (PMK 51/2025, PMK 52/2025). One row per sell transaction — the
 *  Rp10,000,000 test is the transaction, not a FIFO slice. Only an Indonesian sale:
 *  IDR, an instrument this report already treats as Indonesian, or a portfolio in ID.
 *  Gross is quantity × price. A non-IDR sale needs an IDR amount for the threshold. */
function idGoldDisposalInputs(
  sources: IdIncomeSource[],
  metaById: Map<string, InstrumentMeta>,
  displayCurrency: string,
  convert: DatedFx,
  toIdr: DatedFx,
): IdGoldDisposalInput[] {
  const rows: IdGoldDisposalInput[] = [];
  for (const { coreTxns, portfolioCountry } of sources) {
    for (const t of coreTxns) {
      if (t.type !== "sell" || !t.instrumentId) continue;
      const meta = metaById.get(t.instrumentId);
      if (!meta || !goldSaleInScope(meta, t.currency, portfolioCountry)) continue;
      const grossNative = new Decimal(t.quantity).mul(t.price);
      const at = t.executedAt;
      const gross = convert(grossNative, t.currency, at);
      const recordedConv = convert(new Decimal(t.tax ?? "0"), t.currency, at);
      if (gross === null || recordedConv === null) continue;
      const currency = t.currency.toUpperCase();
      let proceedsIdr: string | null;
      if (currency === "IDR") proceedsIdr = grossNative.toFixed(2);
      else if (displayCurrency.toUpperCase() === "IDR") proceedsIdr = gross.toFixed(2);
      else {
        const idr = toIdr(grossNative, t.currency, at);
        proceedsIdr = idr === null ? null : idr.toFixed(2);
      }
      const recorded = recordedConv.gt(0) ? recordedConv.toFixed(2) : undefined;
      if (!recorded && proceedsIdr === null) continue;
      rows.push({
        instrumentId: t.instrumentId,
        symbol: meta.symbol || t.instrumentId.slice(0, 8),
        when: toDateKey(at),
        proceeds: gross.toFixed(2),
        proceedsIdr: proceedsIdr ?? "0.00",
        ...(recorded ? { tax: recorded } : {}),
      });
    }
  }
  return rows;
}

/** Crypto sale rows (PMK 68/2022, PMK 50/2025). One per trade-log leg of a `crypto`
 *  instrument, and only when the portfolio resolves to a venue. Gross is quantity ×
 *  price. Not the 0.1% share tax. A date before 2022-05-01 with no recorded tax is
 *  left for the core to drop. */
function idCryptoDisposalInputs(
  books: { tradeLog: TradeLog; cryptoTaxVenue: string | null; portfolioCountry: string | null }[],
  metaById: Map<string, InstrumentMeta>,
  convert: DatedFx | null,
): IdCryptoDisposalInput[] {
  const rows: IdCryptoDisposalInput[] = [];
  for (const book of books) {
    const venue = idCryptoVenue(book.cryptoTaxVenue, book.portfolioCountry);
    if (!venue) continue;
    for (const t of book.tradeLog.trades) {
      const meta = metaById.get(t.instrumentId);
      if (meta?.assetClass !== "crypto") continue;
      for (const l of t.legs) {
        const figures = legAtSale(l, convert);
        if (!figures) continue;
        const recorded =
          figures.recorded != null && figures.recorded.gt(0) ? figures.recorded : null;
        rows.push({
          instrumentId: t.instrumentId,
          symbol: meta.symbol || t.instrumentId.slice(0, 8),
          when: l.sellDate,
          proceeds: figures.gross.toFixed(2),
          venue,
          ...(recorded ? { tax: recorded.toFixed(2) } : {}),
        });
      }
    }
  }
  return rows;
}

/**
 * Build the Indonesian final-tax payload from a (single) portfolio's trade log + raw core
 * transactions. Mirrors the web tier's per-holder assembly in `loadTaxYearDetail` so the
 * API and the (replaced) client side agree to the decimal — single source of truth.
 *
 * - Disposals for `year` are grouped by (instrumentId, sellDate) so each disposal row is
 *   one economic sale day. `proceeds` on the row is the gross sale value (quantity ×
 *   price) in the report currency at the sale date, not the fee-net trade-log proceeds
 *   and not that gross re-rated at today's valuation rate. Tax is the recorded
 *   withholding when the sell carries one, otherwise 0.1% of that gross.
 * - Every dividend/coupon/interest transaction becomes one income row with gross = net +
 *   recorded withholding (`cashFlow` computes net = qty × price − fees for income rows) and
 *   a category from `classifyIdIncome` (domestic dividend, bond interest, bank interest,
 *   reksa dana distribution, or foreign income) — each category has its own rate. Income
 *   without an instrument is classified by the country of the portfolio it was booked in,
 *   so the transactions come grouped per portfolio (`incomeSources`). Indonesian bank
 *   interest is exempt when its portfolio's balance before the payment was at most
 *   Rp7.5M (converted with `depositFxAt`, from {@link loadIdDepositFx}).
 * - A sale of an Indonesian bond or sukuk adds one `bond_discount` row per leg:
 *   clean sale value minus fee-excluded cost (PP 91/2021 Art. 2(3)). A par redemption
 *   adds nothing. This is not the 0.1% share tax.
 * - Crypto sales are a separate final tax (`cryptoBooks`): gross quantity × price, rate by
 *   the portfolio's venue and the sale date. They are not added to the 0.1% share total.
 * - A gold-bar sell that is Indonesian (IDR, an Indonesian instrument, or a portfolio in
 *   ID) can add a PPh 22 row. It is not final and not the 0.1%.
 * - `byYear` carries each year's gross sale value and the sales tax already decided per
 *   leg (recorded withholding, or 0.1% of that gross), plus that year's income.
 */
export function computeIndonesianFinalTaxFromTradeLog(input: {
  tradeLog: TradeLog;
  /** Each portfolio's transactions with that portfolio's country (null when unset). */
  incomeSources: IdIncomeSource[];
  /** {@link loadIdDepositFx} of the same sources: converts each bank-interest payment's
   *  portfolio balance to IDR for the Rp7.5M exemption. Without it every payment is taxed
   *  at the full 20%. */
  depositFxAt?: IdDepositFxAt;
  year: number;
  metaById: Map<string, InstrumentMeta>;
  /** User's display currency. Dividends are converted from their native currency to
   *  this before being summed — otherwise a EUR depot + IDR user would sum EUR figures
   *  and label them IDR (the response's `currency` field). */
  displayCurrency: string;
  /** Native-currency → displayCurrency conversion rates, keyed by the native currency.
   *  Used only when `fxAt` is omitted. */
  fxRates: Map<string, number>;
  /** Payment-date FX. When set, each income row and each sale converts at its own date
   *  from the leg's native amount, not from the trade log's already-converted proceeds. */
  fxAt?: IdTaxFxAt;
  /** One book per portfolio. Crypto tax is decided here, before trade logs are merged,
   *  because two portfolios can sell the same coin at different venues. */
  cryptoBooks?: {
    tradeLog: TradeLog;
    cryptoTaxVenue: string | null;
    portfolioCountry: string | null;
  }[];
  /** FX into IDR at a gold sale's date, for the Rp10,000,000 test when the sale
   *  itself is not in IDR. Unused when the sale currency or the report is IDR. */
  idrAt?: IdTaxFxAt;
}): IndonesianFinalTax {
  const { tradeLog, incomeSources, year, metaById, displayCurrency, fxRates, cryptoBooks } = input;
  const ZERO = "0";
  const salesRate = new Decimal(ID_SALES_TAX_RATE);

  // Native-currency → display-currency at a row's own date. A source currency with no
  // rate is excluded (the row is dropped) and reported via fxMissingCurrencies — never
  // counted 1:1. Without `fxAt`, the single valuation map is the rate for every date.
  const convertDated: DatedFx = (amount, fromCurrency, at) => {
    if (fromCurrency === displayCurrency) return amount;
    if (input.fxAt) {
      const out = tryConvert(amount.toString(), fromCurrency, displayCurrency, input.fxAt(at));
      return out === null ? null : new Decimal(out);
    }
    const rate = fxRates.get(fromCurrency);
    if (rate === undefined) {
      recordFxMissing([fromCurrency]);
      return null;
    }
    return amount.mul(rate);
  };
  const dated = input.fxAt ? convertDated : null;
  const toIdr: DatedFx = (amount, fromCurrency, at) => {
    if (fromCurrency.toUpperCase() === "IDR") return amount;
    if (!input.idrAt) {
      recordFxMissing([fromCurrency]);
      return null;
    }
    const out = tryConvert(amount.toString(), fromCurrency, "IDR", input.idrAt(at));
    return out === null ? null : new Decimal(out);
  };

  // The 0.1% final sales tax only covers disposals of IDX-listed shares; gold, crypto,
  // foreign-listed ETFs/stocks and bonds are out of scope (audit C4). Unknown instruments
  // (no metadata) are excluded rather than guessed.
  const salesTaxApplies = (instrumentId: string): boolean => {
    const meta = metaById.get(instrumentId);
    return meta?.market === "IDX" && meta.assetClass === "equity";
  };

  // Disposals for the selected year, grouped per (instrumentId, sellDate).
  type DisposalGroup = {
    instrumentId: string;
    symbol: string;
    when: string;
    proceeds: Decimal;
    salesTax: Decimal;
    bases: Set<"recorded" | "estimated">;
    quantity: Decimal;
    cost: Decimal;
    lots: IdDisposalLot[];
  };
  const disposalGroups = new Map<string, DisposalGroup>();
  for (const t of tradeLog.trades) {
    if (!salesTaxApplies(t.instrumentId)) continue;
    for (const l of t.legs) {
      if (l.taxYear !== year) continue;
      const figures = legAtSale(l, dated);
      if (!figures) continue;
      const decided = {
        gross: figures.gross,
        tax: figures.recorded ?? figures.gross.mul(salesRate),
        basis: (figures.recorded ? "recorded" : "estimated") as "recorded" | "estimated",
      };
      const key = `${t.instrumentId}:${l.sellDate}`;
      const qty = new Decimal(l.quantity);
      const cost = figures.cleanCost;
      const existing = disposalGroups.get(key);
      const symbol = metaById.get(t.instrumentId)?.symbol ?? t.instrumentId.slice(0, 8);
      // The FIFO leg itself, at the same statutory figures as the row (gross sale value and
      // fee-free cost, converted at the sale date), so the lots add up to the row.
      const lot: IdDisposalLot = {
        acqDate: l.acqDate,
        quantity: l.quantity,
        buyPrice: qty.gt(0) ? cost.div(qty).toFixed(2) : ZERO,
        sellPrice: qty.gt(0) ? figures.gross.div(qty).toFixed(2) : ZERO,
        proceeds: figures.gross.toFixed(2),
        gain: figures.gross.sub(cost).toFixed(2),
        holdingDays: l.holdingDays,
        longTerm: l.longTerm,
      };
      if (existing) {
        existing.lots.push(lot);
        existing.proceeds = existing.proceeds.add(decided.gross);
        existing.salesTax = existing.salesTax.add(decided.tax);
        existing.bases.add(decided.basis);
        existing.quantity = existing.quantity.add(qty);
        existing.cost = existing.cost.add(cost);
      } else {
        disposalGroups.set(key, {
          instrumentId: t.instrumentId,
          symbol,
          when: l.sellDate,
          proceeds: decided.gross,
          salesTax: decided.tax,
          bases: new Set([decided.basis]),
          quantity: qty,
          cost,
          lots: [lot],
        });
      }
    }
  }
  const disposals: IdDisposalInput[] = [...disposalGroups.values()].map((g) => {
    const taxBasis: IdIncomeTaxBasis =
      g.bases.size > 1 ? "mixed" : ([...g.bases][0] ?? "estimated");
    return {
      symbol: g.symbol,
      when: g.when,
      instrumentId: g.instrumentId,
      proceeds: g.proceeds.toFixed(2),
      tax: g.salesTax.toFixed(2),
      taxBasis,
      quantity: g.quantity.gt(0) ? g.quantity.toString() : ZERO,
      avgBuyPrice: g.quantity.gt(0) ? g.cost.div(g.quantity).toFixed(2) : ZERO,
      sellPrice: g.quantity.gt(0) ? g.proceeds.div(g.quantity).toFixed(2) : ZERO,
      lots: g.lots.sort((a, b) => a.acqDate.localeCompare(b.acqDate)),
    };
  });

  // Income (dividend / coupon / interest) of EVERY year, one row per transaction: the core
  // decides each row's rate from its category (and the recorded withholding), then groups the
  // selected year's rows for display and rolls all years up for `byYear`.
  const income: IdIncomeInput[] = [];
  for (const { portfolioId, coreTxns, portfolioCountry } of incomeSources) {
    // Each bank-interest payment's balance, from this portfolio's own ledger in one walk
    // (keyed by the rows iterated just below, so nothing can re-map them in between).
    const balancesAt = input.depositFxAt
      ? idCashBalancesAtPayments(
          coreTxns,
          coreTxns.filter((t) => isIdBankInterest(t, portfolioCountry)),
        )
      : null;
    for (const t of coreTxns) {
      if (t.type !== "dividend" && t.type !== "coupon" && t.type !== "interest") continue;
      const instrumentId = t.instrumentId ?? null;
      const meta = instrumentId ? metaById.get(instrumentId) : undefined;
      const category = classifyIdIncome({
        type: t.type,
        currency: t.currency,
        instrument: instrumentId
          ? // An instrument with no metadata row can't be shown to be Indonesian: foreign.
            (meta ?? { market: "", assetClass: "", isin: null })
          : null,
        portfolioCountry,
      });
      // cashFlow computes net = (qty>0 ? qty*price : price) − fees for income rows; gross is
      // net + the withholding recorded on the row. Both convert at the payment date.
      const net = convertDated(new Decimal(cashFlow(t).toString()), t.currency, t.executedAt);
      const recordedTax = convertDated(new Decimal(t.tax ?? "0"), t.currency, t.executedAt);
      if (net === null || recordedTax === null) continue;
      // Cash income (no instrument) carries its type, own currency and paying portfolio (the
      // id only); its `symbol` is a readable English label for API/MCP consumers (the web
      // localises from `cashSource`), never the bare type key ("interest") or a name.
      const cashSource = instrumentId
        ? null
        : { type: t.type, currency: t.currency.toUpperCase(), portfolioId };
      income.push({
        instrumentId,
        symbol: instrumentId
          ? (meta?.symbol ?? instrumentId.slice(0, 8))
          : `${CASH_INCOME_LABEL[t.type]} · ${t.currency.toUpperCase()}`,
        ...(cashSource ? { cashSource } : {}),
        currency: displayCurrency,
        category,
        year: t.executedAt.getUTCFullYear(),
        transactionId: t.id,
        paidOn: toDateKey(t.executedAt),
        gross: net.add(recordedTax).toFixed(2),
        recordedTax: recordedTax.toFixed(2),
        ...(t.idReinvested ? { reinvested: true } : {}),
        // Bank interest: its portfolio's whole cash balance in IDR when it was credited,
        // which decides the Rp7.5M exemption (one portfolio = one bank).
        ...(input.depositFxAt && balancesAt?.has(t)
          ? {
              depositBalanceIdr: idDepositBalanceIdr(
                balancesAt.get(t) ?? null,
                input.depositFxAt(t.executedAt),
              ),
            }
          : {}),
      });
    }
  }

  income.push(...idBondDiscountRows(tradeLog, metaById, displayCurrency, dated));

  // Per-year gross sale value and the tax already decided per leg (recorded withholding
  // or 0.1% of gross), in the report currency at each sale's own date.
  const salesByYear = new Map<number, { proceeds: Decimal; salesTax: Decimal }>();
  for (const t of tradeLog.trades) {
    if (!salesTaxApplies(t.instrumentId)) continue;
    for (const l of t.legs) {
      const figures = legAtSale(l, dated);
      if (!figures) continue;
      const tax = figures.recorded ?? figures.gross.mul(salesRate);
      const prev = salesByYear.get(l.taxYear) ?? {
        proceeds: new Decimal(0),
        salesTax: new Decimal(0),
      };
      prev.proceeds = prev.proceeds.add(figures.gross);
      prev.salesTax = prev.salesTax.add(tax);
      salesByYear.set(l.taxYear, prev);
    }
  }
  const allYears = new Set<number>([
    ...salesByYear.keys(),
    ...tradeLog.realizedByYear.map((r) => r.year),
  ]);
  const byYear: IdYearInput[] = [...allYears].map((y) => {
    const acc = salesByYear.get(y);
    return {
      year: y,
      proceeds: (acc?.proceeds ?? new Decimal(0)).toFixed(2),
      salesTax: (acc?.salesTax ?? new Decimal(0)).toFixed(2),
      realized: tradeLog.realizedByYear.find((r) => r.year === y)?.amount ?? "0",
    };
  });

  return indonesianFinalTax({
    year,
    disposals,
    income,
    byYear,
    cryptoDisposals: idCryptoDisposalInputs(cryptoBooks ?? [], metaById, dated),
    goldDisposals: idGoldDisposalInputs(
      incomeSources,
      metaById,
      displayCurrency,
      convertDated,
      toIdr,
    ),
  });
}

/**
 * The dividends and coupons still expected in `year` with their final tax, from the same
 * forecast the Income page's calendar draws (`buildIncomeStats().upcoming`). Only the current
 * year has a forecast. A row whose currency has no rate is dropped and reported through
 * `recordFxMissing`, never counted 1:1. `rates` are native → `display` rates.
 */
export async function idExpectedForSources(
  app: FastifyInstance,
  sources: {
    portfolioId: string;
    coreTxns: CoreTransaction[];
    summary: PortfolioSummary;
    portfolioCountry: string | null;
  }[],
  metaById: Map<string, InstrumentMeta>,
  display: string,
  rates: Map<string, number>,
  year: number,
  now: Date = valuationNow(),
): Promise<IdExpectedPayment[]> {
  if (year !== now.getUTCFullYear()) return [];
  const today = toDateKey(now);
  const yearEnd = `${year}-12-31`;
  const rows: IdExpectedInput[] = [];
  for (const src of sources) {
    const { upcoming } = await buildIncomeStats(
      app,
      src.coreTxns,
      src.summary,
      display,
      () => src.portfolioId,
    );
    for (const u of upcoming) {
      if (!u.instrumentId || u.date < today || u.date > yearEnd) continue;
      const meta = metaById.get(u.instrumentId);
      const rate = u.currency === display ? 1 : rates.get(u.currency);
      if (rate === undefined) {
        recordFxMissing([u.currency]);
        continue;
      }
      rows.push({
        instrumentId: u.instrumentId,
        symbol: u.symbol || (meta?.symbol ?? u.instrumentId.slice(0, 8)),
        kind: u.kind,
        date: u.date,
        currency: display,
        category: classifyIdIncome({
          type: u.kind,
          currency: u.currency,
          instrument: meta ?? { market: "", assetClass: "", isin: null },
          portfolioCountry: src.portfolioCountry,
        }),
        gross: new Decimal(u.amount).mul(rate).toFixed(2),
      });
    }
  }
  return idExpectedPayments(rows);
}
