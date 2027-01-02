import {
  ApiError,
  apiErrorCode,
  MAX_PROPOSED_TRANSACTIONS,
  proposeTransactionsBodySchema,
} from "@portfolio/api-client";
import type {
  ApiClient,
  HoldingValuation,
  NetWorth,
  PortfolioSummary,
} from "@portfolio/api-client";
import { z } from "zod";
import { downsample } from "./compact.js";
import { stripSensitive } from "./redact.js";
import { regimeCaveat, TAX_CONCEPT_TEXT, TAX_CONCEPTS } from "./tax-concepts.js";
import type { AiTool } from "./types.js";

const costBasis = z.enum(["purchase_price", "total_paid"]).optional();
const range = z.enum(["1d", "7d", "1m", "3m", "6m", "ytd", "1y", "5y", "all"]).default("1y");
// Ids go into URL paths and query strings; a GUID check keeps `/`, `?` and `..` out of them.
const id = () => z.guid();
const portfolioId = id().describe("Portfolio id from list_portfolios");
const optionalPortfolioId = portfolioId
  .optional()
  .describe("Portfolio id from list_portfolios; omit for all portfolios combined");
const holderId = id()
  .optional()
  .describe("Account holder id; omit for everyone. Ignored when portfolioId is given.");

/** Chart-API range tokens the instrument history endpoint accepts. */
const INSTRUMENT_RANGES = [
  "1d",
  "5d",
  "1mo",
  "3mo",
  "6mo",
  "1y",
  "2y",
  "5y",
  "10y",
  "ytd",
  "max",
] as const;
/** Closed/open trades returned to the model in one call (the rest are counted). */
const MAX_TRADES = 50;
/** Ledger warnings returned in one call. */
const MAX_ANOMALIES = 50;
/** Recent imports returned in one call. */
const MAX_IMPORTS = 20;

/** Findings returned to the model in one call. */
const MAX_INTEGRITY_FINDINGS = 20;

function countBy<T>(items: T[], key: (t: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of items) out[key(it)] = (out[key(it)] ?? 0) + 1;
  return out;
}

/**
 * Up to `limit` findings, taken round-robin across rules. Findings arrive grouped by rule, so a
 * flat slice could be filled by the first rules on an account with many portfolios and the
 * model would never see that a later rule broke too.
 */
function pickFindings<T extends { rule: string }>(findings: T[], limit: number): T[] {
  const byRule = new Map<string, T[]>();
  for (const f of findings) byRule.set(f.rule, [...(byRule.get(f.rule) ?? []), f]);
  const queues = [...byRule.values()];
  const out: T[] = [];
  for (let i = 0; out.length < limit && queues.some((q) => i < q.length); i++) {
    for (const q of queues) if (i < q.length && out.length < limit) out.push(q[i]!);
  }
  return out;
}

function groupAbstentions(items: { rule: string; scope: string; reason: string }[]) {
  const groups = new Map<string, { rule: string; reason: string; scopeCount: number }>();
  for (const a of items) {
    const k = `${a.rule}|${a.reason}`;
    const g = groups.get(k) ?? { rule: a.rule, reason: a.reason, scopeCount: 0 };
    g.scopeCount++;
    groups.set(k, g);
  }
  return [...groups.values()];
}

const BASIS_NOTE =
  "Name the basis of any gain you quote (vs cost of holdings / vs net contributed) and disclose " +
  "valuedAtCost holdings, partly at-cost rows (valuedAtCostPartial), mixed-cost-currency rows (costCurrencyMixed: " +
  "no native avgCost/costBasis, use the display figures) and fxMissingCurrencies exclusions.";

/** Run `fn` over `items` with at most `limit` in flight; results keep input order. */
async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) {
  const out: R[] = new Array(items.length);
  // Shared cursor: safe without a lock, as `next++` and the bounds check run synchronously
  // between awaits (JS is single-threaded), so no two workers can claim the same index.
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Per-holding fields a model needs; drops lots/sparkline and nested metadata noise. */
function compactHolding(h: HoldingValuation) {
  return {
    instrumentId: h.instrumentId,
    symbol: h.instrument?.symbol ?? null,
    name: h.instrument?.displayName ?? h.instrument?.name ?? null,
    assetClass: h.instrument?.assetClass ?? null,
    quantity: h.quantity,
    // Null when open depots carry different cost currencies: the native sum is meaningless.
    avgCost: h.costCurrencyMixed ? null : h.avgCost,
    costBasis: h.costCurrencyMixed ? null : h.costBasis,
    costCurrency: h.costCurrency,
    price: h.price,
    currency: h.currency,
    marketValueDisplay: h.marketValueDisplay,
    costBasisDisplay: h.costBasisDisplay,
    unrealizedPnLDisplay: h.unrealizedPnLDisplay,
    dayChangePct: h.dayChangePct,
    ytdChangePct: h.ytdChangePct,
    valuedAtCost: h.valuedAtCost ?? false,
    valuedAtCostPartial: h.valuedAtCostPartial ?? false,
    costCurrencyMixed: h.costCurrencyMixed ?? false,
    fxMissing: h.fxMissing ?? false,
  };
}

/** Headline of a summary/net-worth response: totals + gain + allocation, no holdings array. */
function compactHeadline(s: PortfolioSummary | NetWorth) {
  return {
    displayCurrency: s.displayCurrency,
    netWorth: s.netWorth,
    totalCost: s.totalCost,
    totalMarketValue: s.totalMarketValue,
    totalUnrealizedPnL: s.totalUnrealizedPnL,
    totalRealizedPnL: s.totalRealizedPnL,
    totalIncome: s.totalIncome,
    // The basis travels with the number: "income" means one specific thing (dividends,
    // coupons, interest and broker bonuses, net of fees and of standalone tax debits).
    // Without it the assistant could answer with a different definition than the UI shows.
    totalIncomeBasis:
      "dividends, coupons, interest and broker bonuses received, net of fees and standalone tax debits",
    totalLiabilities: s.totalLiabilities,
    totalDayChange: s.totalDayChange,
    cashTracked: s.cashTracked,
    cash: s.cash,
    cashDisplay: s.cashDisplay,
    exposureByCurrency: s.exposureByCurrency,
    fxMissingCurrencies: s.fxMissingCurrencies ?? [],
    holdingCount: s.holdings.length,
    valuedAtCostCount: s.holdings.filter((h) => h.valuedAtCost).length,
    valuedAtCostPartialCount: s.holdings.filter((h) => h.valuedAtCostPartial).length,
    gain: s.gain ?? null,
    allocation: s.allocation ?? null,
    drift: s.drift ?? null,
  };
}

/**
 * A failed call becomes data the model can act on ("tax_allowance_not_configured"), never the
 * raw error: that carries the response body and a stack, which must not reach the provider.
 */
export function toolError(err: unknown) {
  if (err instanceof ApiError) {
    return { error: apiErrorCode(err) ?? "request_failed", status: err.status };
  }
  return { error: "tool_failed" };
}

/** True for the `{ error, status? }` shape `toolError` produces (transports flag it as an error). */
export function isToolError(out: unknown): boolean {
  if (!out || typeof out !== "object") return false;
  const keys = Object.keys(out);
  return (
    typeof (out as { error?: unknown }).error === "string" &&
    keys.every((k) => k === "error" || k === "status")
  );
}

export interface CreateToolsOptions {
  /**
   * Also offer the tools that write. They only ever create *draft* records for the user to
   * confirm. Pass true only for a write-scoped credential: a read-only one is refused by the
   * API anyway, but a tool it can never use shouldn't be offered.
   */
  write?: boolean;
}

/**
 * Build the tool set over an API client: read-only tools, plus (with `write`) the draft-only
 * ones. The client carries the caller's credentials, so every call is scoped to that user by
 * the API exactly like the web app's. Every handler's output is deep-stripped of sensitive
 * keys before it is returned.
 */
export function createTools(client: ApiClient, opts: CreateToolsOptions = {}): AiTool[] {
  const defs: AiTool[] = [];
  const add = <S extends z.ZodType>(t: AiTool<S>) => {
    defs.push({
      ...t,
      handler: async (input: unknown) => {
        try {
          return stripSensitive(await t.handler(input as z.infer<S>));
        } catch (err) {
          return toolError(err);
        }
      },
    } as AiTool);
  };

  add({
    name: "list_portfolios",
    title: "List portfolios",
    description:
      "List the user's portfolios (depots/accounts) with id, name, currency, brokerage, the country " +
      "the account is held in (ISO code, null when unset), holder and whether cash is inside the " +
      "investment boundary (cashCounted). Call this first to get ids.",
    inputSchema: z.object({}),
    handler: async () => {
      const list = await client.listPortfolios();
      return list.map((p) => ({
        id: p.id,
        name: p.name,
        baseCurrency: p.baseCurrency,
        brokerage: p.brokerage,
        country: p.country,
        accountHolderId: p.accountHolderId,
        portfolioType: p.portfolioType,
        cashCounted: p.cashCounted,
      }));
    },
  });

  add({
    name: "get_net_worth",
    title: "Net worth",
    description:
      "Total net worth across all portfolios: value, cost, unrealized/realized/income, the gain " +
      "breakdown with its bases, allocation and drift vs targets, XIRR, and period P&L. " +
      "Holdings are not included — use get_holdings. " +
      BASIS_NOTE,
    inputSchema: z.object({
      holderId: holderId.describe("Account holder id; omit for everyone"),
      period: z.enum(["ytd", "1y", "5y", "max"]).optional(),
      costBasis,
    }),
    handler: async ({ holderId: h, period, costBasis: cb }) => {
      const nw = await client.getNetWorth(cb, h, period);
      return {
        ...compactHeadline(nw),
        xirr: nw.xirr,
        period: nw.period ?? "max",
        periodXirr: nw.periodXirr ?? null,
        periodPnL: nw.periodPnL ?? null,
        periodPnLPct: nw.periodPnLPct ?? null,
        portfolioCount: nw.portfolioCount,
        asOf: nw.asOf,
      };
    },
  });

  add({
    name: "get_portfolio_summary",
    title: "Portfolio summary",
    description:
      "Summary of one portfolio: totals, gain breakdown with bases, allocation, drift, XIRR. " +
      "Holdings are not included — use get_holdings. " +
      BASIS_NOTE,
    inputSchema: z.object({ portfolioId, costBasis }),
    handler: async ({ portfolioId: id, costBasis: cb }) => {
      const [summary, perf] = await Promise.all([
        client.getSummary(id, cb),
        client.getPerformance(id),
      ]);
      return { ...compactHeadline(summary), xirr: perf.xirr, asOf: perf.asOf };
    },
  });

  add({
    name: "get_holdings",
    title: "Holdings",
    description:
      "Current holdings with quantity, average cost, cost basis, price, market value and unrealized " +
      "P&L in the display currency. valuedAtCost=true means no usable price: valued at cost, no " +
      "measured gain. valuedAtCostPartial=true (all-portfolios rows) means only some depots are valued " +
      "at cost: the P&L is real but partly measured. costCurrencyMixed=true (all-portfolios rows) means " +
      "the depots bought in different currencies, so avgCost/costBasis/costCurrency are null. fxMissing=true means excluded from totals " +
      "(no FX rate).",
    inputSchema: z.object({
      portfolioId: optionalPortfolioId,
      holderId,
      costBasis,
      limit: z.number().int().min(1).max(200).default(100),
    }),
    handler: async ({ portfolioId: id, holderId: h, costBasis: cb, limit }) => {
      const src = id ? await client.getSummary(id, cb) : await client.getNetWorth(cb, h);
      const sorted = [...src.holdings].sort(
        (a, b) => Number(b.marketValueDisplay ?? 0) - Number(a.marketValueDisplay ?? 0),
      );
      return {
        displayCurrency: src.displayCurrency,
        total: sorted.length,
        truncated: sorted.length > limit,
        holdings: sorted.slice(0, limit).map(compactHolding),
        fxMissingCurrencies: src.fxMissingCurrencies ?? [],
      };
    },
  });

  add({
    name: "search_transactions",
    title: "Search transactions",
    description:
      "Search transactions (buys, sells, dividends, deposits, transfers …) newest first, with paging. " +
      "Filter by type, calendar year, free text (description/tags) or instrumentId. Drafts are excluded. Free-text memos are never returned, but `q` still matches them.",
    inputSchema: z.object({
      portfolioId: optionalPortfolioId,
      type: z.string().optional().describe("e.g. buy, sell, dividend, deposit, transfer_in"),
      year: z
        .string()
        .regex(/^\d{4}$/)
        .optional(),
      q: z.string().optional(),
      instrumentId: id().optional(),
      page: z.number().int().min(1).default(1),
      pageSize: z.number().int().min(1).max(50).default(25),
    }),
    handler: async ({ portfolioId: id, type, year, q, instrumentId, page, pageSize }) => {
      const res = id
        ? await client.listTransactionsPaginated(
            id,
            page,
            pageSize,
            undefined,
            type,
            year,
            q,
            instrumentId,
          )
        : await client.listNetworthTransactionsPaginated(
            page,
            pageSize,
            type,
            year,
            q,
            instrumentId,
          );
      return {
        total: res.total,
        page,
        pageSize,
        summary: res.summary ?? null,
        rows: res.rows.map((t) => ({
          id: t.id,
          portfolioId: t.portfolioId,
          instrumentId: t.instrumentId,
          instrument: t.instrument
            ? { symbol: t.instrument.symbol, name: t.instrument.displayName ?? t.instrument.name }
            : null,
          type: t.type,
          quantity: t.quantity,
          price: t.price,
          fees: t.fees,
          currency: t.currency,
          fxMissing: t.fxMissing ?? false,
          executedAt: t.executedAt,
        })),
      };
    },
  });

  add({
    name: "get_performance",
    title: "Value history",
    description:
      "Net-worth history over a range as a downsampled series (≤60 points) plus the point count.",
    inputSchema: z.object({ portfolioId: optionalPortfolioId, range, holderId }),
    handler: async ({ portfolioId: id, range: r, holderId: h }) => {
      const series = id
        ? await client.getPortfolioHistory(id, r)
        : await client.getNetWorthHistory(r, { holderId: h });
      const { points, total } = downsample(series);
      return { range: r, totalPoints: total, points };
    },
  });

  add({
    name: "get_income",
    title: "Income",
    description:
      "Dividend, coupon and interest income statistics, including the forecast for the rest of the year. " +
      "Pass eventsYear (all portfolios, or those of holderId; not allowed together with portfolioId) for the individual dividend and " +
      "coupon payments of that calendar year (interest is only in the statistics). Income is return, never contribution.",
    inputSchema: z
      .object({
        portfolioId: optionalPortfolioId,
        holderId,
        eventsYear: z
          .number()
          .int()
          .min(1990)
          .max(2100)
          .optional()
          .describe(
            "List the income events of this year instead of the statistics (all portfolios)",
          ),
      })
      // The events list is an all-portfolios view; combining it with a portfolio would silently
      // return that portfolio's statistics instead of the payments that were asked for.
      .refine((v) => !(v.eventsYear && v.portfolioId), {
        message:
          "eventsYear lists payments across portfolios (optionally one holder); omit portfolioId",
        path: ["eventsYear"],
      }),
    handler: ({ portfolioId: id, holderId: h, eventsYear }) =>
      eventsYear
        ? client.getIncomeEventsByYear(eventsYear, h)
        : id
          ? client.getPortfolioIncome(id)
          : client.getIncome(h),
  });

  add({
    name: "get_trades",
    title: "Trades & realized P&L",
    description:
      "Round-trip trades with realized and unrealized P&L, dividends and total return per trade, plus " +
      "realized/dividends by year. Use it for 'what did I make selling X' or 'how did my closed trades do'. " +
      `At most ${MAX_TRADES} trades (newest first); the rest are counted in omitted. The headline totals and ` +
      "the by-year figures cover every trade in scope, not just the filtered rows (see totalsScope); a calendar " +
      "year's realized P&L is realizedByYear. Open trades with valuedAtCost=true have no usable market price " +
      "and are valued at cost (no measured unrealized gain). " +
      BASIS_NOTE,
    inputSchema: z.object({
      portfolioId: optionalPortfolioId,
      holderId,
      method: z.enum(["average", "fifo"]).optional().describe("Cost-basis method; default average"),
      costBasis,
      status: z.enum(["open", "closed"]).optional(),
      year: z
        .string()
        .regex(/^\d{4}$/)
        .optional()
        .describe("Only trades closed in this calendar year"),
      instrumentId: id().optional(),
    }),
    handler: async ({
      portfolioId: pid,
      holderId: h,
      method,
      costBasis: cb,
      status,
      year,
      instrumentId,
    }) => {
      const log = pid
        ? await client.getTrades(pid, method, cb)
        : await client.getNetWorthTrades(method, cb, h);
      const matching = log.trades
        .filter((t) => (status ? t.status === status : true))
        .filter((t) => (instrumentId ? t.instrumentId === instrumentId : true))
        .filter((t) => (year ? (t.exitDate ?? "").startsWith(year) : true))
        .sort((a, b) => (b.exitDate ?? b.entryDate).localeCompare(a.exitDate ?? a.entryDate));
      return {
        displayCurrency: log.displayCurrency,
        method: log.method,
        fxMissingCurrencies: log.fxMissingCurrencies ?? [],
        totalsScope:
          "totalRealized, totalDividends, totalReturn, winRate, realizedByYear and dividendsByYear cover ALL trades in " +
          "the scope (portfolio/holder), before the status, year and instrument filters; they are not totals of `trades`. " +
          "For a calendar year's realized P&L use realizedByYear, not a sum of the rows (a trade's realizedPnL spans all its sales).",
        totalRealized: log.totalRealized,
        totalDividends: log.totalDividends,
        totalReturn: log.totalReturn,
        winRate: log.winRate,
        realizedByYear: log.realizedByYear,
        dividendsByYear: log.dividendsByYear,
        matching: matching.length,
        omitted: Math.max(0, matching.length - MAX_TRADES),
        trades: matching.slice(0, MAX_TRADES).map((t) => ({
          instrumentId: t.instrumentId,
          symbol: t.instrument?.symbol ?? null,
          name: t.instrument ? (t.instrument.displayName ?? t.instrument.name) : null,
          status: t.status,
          valuedAtCost: t.valuedAtCost ?? false,
          entryDate: t.entryDate,
          exitDate: t.exitDate,
          holdingDays: t.holdingDays,
          longTerm: t.longTerm,
          quantity: t.quantity,
          currency: t.currency,
          avgEntryPrice: t.avgEntryPrice,
          avgExitPrice: t.avgExitPrice,
          invested: t.invested,
          realizedPnL: t.realizedPnL,
          unrealizedPnL: t.unrealizedPnL,
          dividends: t.dividends,
          totalReturn: t.totalReturn,
          totalReturnPct: t.totalReturnPct,
        })),
      };
    },
  });

  add({
    name: "get_instrument",
    openWorld: true,
    title: "Instrument & price history",
    description:
      "One instrument: identity (symbol, name, ISIN, asset class, market, currency), its price history over a " +
      "range as a downsampled series (≤60 points, native currency, with the latest close) and, for a " +
      "write-scoped login only, fundamentals (P/E, dividend yield, 52-week range). Get the instrumentId " +
      "from get_holdings, search_transactions or lookup_instrument. With a read-only login, history " +
      "uses stored daily closes only and can be sparse or empty. Prices are market data, not advice.",
    inputSchema: z.object({
      instrumentId: id().describe("Instrument id"),
      range: z.enum(INSTRUMENT_RANGES).default("1y"),
    }),
    handler: async ({ instrumentId, range: r }) => {
      const [inst, candles] = await Promise.all([
        client.getInstrument(instrumentId),
        client.getInstrumentHistory(instrumentId, r),
      ]);
      const { points, total } = downsample(candles);
      // Fundamentals refresh and persist a stored row, so the API refuses a read-only
      // credential. Say so rather than failing the whole call.
      let fundamentals: unknown = null;
      let fundamentalsNote: string | undefined;
      if (!opts.write) {
        fundamentalsNote = "not available with a read-only login";
      } else {
        try {
          fundamentals = await client.getInstrumentFundamentals(instrumentId);
        } catch (err) {
          fundamentalsNote =
            err instanceof ApiError && (err.status === 403 || err.status === 401)
              ? "not available with a read-only login"
              : "could not be read";
        }
      }
      return {
        instrument: {
          id: inst.id,
          symbol: inst.symbol,
          name: inst.displayName ?? inst.name,
          isin: inst.isin,
          assetClass: inst.assetClass,
          market: inst.market,
          currency: inst.currency,
        },
        range: r,
        totalPoints: total,
        latestClose: candles.at(-1) ?? null,
        points,
        fundamentals,
        ...(fundamentalsNote ? { fundamentalsNote } : {}),
        ...(!opts.write
          ? {
              historyNote:
                "From stored daily closes only with a read-only login; can be sparse or empty.",
            }
          : {}),
      };
    },
  });

  add({
    name: "get_loans",
    title: "Loans (cicilan)",
    description:
      "Financed-gold (cicilan) loans of one portfolio with each installment's due date, principal, margin and " +
      "status (paid, skipped, overdue, upcoming, closed). Outstanding totals are in get_net_worth (liabilities).",
    inputSchema: z.object({ portfolioId }),
    // Explicit fields: the contract number is an account specific that must not reach the model.
    handler: async ({ portfolioId: pid }) =>
      (await client.listLoans(pid)).map((l) => ({
        loanId: l.loanId,
        provider: l.provider,
        currency: l.currency,
        closedAt: l.closedAt,
        installments: l.installments,
      })),
  });

  add({
    name: "get_savings_plans",
    title: "Savings plans (Sparplan)",
    description:
      "Detected recurring savings plans (Sparplan): amounts per tier, cadence, totals and stats, for one portfolio " +
      "or all. Contributions on the portfolio's boundary are in get_contributions.",
    inputSchema: z.object({ portfolioId: optionalPortfolioId, holderId }),
    handler: ({ portfolioId: pid, holderId: h }) =>
      pid ? client.getPortfolioSparplan(pid) : client.getSparplan(h),
  });

  add({
    name: "list_imports",
    title: "Imports",
    description:
      `The ${MAX_IMPORTS} most recent imports (screenshot/CSV/PDF/broker sync) with parser, status ` +
      "(draft = waiting for the user's confirmation, confirmed, discarded) and row count, plus broker event " +
      "types that could not be mapped. Use explain_import_duplicates for one import's duplicates.",
    inputSchema: z.object({}),
    handler: async () => {
      let unmappedFailed = false;
      const [imports, unmapped] = await Promise.all([
        client.listImports(),
        client.getUnmappedEventTypes().catch(() => {
          unmappedFailed = true;
          return [];
        }),
      ]);
      const recent = [...imports]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, MAX_IMPORTS);
      return {
        total: imports.length,
        omitted: Math.max(0, imports.length - recent.length),
        imports: recent.map((i) => ({
          id: i.id,
          portfolioId: i.portfolioId,
          parser: i.parser,
          status: i.status,
          count: i.count,
          confidence: i.confidence,
          createdAt: i.createdAt,
        })),
        // Counts only: the raw event sample can carry a counterparty's name and broker amounts.
        // A failed read is not "none": say so, so the model doesn't report a clean bill.
        ...(unmappedFailed ? { unmappedNote: "could not be read" } : {}),
        unmappedEventTypes: unmapped.map((u) => ({
          eventType: u.eventType,
          code: u.code,
          count: u.count,
          lastSeen: u.lastSeen,
        })),
      };
    },
  });

  add({
    name: "get_anomalies",
    title: "Data warnings",
    description:
      "Data-quality warnings on the ledger: oversold positions, sells before acquisition, negative cash, income on a " +
      "non-held instrument, missing transfer cost basis, zero prices, reconciliation gaps. One portfolio, or all. " +
      `Up to ${MAX_ANOMALIES} are returned; count is the total and omitted the rest. ` +
      "Use it when numbers look wrong. For the invariant checks use check_integrity.",
    inputSchema: z.object({ portfolioId: optionalPortfolioId }),
    handler: async ({ portfolioId: pid }) => {
      const res = pid ? await client.getAnomalies(pid) : await client.getNetworthAnomalies();
      return {
        count: res.anomalies.length,
        omitted: Math.max(0, res.anomalies.length - MAX_ANOMALIES),
        anomalies: res.anomalies.slice(0, MAX_ANOMALIES),
      };
    },
  });

  add({
    name: "get_contributions",
    title: "Contributions",
    description:
      "Net contributed capital on each portfolio's own boundary (deposits−withdrawals for cash-inside, " +
      "net invested capital for cash-outside), the basis for 'vs net contributed' gains.",
    inputSchema: z.object({ portfolioId: optionalPortfolioId, holderId }),
    handler: ({ portfolioId: id, holderId: h }) =>
      id ? client.getPortfolioContributions(id) : client.getContributions(h),
  });

  add({
    name: "get_fees",
    title: "Fees and costs",
    description:
      "Investment fees and costs by kind (order, savings plan, account, financing, other). Tax is excluded. " +
      "Amounts are in `currency` (display currency, or the portfolio's base currency for one portfolio), " +
      "except `byCurrency`, which uses each transaction's own currency. `tradingCostShare` is a fraction, " +
      "null when nothing was traded. The UTC calendar `year` filters `byPortfolio`, `byInstrument` and " +
      "`byCurrency`. `total`, `traded`, `byYear` and `fxMissingCurrencies` remain lifetime. For one year's " +
      "figures, read its `byYear` row. Explain that `notIncluded` lists costs Pocket cannot see and never " +
      "estimate them. Disclose `fxMissingCurrencies` and entries flagged `byCurrency[].fxMissing`.",
    inputSchema: z.object({
      portfolioId: optionalPortfolioId,
      holderId,
      year: z.number().int().min(2000).max(2100).optional(),
    }),
    handler: ({ portfolioId: id, holderId: h, year }) =>
      id ? client.getPortfolioFees(id, year) : client.getNetworthFees(h, year),
  });

  add({
    name: "get_tax_summary",
    title: "Tax summary",
    description:
      "Tax summary for a tax year (German regime: Sparerpauschbetrag/FSA; Indonesian final tax under the ID regime). Fails if a depot has no FSA allocation configured. Covers realized gains, Freistellungsauftrag (FSA) usage and headroom, " +
      "loss pots and estimated tax. One portfolio, or all grouped by holder. Not tax advice. " +
      "Under the ID regime `indonesianFinalTax` taxes each income row at its own final rate (`income[].category`): " +
      'Indonesian dividends 10% (paid by the user; `income[].exemption: "reinvested"` when the dividend is attested as reinvested in Indonesia for 3 years, tax 0, still in the gross, not in taxToSelfPay), bond interest 10% and ' +
      "bond/sukuk discount 10% of the clean-price difference (15% on a sale before 30 Aug 2021; a sale below cost is " +
      '`income[].exemption: "negative_discount"` and does not refund coupons) and ' +
      "bank interest 20% from a bank in Indonesia, in any currency (interest, discount and bank interest withheld at source; cash interest follows the " +
      "portfolio's `country` from list_portfolios: ID is Indonesian, another country foreign, unset falls back to IDR = " +
      "Indonesian), " +
      'reksa dana/ETF distributions 0%. Bank interest is exempt (`income[].exemption: "small_balance"`, `rate` "0", ' +
      "tax 0; `incomeByCategory[].exemptGross`) when its portfolio's cash balance in all currencies, converted to IDR, " +
      "was at most Rp7,500,000 just before the payment; this approximates the per-bank rule by treating one portfolio " +
      "as one bank, so say so. Crypto sales are a separate final tax (`cryptoDisposals`, `totalCryptoTax`), inside " +
      "`estimatedTax` and `taxWithheldAtSource` but not the 0.1% share total: the rate follows the portfolio's " +
      "`cryptoTaxVenue` (domestic or foreign; null uses domestic only when the portfolio country is ID). " +
      "A gold-bar sale (`goldDisposals`, `totalGoldTax`) withholds PPh 22 at 0.25% of the gross when it is above " +
      "Rp10,000,000 on or after 1 Aug 2025. It is not final and not the 0.1%: it is not in `estimatedTax`, " +
      "`taxWithheldAtSource` or `taxToSelfPay`. At or under Rp10,000,000, and before that date, nothing is estimated. " +
      "A gold ETF booked as etf or mutual_fund is not this. `taxWithheldAtSource` is already " +
      "withheld and `taxToSelfPay` is what the user pays; never present the whole `estimatedTax` as still owed. Foreign income " +
      "(`foreignIncomeGross`) is not in `estimatedTax`: it is taxed at the user's marginal rate (5–35%) with a credit for " +
      "`foreignTaxWithheld`, which Pocket cannot compute. An income row with no instrument is cash income; its " +
      "`cashSource` gives the type, the currency it was paid in and the paying portfolio's id (cash rows are split " +
      "per portfolio; instrument rows are not). " +
      "Under the German regime `distribution.depots` (holder view) or `holderDistribution.depots` (one portfolio) " +
      "lists every depot of the holder with its FSA `allocated`, `used` and `taxableExcess` in EUR: each depot's own " +
      "bookings against its own allocation, as its bank applies it. On the holder view they do not sum to " +
      "`allowanceUsage.usedYtd`, which nets losses across depots against the holder's cap (settled at assessment); never " +
      "add them up as if they did. On one portfolio, `allowanceUsage` is that depot's own usage in `currency`, and its own " +
      "row is the same figure in EUR.",
    inputSchema: z.object({
      portfolioId: optionalPortfolioId,
      year: z.number().int().min(2000).max(2100).optional(),
      holderId,
    }),
    handler: async ({ portfolioId: id, year, holderId: h }) => {
      if (id) return client.getPortfolioTax(id, year);
      // Holder names are personal data: keep the id and the tax parameters only.
      const holders = await client.getNetworthTax(year, h);
      return holders.map(({ holder, ...rest }) => ({
        ...rest,
        holder: {
          id: holder.id,
          taxAllowanceAnnual: holder.taxAllowanceAnnual,
          capitalGainsTaxRate: holder.capitalGainsTaxRate,
          churchTax: holder.churchTax,
          taxResidence: holder.taxResidence,
        },
      }));
    },
  });

  add({
    name: "get_tax_year_summary",
    title: "Tax year summary",
    description:
      "German figures for the tax return, one entry per holder for one tax year (default: the current year): gains " +
      "and losses per loss pot, Teilfreistellung amounts, income by kind, tax withheld, foreign tax by country and " +
      "the estimated tax split. Use it for what goes on the Anlage KAP or how much tax was withheld. Under the German " +
      "regime only holders with an FSA allocation on a depot are listed, so an empty list does not mean no tax. " +
      "Amounts are decimal strings in `currency`, the display currency, which is not necessarily EUR. Quote `filing` " +
      "figures by their meaning, not by form line numbers, and say the broker's Jahressteuerbescheinigung is " +
      "authoritative. Some withholding is one unsplit amount: disclose `withheld.transactions.notItemised` and " +
      "`withheldVsEstimated.includesNotItemised`. `estimatedTax.split: null` means the holder entered their own rate " +
      '(`splitUnavailable: "custom_rate"`), so no parts are available. Read `basis` and say what it says about the ' +
      "holder settings, Teilfreistellung rates and FX rate. Under the Indonesian regime the entry has " +
      "`summary: null`; use get_tax_summary there. Disclose `fxMissingCurrencies` when non-empty. Not tax advice.",
    inputSchema: z.object({
      year: z.number().int().min(2000).max(2100).optional(),
      holderId: holderId.describe("Account holder id; omit for everyone"),
    }),
    handler: ({ year, holderId: h }) => client.getNetworthTaxSummary(year, h),
  });

  add({
    name: "get_rebalancing",
    title: "Targets and drift",
    description:
      "Saved target weights for a dimension and the current drift from them. Dimensions: asset_class, " +
      "currency, region, sector. Empty when the user has not set targets. Pass newCash to run a what-if: " +
      "a positive decimal string (dot as separator, no currency symbol) in the result's displayCurrency, e.g. " +
      "'1000'. The result then also has `trades`, a buy-only split of that cash over the buckets that are " +
      "under target, in proportion to their target weights (no selling; buckets within the tolerance band " +
      "get nothing). Describe those amounts as an illustration of the split, not as advice, and never " +
      "recompute them. Disclose fxMissingCurrencies exclusions.",
    inputSchema: z.object({
      portfolioId: optionalPortfolioId,
      dimension: z.enum(["asset_class", "currency", "region", "sector"]),
      newCash: z
        .string()
        .max(24)
        .regex(/^(0|[1-9]\d*)(\.\d+)?$/)
        .refine((v) => /[1-9]/.test(v), "must be greater than zero")
        .optional()
        .describe(
          "Fresh cash to deploy, positive decimal string in the response's displayCurrency",
        ),
    }),
    handler: async ({ portfolioId: id, dimension, newCash }) => {
      if (newCash !== undefined) {
        const plan = await client.getRebalancingPlan(dimension, newCash, id);
        return {
          ...plan,
          fxMissingCurrencies: plan.fxMissingCurrencies ?? [],
          note:
            "Buy-only: newCash is split across under-target buckets in proportion to their target " +
            "weights. An illustration of the split, not advice.",
        };
      }
      const [targets, src] = await Promise.all([
        id ? client.getPortfolioTargets(id, dimension) : client.getNetworthTargets(dimension),
        id ? client.getSummary(id) : client.getNetWorth(),
      ]);
      return { dimension, targets, drift: src.drift?.[dimension] ?? [] };
    },
  });

  add({
    name: "get_insights",
    title: "Risk and behaviour insights",
    description:
      "Drawdown (with its monthly underwater curve), volatility, streaks (with every month's " +
      "return), benchmark comparison (the portfolio's and the benchmark's cumulative return and " +
      "their difference), concentration trend and best/worst movers. Returns are fractions " +
      "(0.05 = 5%).",
    inputSchema: z.object({
      range: z.enum(["1m", "3m", "6m", "ytd", "1y", "5y", "all"]).default("all"),
      portfolioId: optionalPortfolioId,
      holderId,
    }),
    handler: ({ range: r, portfolioId: id, holderId: h }) =>
      client.getInsights(r, { portfolioId: id, holderId: h }),
  });

  add({
    name: "check_integrity",
    title: "Data integrity check",
    description:
      "Run Pocket's own consistency checks over the user's data (e.g. net worth equals the sum of " +
      "the portfolios, gain figures match their totals, the aggregate and per-portfolio histories " +
      "agree) and return what broke. Use it when a figure looks wrong or before relying on " +
      "numbers for a decision. Each finding names a rule, a scope (networth or portfolio:<id>) and " +
      "expected vs actual: it is EVIDENCE that two figures disagree, not a verdict on which one is " +
      "wrong, and not advice. Report findings as given; never recompute or adjust the amounts. " +
      "No findings means no rule reported a mismatch on the data it could compare. Check " +
      "abstentions: a rule listed there skipped some data (no exchange rate, another currency, " +
      "history not collected) and compared nothing there, so those scopes are NOT known to be " +
      "consistent; abstentions null means the server did not report them. findingsByRule counts " +
      "every finding per rule even when the list is capped. Can be slow on large accounts.",
    inputSchema: z.object({}),
    handler: async () => {
      const r = await client.getIntegrityReport();
      return {
        checkedAt: r.checkedAt,
        portfolioCount: r.portfolioCount,
        rulesRun: r.rulesRun,
        findingCount: r.findings.length,
        // Every rule's count, not just the listed findings: the cap below must not hide that a
        // rule broke.
        findingsByRule: countBy(r.findings, (f) => f.rule),
        findings: pickFindings(r.findings, MAX_INTEGRITY_FINDINGS),
        truncated: r.findings.length > MAX_INTEGRITY_FINDINGS,
        // Where a rule skipped data (grouped; ids stay in the report). null = not reported.
        abstentions: r.abstentions ? groupAbstentions(r.abstentions) : null,
      };
    },
  });

  add({
    name: "lookup_instrument",
    title: "Find instrument",
    description:
      "Find instruments by name, symbol, ISIN or WKN. Returns ids usable as instrumentId filters.",
    inputSchema: z.object({ q: z.string().min(1) }),
    handler: async ({ q }) => {
      const list = await client.searchInstruments(q);
      return list.slice(0, 20).map((i) => ({
        id: i.id,
        symbol: i.symbol,
        isin: i.isin,
        name: i.displayName ?? i.name,
        assetClass: i.assetClass,
        market: i.market,
        currency: i.currency,
      }));
    },
  });

  add({
    name: "explain_tax_concept",
    title: "Explain a tax concept",
    description:
      "Plain-language, reviewed explanation of a German tax concept Pocket models: vorabpauschale, " +
      "teilfreistellung, basiszins, fsa, sparerpauschbetrag, loss_pots. Static text with no live rates and " +
      "none of the user's figures: for their own numbers (accrued or estimated Vorabpauschale, " +
      "Teilfreistellung rates per instrument, allowance used) call get_tax_summary. For a user on the " +
      "Indonesian regime the result carries a caveat that the concept does not apply to them; pass it on. " +
      "Not tax advice.",
    inputSchema: z.object({ concept: z.enum(TAX_CONCEPTS) }),
    handler: async ({ concept }) => {
      // A failed preferences lookup must not hide the explanation; the caveat then says "unknown".
      const regime = await client
        .getPreferences()
        .then((p) => p.taxRegime)
        .catch(() => null);
      const caveat = regimeCaveat(regime);
      return {
        concept,
        taxRegime: regime,
        ...TAX_CONCEPT_TEXT[concept],
        ...(caveat ? { caveat } : {}),
        disclaimer: "Explanation only, not tax advice.",
      };
    },
  });

  add({
    name: "get_fsa_allocation",
    title: "FSA allocation across depots",
    description:
      "How a holder's Freistellungsauftrag (FSA) is split across depots for a tax year: per depot the " +
      "allocated amount, the allowance used so far and what remains (`used`/`remaining` in the depot's own " +
      "`currency`; `usedEur`/`taxableExcessEur` in EUR like `allocated`, a `taxableExcessEur` above zero meaning the " +
      "depot's bookings exceed its allocation and its bank withholds tax on the rest), plus the holder's cap, total " +
      "allocated and whether it is over-allocated. Per-depot usage is each depot's own bookings against its own " +
      "allocation; it does not net losses across depots, so the depots' figures do not add up to the holder's. Use it to suggest, as an illustration, how the user " +
      "could re-split the allocation (e.g. move allowance from a depot with headroom to one that is " +
      "exhausted). It is advisory only: you cannot change anything. Tell the user to change a depot's tax " +
      "allowance in Settings and, separately, the FSA at the broker. Depots are identified by id and " +
      "brokerage; German regime only. Not tax advice.",
    inputSchema: z.object({
      holderId: holderId.describe("Account holder id; omit for everyone"),
      year: z.number().int().min(2000).max(2100).optional(),
    }),
    handler: async ({ holderId: h, year }) => {
      // The regime comes from preferences, not from the depot loop: an Indonesian-regime user
      // whose depots carry no allowance would otherwise never see the note. A failed lookup
      // must not hide the allocation.
      const [all, regime] = await Promise.all([
        client.listPortfolios(),
        client
          .getPreferences()
          .then((pr) => pr.taxRegime)
          .catch(() => null),
      ]);
      const depots = all.filter((p) => !h || p.accountHolderId === h);
      const rows = await mapLimited(depots, 3, async (p) => {
        const base = {
          portfolioId: p.id,
          holderId: p.accountHolderId,
          brokerage: p.brokerage,
          allocated: p.taxAllowanceAnnual,
        };
        // No FSA allocated: the tax route would refuse (422) and there is nothing to split.
        if (p.taxAllowanceAnnual == null) {
          return {
            depot: { ...base, used: null, remaining: null },
            distribution: null,
            regime: null,
          };
        }
        try {
          const tax = await client.getPortfolioTax(p.id, year);
          // The per-depot row in EUR (older APIs don't send it).
          const own = tax.holderDistribution?.depots?.find((d) => d.portfolioId === p.id);
          return {
            depot: {
              ...base,
              // One format with usedEur/taxableExcessEur when the API sends the EUR row.
              ...(own ? { allocated: own.allocated } : {}),
              used: tax.allowanceUsage?.usedYtd ?? null,
              remaining: tax.allowanceUsage?.remaining ?? null,
              currency: tax.currency,
              ...(own ? { usedEur: own.used, taxableExcessEur: own.taxableExcess } : {}),
            },
            distribution: tax.holderDistribution ?? null,
            regime: tax.regime ?? null,
            year: tax.year,
          };
        } catch (err) {
          const e = toolError(err);
          return {
            depot: { ...base, used: null, remaining: null, error: e.error },
            distribution: null,
            regime: null,
          };
        }
      });
      const holders = new Map<string, unknown>();
      for (const r of rows) {
        const hid = r.depot.holderId;
        if (hid && r.distribution && !holders.has(hid)) {
          // Pick the figures explicitly: a holder name must never ride along.
          const {
            currency,
            holderAllowanceCap,
            totalAllocated,
            remainingToDistribute,
            overAllocated,
          } = r.distribution;
          holders.set(hid, {
            // The cap/allocations are euro amounts, unlike the depot's own figures.
            currency: currency ?? "EUR",
            holderAllowanceCap,
            totalAllocated,
            remainingToDistribute,
            overAllocated,
          });
        }
      }
      return {
        year: rows.find((r) => "year" in r)?.year ?? year ?? null,
        depots: rows.map((r) => r.depot),
        holders: [...holders].map(([holderId, holderDistribution]) => ({
          holderId,
          holderDistribution,
        })),
        ...(regime === "ID" || rows.some((r) => r.regime === "ID")
          ? { note: "The Indonesian final-tax regime has no FSA; nothing to allocate." }
          : {}),
      };
    },
  });

  add({
    name: "resolve_instrument",
    openWorld: true,
    title: "Resolve an unknown instrument",
    description:
      "Look an instrument up at the market-data providers by ticker, name or ISIN (including ISIN to " +
      "ticker resolution) when it is not yet in the user's data: returns symbol, isin, name, assetClass, " +
      "market and currency, up to 10 matches. Use lookup_instrument for instruments already known to " +
      "Pocket. With a read-only login, this tool lists only instruments Pocket already stores, so an " +
      "empty list does not mean the market does not know the instrument. Present candidates and let " +
      "the user choose; never assume one when several match.",
    inputSchema: z.object({ q: z.string().min(1).max(100) }),
    handler: async ({ q }) => {
      const list = await client.lookupInstruments(q);
      return list.slice(0, 10).map((i) => ({
        symbol: i.symbol,
        isin: i.isin ?? null,
        name: i.name,
        assetClass: i.assetClass,
        market: i.market,
        currency: i.currency,
      }));
    },
  });

  add({
    name: "explain_import_duplicates",
    title: "Explain import duplicate flags",
    description:
      "For a draft import (id from the review link), list which drafts were flagged as likely duplicates " +
      "of already-booked transactions against the depot named when the draft was proposed, with the matching " +
      "transaction's source and date, and explain the flag. kind 'enrichment' = same trade from a different source and " +
      "this import adds a document or tax detail, so confirming enriches the existing transaction. kind " +
      "'duplicate' = same source or nothing new, so it is held back from 'Confirm all'. If the import " +
      "has no target portfolio yet, nothing was checked: the user picks one in the review screen. Nothing " +
      "is booked or changed.",
    inputSchema: z.object({ importId: id().describe("Import id from the review link") }),
    handler: async ({ importId }) => {
      const imp = await client.getImport(importId);
      const flagged = imp.drafts.flatMap((d, draftIndex) =>
        d.likelyDuplicate
          ? [
              {
                draftIndex,
                kind: d.likelyDuplicate.kind,
                draft: {
                  name: d.name ?? d.isin ?? d.ticker ?? null,
                  action: d.action,
                  quantity: d.quantity,
                  executedAt: String(d.executedAt).slice(0, 10),
                },
                matched: {
                  source: d.likelyDuplicate.source,
                  executedAt: String(d.likelyDuplicate.executedAt).slice(0, 10),
                },
              },
            ]
          : [],
      );
      return {
        importId: imp.id,
        status: imp.status,
        parser: imp.parser,
        draftCount: imp.drafts.length,
        checkedAgainstPortfolio: imp.portfolioId !== null,
        flagged,
        explanation:
          "Pocket dedups in three levels: the same file is recognised by its content hash; within one " +
          "source a transaction is unique by its external id; and across sources an economic fingerprint " +
          "(instrument, type, day, quantity, price) flags likely re-imports, counting same-day repeats so " +
          "genuine ones are not suppressed. Imports never auto-commit: the user always reviews and confirms.",
      };
    },
  });

  /** Where the proposal stands, in words the model can repeat. */
  const proposalNote = (res: Awaited<ReturnType<typeof client.proposeTransactions>>) => {
    const where = res.materialized ? "in Activity" : "on the review page";
    if (res.alreadyExists) return `This exact proposal was already waiting ${where}, not booked.`;
    if (res.alreadyConfirmed) return "This exact proposal was already confirmed earlier.";
    if (res.alreadyDiscarded)
      return "This exact proposal was discarded earlier; nothing new was created.";
    return `Draft created. It waits ${where} and is not booked until the user confirms it.`;
  };

  if (opts.write) {
    add({
      name: "propose_transactions",
      title: "Propose transactions (draft)",
      readOnly: false,
      description:
        "Create DRAFT transactions from text the user gave you (e.g. a pasted broker email or contract " +
        "note). Nothing is booked until the user confirms. With a known depot the drafts wait in Activity " +
        "(materialized: true); with no depot, or a likely duplicate of a transaction already recorded, " +
        "they wait on the import's review page (materialized: false). " +
        "Only include trades you can read in the text — never guess a price, quantity or date; ask the user " +
        "instead. Dates are ISO 8601, amounts are decimal strings (dot as separator), currency is an ISO " +
        "code. Give each security a ticker, isin, wkn or name. Pass portfolioId (from list_portfolios) when " +
        `the user said which depot; at most ${MAX_PROPOSED_TRANSACTIONS} transactions per call. ` +
        "Afterwards tell the user the drafts are not booked, say where they wait (Activity when materialized, " +
        "else the review page) and link it (reviewUrl if present, else reviewPath) as a Markdown link.",
      inputSchema: proposeTransactionsBodySchema,
      handler: async (input) => {
        const res = await client.proposeTransactions(input);
        return {
          ...res,
          note: proposalNote(res),
        };
      },
    });
  }

  return defs;
}
