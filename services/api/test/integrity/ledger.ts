import { SignJWT, generateKeyPair } from "jose";
import { eq } from "drizzle-orm";
import { Decimal } from "decimal.js";
import { expect } from "vitest";
import {
  benchmarkPrices,
  corporateActions,
  fxRates,
  instruments,
  lastPrices,
  loans,
  portfolioSnapshots,
  prices,
  transactionSources,
  transactions,
  userBenchmarkSymbols,
  users,
} from "@portfolio/db";
import { buildApp, type BuildAppOptions } from "../../src/app.js";

// A declarative, fixed-date scenario. Every date is absolute and ids are symbolic, so the
// numbers a ledger produces can be derived by hand and stay valid forever. Expected values
// in a scenario are hand-derived (with the arithmetic in a comment) — never pasted from a
// run of the code under test, which would make the oracle a snapshot.

export type App = Awaited<ReturnType<typeof buildApp>>;

export interface LedgerInstrument {
  symbol: string;
  market: string;
  assetClass: (typeof instruments.$inferInsert)["assetClass"];
  currency: string;
  name: string;
  /**
   * Latest quote, stamped at the ledger's `asOf`: the price cache only trusts a `last_prices`
   * row younger than its TTL, otherwise it asks the (empty, under test) provider and the
   * holding falls back to cost.
   */
  price?: string;
  /** A bond's user-maintained manual price and when it was set (ISO timestamp). */
  manualPrice?: { price: string; at: string };
  /** Bond face value used for par valuation. */
  faceValue?: string;
  /** ISIN (global unique column: use a synthetic one no other ledger uses). */
  isin?: string;
}

/**
 * `price` is per unit for buy/sell and both transfer legs, but the LUMP SUM for an income row
 * (dividend/coupon/interest) with no `quantity` — per unit only when a quantity is given (see
 * `cashFlow` in `packages/core/src/cash.ts`). For deposit/withdrawal it is the amount.
 */
export interface LedgerTx {
  portfolio: string;
  type: (typeof transactions.$inferInsert)["type"];
  instrument?: string;
  quantity?: string;
  price?: string;
  fees?: string;
  tax?: string;
  /** Sub-type tag, e.g. "merger" on both legs of a fund merger pair. */
  kind?: string;
  /** The broker's Vorabpauschale base on a `tax` / `vorabpauschale` row. */
  vorabBase?: string;
  /** Key into `loans`: a leg of that financed purchase. */
  loan?: string;
  /** The installment a `loan_repayment` settles. */
  installmentN?: number;
  /** The savings plan an execution belongs to. */
  savingsPlanId?: string;
  /**
   * Source documents attached to the row (`transaction_sources`), each with the taxes it
   * itemises (`tax_components`). Two entries model one transaction enriched from two documents.
   */
  sources?: { type: "csv" | "pdf"; taxComponents: Record<string, string> }[];
  currency: string;
  /** Unset = the column default ("normal"). */
  status?: (typeof transactions.$inferInsert)["status"];
  at: string;
}

export interface Ledger {
  name: string;
  /** The frozen "now" for the whole scenario. */
  asOf: string;
  displayCurrency: string;
  /**
   * Account holders (the legal person with the Sparerpauschbetrag). `capitalGainsTaxRate` unset
   * means the default 26.375% (Abgeltungsteuer + Soli).
   */
  holders?: Record<
    string,
    { name: string; taxAllowanceAnnual?: string; capitalGainsTaxRate?: string; churchTax?: boolean }
  >;
  portfolios: Record<
    string,
    {
      name: string;
      baseCurrency: string;
      cashCounted: boolean;
      /** Key into `holders`. */
      holder?: string;
      /** This depot's Freistellungsauftrag allocation (EUR). */
      taxAllowanceAnnual?: string;
    }
  >;
  instruments: Record<string, LedgerInstrument>;
  /** `1 base = rate quote` on `date` (e.g. USD→EUR 0.9 means 1 USD = 0.9 EUR). */
  fx?: { base: string; quote: string; rate: string; date: string }[];
  /**
   * Corporate actions. A split's `ratio` "4" is 4:1 (quantity × 4). A merger is what
   * `POST /portfolios/:id/mergers` commits next to its paired legs: `ratio` is old shares per
   * new share, `ratioTo` its reciprocal, `taxableMarketValue` set only for a taxable merger.
   */
  corporateActions?: (
    | { instrument: string; type: "split"; ratio: string; exDate: string }
    | {
        instrument: string;
        type: "merger";
        portfolio: string;
        target: string;
        ratio: string;
        ratioTo: string;
        exDate: string;
        taxableMarketValue?: string;
      }
  )[];
  /**
   * Stored daily closes (the `prices` table: what the backfill and the nightly sweep write), in
   * the instrument's own currency. Distinct from the live quote (`LedgerInstrument.price`).
   */
  prices?: { instrument: string; date: string; close: string }[];
  /**
   * Stored daily snapshots (what the snapshot job writes), in the portfolio's base currency.
   * The history endpoints and `/insights` read them; they are not derived from `transactions`.
   */
  snapshots?: {
    portfolio: string;
    date: string;
    netWorth: string;
    marketValue: string;
    effectiveFlow?: string;
  }[];
  /**
   * The user's primary benchmark (display order 0) and its stored closes (`benchmark_prices`,
   * per user). Seed a close within the carry-forward window of every snapshot date, and an exact
   * one on the last day, or `/insights` tries to fetch the gap from a provider.
   */
  benchmark?: { symbol: string; currency: string; closes: { date: string; close: string }[] };
  /**
   * Financed purchases (`loans`, a gold cicilan): the contract only; its legs are transactions
   * with `loan` set (buy, drawdown, admin `fee`, repayments with the margin in `fees`).
   */
  loans?: Record<
    string,
    {
      portfolio: string;
      instrument: string;
      purchasePrice: string;
      principal: string;
      marginTotal: string;
      tenorMonths: number;
      startDate: string;
      currency: string;
    }
  >;
  transactions: LedgerTx[];
}

export interface LoadedLedger {
  headers: { authorization: string };
  portfolioIds: Record<string, string>;
  instrumentIds: Record<string, string>;
}

const ISSUER = "https://auth.test/application/o/portfolio/";
const AUDIENCE = "portfolio-tracker";

export async function buildIntegrityApp(opts: Pick<BuildAppOptions, "logStream"> = {}) {
  const kp = await generateKeyPair("ES256");
  process.env.AUTHENTIK_ISSUER = ISSUER;
  process.env.AUTHENTIK_AUDIENCE = AUDIENCE;
  process.env.RATE_LIMIT_MAX = "10000";
  const app = await buildApp({ ...opts, authKey: kp.publicKey });
  const sign = (sub: string) =>
    new SignJWT({ email: `${sub}@example.com` })
      .setProtectedHeader({ alg: "ES256" })
      .setSubject(sub)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(kp.privateKey);
  return { app, sign };
}

/**
 * Resolve a symbolic key. Several target columns are nullable, so a typo'd key would otherwise
 * insert NULL and the scenario would silently stop exercising what it was written for.
 */
function need(ids: Record<string, string>, key: string, what: string): string {
  const id = ids[key];
  if (!id) throw new Error(`ledger: unknown ${what} "${key}"`);
  return id;
}

/** Insert a ledger for a fresh user; the caller must have frozen the clock at `ledger.asOf`. */
export async function loadLedger(
  app: App,
  sign: (sub: string) => Promise<string>,
  ledger: Ledger,
  sub = `ledger-${ledger.name}`,
): Promise<LoadedLedger> {
  const headers = { authorization: `Bearer ${await sign(sub)}` };
  const me = await app.inject({ method: "GET", url: "/me", headers });
  expect(me.statusCode, "upsert user via /me").toBe(200);
  await app.db
    .update(users)
    .set({ displayCurrency: ledger.displayCurrency })
    .where(eq(users.authSub, sub));

  const holderIds: Record<string, string> = {};
  for (const [key, h] of Object.entries(ledger.holders ?? {})) {
    const res = await app.inject({
      method: "POST",
      url: "/account-holders",
      headers,
      payload: { type: "self", taxResidence: "DE", ...h },
    });
    expect(res.statusCode, `create holder ${key}`).toBe(201);
    holderIds[key] = res.json().id as string;
  }

  const portfolioIds: Record<string, string> = {};
  for (const [key, { holder, ...p }] of Object.entries(ledger.portfolios)) {
    if (holder && !holderIds[holder])
      throw new Error(`portfolio ${key}: unknown holder "${holder}"`);
    const payload = { ...p, ...(holder ? { accountHolderId: holderIds[holder]! } : {}) };
    const res = await app.inject({ method: "POST", url: "/portfolios", headers, payload });
    expect(res.statusCode, `create portfolio ${key}`).toBe(201);
    portfolioIds[key] = res.json().id as string;
  }

  const instrumentIds: Record<string, string> = {};
  for (const [key, i] of Object.entries(ledger.instruments)) {
    // Global rows: namespace the symbol per ledger so scenarios never collide.
    const [row] = await app.db
      .insert(instruments)
      .values({
        symbol: `${ledger.name}:${i.symbol}`.toUpperCase(),
        market: i.market,
        assetClass: i.assetClass,
        currency: i.currency,
        name: i.name,
        faceValue: i.faceValue,
        ...(i.isin ? { isin: i.isin } : {}),
        ...(i.manualPrice
          ? { manualPrice: i.manualPrice.price, manualPriceAt: new Date(i.manualPrice.at) }
          : {}),
      })
      .returning();
    instrumentIds[key] = row!.id;
    if (i.price) {
      await app.db.insert(lastPrices).values({
        instrumentId: row!.id,
        price: i.price,
        currency: i.currency,
        asOf: new Date(ledger.asOf),
      });
    }
  }

  // `fx_rates` rows are global (unlike instruments, not namespaced per ledger) and persist for
  // every later scenario in the file. A ledger that needs a pair to be absent or stale must use
  // a currency no earlier ledger quotes, or it becomes dependent on run order.
  for (const r of ledger.fx ?? []) {
    await app.db.insert(fxRates).values(r);
  }
  for (const c of ledger.corporateActions ?? []) {
    await app.db.insert(corporateActions).values({
      instrumentId: need(instrumentIds, c.instrument, "corporate action instrument"),
      type: c.type,
      ratio: c.ratio,
      exDate: c.exDate,
      ...(c.type === "merger"
        ? {
            portfolioId: need(portfolioIds, c.portfolio, "merger portfolio"),
            targetInstrumentId: need(instrumentIds, c.target, "merger target instrument"),
            ratioTo: c.ratioTo,
            taxableMarketValue: c.taxableMarketValue ?? null,
          }
        : {}),
    });
  }

  for (const p of ledger.prices ?? []) {
    const instrument = ledger.instruments[p.instrument];
    if (!instrument) throw new Error(`ledger: unknown price instrument "${p.instrument}"`);
    await app.db.insert(prices).values({
      instrumentId: need(instrumentIds, p.instrument, "price instrument"),
      date: p.date,
      close: p.close,
      currency: instrument.currency,
    });
  }

  for (const sn of ledger.snapshots ?? []) {
    await app.db.insert(portfolioSnapshots).values({
      portfolioId: need(portfolioIds, sn.portfolio, "snapshot portfolio"),
      date: sn.date,
      netWorth: sn.netWorth,
      marketValue: sn.marketValue,
      effectiveFlow: sn.effectiveFlow ?? "0",
      currency: ledger.portfolios[sn.portfolio]!.baseCurrency,
    });
  }

  if (ledger.benchmark) {
    const [u] = await app.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.authSub, sub))
      .limit(1);
    const { symbol, currency, closes } = ledger.benchmark;
    await app.db
      .insert(userBenchmarkSymbols)
      .values({ userId: u!.id, symbol, displayName: symbol, displayOrder: 0 });
    await app.db.insert(benchmarkPrices).values(
      closes.map((c) => ({
        userId: u!.id,
        symbol,
        date: c.date,
        close: c.close,
        currency,
        source: "ledger",
      })),
    );
  }

  const loanIds: Record<string, string> = {};
  for (const [key, l] of Object.entries(ledger.loans ?? {})) {
    const [row] = await app.db
      .insert(loans)
      .values({
        portfolioId: need(portfolioIds, l.portfolio, "loan portfolio"),
        instrumentId: need(instrumentIds, l.instrument, "loan instrument"),
        purchasePrice: l.purchasePrice,
        principal: l.principal,
        marginTotal: l.marginTotal,
        tenorMonths: l.tenorMonths,
        startDate: l.startDate,
        currency: l.currency,
      })
      .returning({ id: loans.id });
    loanIds[key] = row!.id;
  }

  // A snapshot-only scenario has no transactions; drizzle rejects an empty `values([])`.
  if (ledger.transactions.length > 0) {
    const inserted = await app.db
      .insert(transactions)
      .values(
        ledger.transactions.map((t) => ({
          portfolioId: need(portfolioIds, t.portfolio, "transaction portfolio"),
          instrumentId: t.instrument
            ? need(instrumentIds, t.instrument, "transaction instrument")
            : null,
          type: t.type,
          quantity: t.quantity ?? "0",
          price: t.price ?? "0",
          fees: t.fees ?? "0",
          tax: t.tax ?? null,
          kind: t.kind ?? null,
          vorabBase: t.vorabBase ?? null,
          loanId: t.loan ? need(loanIds, t.loan, "transaction loan") : null,
          installmentN: t.installmentN ?? null,
          savingsPlanId: t.savingsPlanId ?? null,
          ...(t.status ? { status: t.status } : {}),
          currency: t.currency,
          executedAt: new Date(t.at),
        })),
      )
      .returning({ id: transactions.id });
    // RETURNING yields the rows in VALUES order, so index i is ledger.transactions[i].
    const sources = ledger.transactions.flatMap((t, i) =>
      (t.sources ?? []).map((src) => ({
        transactionId: inserted[i]!.id,
        sourceType: src.type,
        taxComponents: src.taxComponents,
      })),
    );
    if (sources.length > 0) await app.db.insert(transactionSources).values(sources);
  }

  return { headers, portfolioIds, instrumentIds };
}

/** Exact decimal comparison (`tol` absolute); money is never compared as a float. */
export function expectDecimal(
  actual: unknown,
  expected: string,
  label: string,
  tol: string = "0",
): void {
  expect(actual, `${label}: missing`).not.toBeNull();
  expect(actual, `${label}: missing`).not.toBeUndefined();
  const diff = new Decimal(String(actual)).sub(expected).abs();
  expect(diff.lte(tol), `${label}: expected ${expected} (±${tol}), got ${String(actual)}`).toBe(
    true,
  );
}
