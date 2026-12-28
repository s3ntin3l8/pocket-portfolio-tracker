import { mapPool } from "../../lib/promise-pool.js";
import { PORTFOLIO_VALUATION_CONCURRENCY } from "../../routes/transactions/shared/helpers.js";
import { allInDisplayCurrency } from "./rules.js";
import type {
  HistoryPoint,
  HoldingBody,
  InsightsBody,
  IntegrityBodies,
  NetWorthBody,
  NetWorthPortfolioBody,
  ParityBodies,
  TaxEntryBody,
  TaxSummaryEntryBody,
  TaxYearBodies,
  ValuationBody,
  YearsBody,
} from "./rules.js";

const REQUIRED_STRINGS = [
  "displayCurrency",
  "netWorth",
  "totalCost",
  "totalMarketValue",
  "totalUnrealizedPnL",
  "totalRealizedPnL",
  "totalIncome",
  "totalLiabilities",
] as const;

/**
 * Response validation is off in production for these routes, so a renamed or dropped field
 * would otherwise surface as a TypeError deep inside a rule. Fail here instead, naming the
 * endpoint and the field, and default the collections the rules iterate.
 */
function asValuation(body: unknown, what: string): ValuationBody {
  const b = body as Record<string, unknown> | null;
  for (const key of REQUIRED_STRINGS) {
    if (typeof b?.[key] !== "string") {
      throw new Error(`${what}: expected a string "${key}", got ${JSON.stringify(b?.[key])}`);
    }
  }
  // A dropped boolean must not read as `false`: `cashTracked` gates whether cash is counted, so
  // a missing field would silently turn "cash is tracked" into "it isn't" — a false pass.
  if (typeof b!.cashTracked !== "boolean") {
    throw new Error(
      `${what}: expected a boolean "cashTracked", got ${JSON.stringify(b!.cashTracked)}`,
    );
  }
  const gain = b!.gain as Record<string, unknown> | undefined;
  if (gain != null) {
    for (const key of [
      "value",
      "costOfOpen",
      "netContributed",
      "unrealized",
      "realized",
      "income",
    ]) {
      if (typeof gain[key] !== "string") {
        throw new Error(
          `${what}: expected a string "gain.${key}", got ${JSON.stringify(gain[key])}`,
        );
      }
    }
  }
  return {
    ...(b as unknown as ValuationBody),
    cashDisplay: (b!.cashDisplay as Record<string, string> | undefined) ?? {},
    holdings: (b!.holdings as ValuationBody["holdings"] | undefined) ?? [],
    fxMissingCurrencies: (b!.fxMissingCurrencies as string[] | undefined) ?? [],
  };
}

/**
 * `/networth`'s per-depot split. Required: a dropped `byPortfolio` would otherwise read as "no
 * depots" and BY_PORTFOLIO_SUMS would report a mismatch about the data rather than the contract.
 */
function asByPortfolio(body: unknown): NetWorthPortfolioBody[] {
  const list = (body as { byPortfolio?: unknown } | null)?.byPortfolio;
  if (!Array.isArray(list)) {
    throw new Error(`/networth: expected a "byPortfolio" array, got ${JSON.stringify(list)}`);
  }
  return list.map((d, i) => {
    const what = `/networth byPortfolio[${i}]`;
    const v = needStrings(d, ["portfolioId", "netWorth"], what);
    const holdings = (d as { holdings?: unknown }).holdings;
    if (!Array.isArray(holdings)) {
      throw new Error(`${what}: expected a "holdings" array, got ${JSON.stringify(holdings)}`);
    }
    return {
      portfolioId: v.portfolioId,
      netWorth: v.netWorth,
      holdings: holdings as HoldingBody[],
    };
  });
}

/**
 * Check that `body` carries a string for every key and return it typed by exactly those keys.
 * Building each parity object from this (instead of re-typing with a cast) ties the guard to
 * the interface: a field added to `ParityBodies` without a guard is a type error, not an
 * anonymous DecimalError at the first `new Decimal(...)`.
 */
function needStrings<K extends string>(
  body: unknown,
  keys: readonly K[],
  what: string,
): Record<K, string> {
  const b = body as Record<string, unknown> | null;
  for (const key of keys) {
    if (typeof b?.[key] !== "string") {
      throw new Error(`${what}: expected a string "${key}", got ${JSON.stringify(b?.[key])}`);
    }
  }
  return b as Record<K, string>;
}

/**
 * A history series: an array of points that each carry a date and the two values. No rule reads
 * `marketValue` today (the aggregate's `marketValue` carries a gap leg forward by design, see
 * `checkHistorySumsPortfolios`); it is required on purpose, as an endpoint-contract check, so a
 * renamed or dropped field fails by name instead of a rule silently comparing nothing later.
 */
function asHistory(body: unknown, what: string): HistoryPoint[] {
  if (!Array.isArray(body)) {
    throw new Error(`${what}: expected an array, got ${JSON.stringify(body)}`);
  }
  return body.map((pt, i) => {
    const v = needStrings(pt, ["date", "netWorth", "marketValue"], `${what}[${i}]`);
    // Optional and strictly boolean: the route only ever emits `true` or omits it, so anything
    // else is off-contract rather than malformed and is read as "not carried" (the other fields
    // are required and named by `needStrings`).
    const carried = (pt as { netWorthCarried?: unknown }).netWorthCarried === true;
    return {
      date: v.date,
      netWorth: v.netWorth,
      marketValue: v.marketValue,
      ...(carried ? { netWorthCarried: true } : {}),
    };
  });
}

/**
 * The `/insights` fields the display-series rules read. The figures they check are required; the
 * series themselves are optional (an older API has none), so a rule abstains instead of failing.
 */
function asInsights(body: unknown): InsightsBody {
  const b = body as {
    drawdown?: unknown;
    streaks?: Record<string, unknown>;
    benchmark?: unknown;
  } | null;
  needStrings(b?.drawdown, ["maxDrawdownPct", "currentDrawdownPct"], "/insights drawdown");
  for (const key of ["positiveMonths", "negativeMonths", "totalMonths"]) {
    if (typeof b?.streaks?.[key] !== "number") {
      throw new Error(
        `/insights: expected a number "streaks.${key}", got ${JSON.stringify(b?.streaks?.[key])}`,
      );
    }
  }
  if (b!.benchmark !== null) needStrings(b!.benchmark, ["activeReturn"], "/insights benchmark");
  return b as unknown as InsightsBody;
}

/** An array response whose entries each carry a `holder.id` (the tax routes). */
function asHolderEntries(body: unknown, what: string): { holder: { id: string } }[] {
  if (!Array.isArray(body)) {
    throw new Error(`${what}: expected an array, got ${JSON.stringify(body)}`);
  }
  for (const [i, e] of body.entries()) {
    needStrings((e as { holder?: unknown } | null)?.holder, ["id"], `${what}[${i}].holder`);
  }
  return body as { holder: { id: string } }[];
}

/**
 * `/networth/tax` and `/networth/tax/summary` for the current and the previous tax year (UTC
 * year of `asOf`): a past year is the one a return is filed for. Only the aggregate routes:
 * `/portfolios/:id/tax` answers 422 for a depot without an FSA allocation.
 */
async function collectTax(
  get: (url: string) => Promise<unknown>,
  asOf: string,
): Promise<TaxYearBodies[]> {
  const current = Number(asOf.slice(0, 4));
  const out: TaxYearBodies[] = [];
  for (const year of [current, current - 1]) {
    const tax = asHolderEntries(await get(`/networth/tax?year=${year}`), "/networth/tax");
    const summary = asHolderEntries(
      await get(`/networth/tax/summary?year=${year}`),
      "/networth/tax/summary",
    );
    out.push({
      year,
      tax: tax as TaxEntryBody[],
      summary: summary as TaxSummaryEntryBody[],
    });
  }
  return out;
}

/** `/networth/years` or `/portfolios/:id/years`: the fields the year rules read, named on drift. */
function asYears(body: unknown, url: string): YearsBody {
  const b = body as { years?: unknown } | null;
  const { currency } = needStrings(b, ["currency"], url);
  if (!Array.isArray(b?.years)) {
    throw new Error(`${url}: expected a "years" array, got ${JSON.stringify(b?.years)}`);
  }
  for (const [i, r] of (b.years as unknown[]).entries()) {
    const what = `${url} years[${i}]`;
    needStrings(r, ["netContributed"], what);
    needStrings((r as { income?: unknown }).income, ["net"], `${what}.income`);
    const { ytd, income } = r as { ytd?: unknown; income: { expectedRestOfYear?: unknown } };
    if (typeof ytd !== "boolean") throw new Error(`${what}: expected a boolean "ytd"`);
    // A string on the ytd row, null off it: a dropped field must not read as "none".
    if (income.expectedRestOfYear !== null && typeof income.expectedRestOfYear !== "string") {
      throw new Error(`${what}.income: expected a string or null "expectedRestOfYear"`);
    }
    needStrings((r as { fees?: unknown }).fees, ["total"], `${what}.fees`);
    // A string or null: a dropped field must not read as "unmeasured".
    const { gain } = r as { gain?: unknown };
    if (gain !== null && typeof gain !== "string") {
      throw new Error(`${what}: expected a string or null "gain"`);
    }
    if (typeof (r as { year?: unknown }).year !== "number") {
      throw new Error(`${what}: expected a number "year"`);
    }
  }
  const { fxMissingCurrencies } = b as { fxMissingCurrencies?: unknown };
  if (!Array.isArray(fxMissingCurrencies)) {
    throw new Error(`${url}: expected a "fxMissingCurrencies" array`);
  }
  return {
    currency,
    years: b.years as YearsBody["years"],
    fxMissingCurrencies: fxMissingCurrencies as string[],
  };
}

/** The parity endpoints for one scope: `base` is `/networth` or `/portfolios/:id`. */
async function collectParity(
  get: (url: string) => Promise<unknown>,
  base: string,
): Promise<ParityBodies> {
  const contributionsBody = await get(`${base}/contributions`);
  const tradesBody = await get(`${base}/trades`);
  const anomaliesBody = (await get(`${base}/anomalies`)) as { anomalies?: unknown };
  if (!Array.isArray(anomaliesBody?.anomalies)) {
    throw new Error(
      `${base}/anomalies: expected an "anomalies" array, got ${JSON.stringify(anomaliesBody)}`,
    );
  }
  const contributions = needStrings(
    contributionsBody,
    ["displayCurrency", "netContributed"],
    `${base}/contributions`,
  );
  const trades = needStrings(tradesBody, ["displayCurrency", "totalRealized"], `${base}/trades`);
  const income = needStrings(
    await get(`${base}/income`),
    ["displayCurrency", "lifetimeTotal", "forecastRestOfYear"],
    `${base}/income`,
  );
  const feesBody = (await get(`${base}/fees`)) as { total?: unknown; traded?: unknown } | null;
  const fees = {
    currency: needStrings(feesBody, ["currency"], `${base}/fees`).currency,
    total: needStrings(feesBody?.total, ["order", "savingsPlan", "total"], `${base}/fees total`),
    traded: needStrings(feesBody?.traded, ["buys", "sells"], `${base}/fees traded`),
  };
  const list = (await get(`${base}/transactions?page=1&pageSize=1`)) as {
    summary?: unknown;
  } | null;
  // An account with no portfolios answers the list without a summary: nothing to compare.
  const txSummary =
    list?.summary === undefined
      ? undefined
      : needStrings(
          list.summary,
          ["totalInvested", "totalProceeds"],
          `${base}/transactions summary`,
        );
  return {
    contributions,
    trades,
    income,
    anomalies: anomaliesBody as ParityBodies["anomalies"],
    fees,
    txSummary,
  };
}

/**
 * Fetch the response bodies the rules read. `get` returns the parsed JSON of a GET and throws
 * on a non-200, so a failing endpoint is a loud failure, not an empty (vacuously passing) rule.
 * Tests pass an `app.inject` wrapper; the real-data report passes an in-process inject with the
 * caller's own auth — the same rule code runs against the same serialized responses.
 *
 * Cost: per portfolio this is the summary plus the contributions, trades and anomalies
 * endpoints and its year ledger (plus its history series when every portfolio is in the display
 * currency), and the aggregate adds the same three plus `/networth/history` and `/insights`, all drawn from the caller's own
 * rate-limit bucket and valuation work (`/portfolios/:id/contributions` has no derivation
 * cache). On a big account a 429/502 from here is this fan-out, not a data problem.
 */
export async function collectBodies(
  get: (url: string) => Promise<unknown>,
): Promise<IntegrityBodies> {
  const portfolioList = await get("/portfolios");
  if (!Array.isArray(portfolioList)) {
    throw new Error(`/portfolios: expected an array, got ${JSON.stringify(portfolioList)}`);
  }
  // Sequential on purpose: /networth runs its own PORTFOLIO_VALUATION_CONCURRENCY-wide pool, so
  // overlapping it with the summaries below would double the peak against the shared DB pool.
  const networthRaw = await get("/networth");
  const networth: NetWorthBody = {
    ...(asValuation(networthRaw, "/networth") as NetWorthBody),
    byPortfolio: asByPortfolio(networthRaw),
  };
  // Bounded like the API's own per-portfolio fan-out: every sub-request spends the caller's
  // rate-limit budget, so an unbounded burst on a big account would 429 itself.
  const networthParity = await collectParity(get, "/networth");
  const portfolios = await mapPool(
    portfolioList as { id: string; cashCounted?: boolean }[],
    PORTFOLIO_VALUATION_CONCURRENCY,
    async (p) => ({
      id: p.id,
      cashCounted: p.cashCounted,
      summary: asValuation(await get(`/portfolios/${p.id}/summary`), "summary"),
      parity: await collectParity(get, `/portfolios/${p.id}`),
      years: asYears(await get(`/portfolios/${p.id}/years`), `/portfolios/${p.id}/years`),
    }),
  );

  // Today's rate (UTC day of the networth response) for every portfolio currency that differs
  // from the display currency — the same cache the valuation reads.
  const to = networth.displayCurrency;
  if (typeof networth.asOf !== "string") {
    throw new Error(`/networth: expected a string "asOf", got ${JSON.stringify(networth.asOf)}`);
  }
  const date = networth.asOf.slice(0, 10);
  const fxToDisplay: Record<string, string | null> = {};
  for (const from of new Set(portfolios.map((p) => p.summary.displayCurrency))) {
    if (from === to) continue;
    const r = (await get(`/fx-rate?from=${from}&to=${to}&date=${date}`)) as { rate: string | null };
    fxToDisplay[from] = r.rate;
  }

  const networthHistory = asHistory(await get("/networth/history?range=all"), "/networth/history");
  // Summing the per-portfolio series is only exact when no currency conversion is involved.
  const histories = allInDisplayCurrency(to, portfolios)
    ? await mapPool(portfolios, PORTFOLIO_VALUATION_CONCURRENCY, async (p) =>
        asHistory(
          await get(`/portfolios/${p.id}/history?range=all`),
          `/portfolios/${p.id}/history`,
        ),
      )
    : null;
  // The aggregate only: every per-portfolio /insights would re-chain that portfolio's index.
  const insights = asInsights(await get("/insights?range=all"));
  const tax = await collectTax(get, networth.asOf);
  const years = asYears(await get("/networth/years"), "/networth/years");
  return {
    networth,
    insights,
    tax,
    years,
    networthParity,
    networthHistory,
    portfolios: portfolios.map((p, i) => ({ ...p, history: histories ? histories[i]! : null })),
    fxToDisplay,
  };
}
