import Decimal from "decimal.js";
import type {
  DepotHolding,
  HoldingValuation,
  InstrumentMeta,
  NetWorth,
  Portfolio,
} from "@portfolio/api-client";
import { depotCode, type DepotCode } from "@/lib/holdings-map/depot-code";
import { parseDecimal } from "@/lib/holdings-map/decimal";
import { noDisplayFigures } from "@/lib/fx-missing";

/**
 * The Holdings bento's view model (DESIGN.md "Layout"): every box on the page reads this one
 * structure, so the ranked depots, the people, the country split and the positions list can
 * never disagree. Pure and derived only from what the API already sent: depot values are the
 * API's own per-depot `netWorth`, never re-summed rows.
 */

/** A depot holding joined with the merged row's instrument meta. */
export type PositionRowHolding = DepotHolding & {
  instrument: InstrumentMeta | null;
  valuedAtCostPartial?: boolean;
  costCurrencyMixed?: boolean;
};

/** One row of the positions list: a holding, or a cash balance of the depot. */
export type PositionRowData =
  | {
      kind: "holding";
      /** Unique across the page: a position held in two depots has two rows. */
      key: string;
      holding: PositionRowHolding;
      /** Share of the scope's total, in percent points; null without a value or a total. */
      share: number | null;
    }
  | {
      kind: "cash";
      key: string;
      currency: string;
      /** The balance in the display currency. */
      value: string;
      share: number | null;
    };

export interface DepotGroup {
  /** Null for the one group of a scope that carries no per-depot split and no known portfolio. */
  portfolioId: string | null;
  name: string | null;
  accountHolderId: string | null;
  accountHolder: string | null;
  country: string | null;
  /** The depot's code among ALL the user's portfolios, so it is stable across scopes. */
  code: DepotCode | null;
  /**
   * The depot's own net worth (display currency), from the API. Null only for the one group of a
   * scope whose valuation did not load (its rows did): nothing to print, never a made-up 0.
   */
  value: string | null;
  share: number | null;
  rows: PositionRowData[];
  /** Open positions (cash rows not counted). */
  positionCount: number;
}

export interface CountrySlice {
  country: string | null;
  value: string;
  share: number | null;
}

export interface PersonSummary {
  accountHolderId: string | null;
  name: string | null;
  value: string;
  share: number | null;
  depotCount: number;
  /** The holder's single depot when it has only one (a holder scope needs two). */
  onlyPortfolioId: string | null;
  countries: CountrySlice[];
}

export interface HoldingsBento {
  depots: DepotGroup[];
  people: PersonSummary[];
  countries: CountrySlice[];
  positionCount: number;
}

const ZERO = new Decimal(0);
const dec = (v: string | number | null | undefined) => parseDecimal(v) ?? ZERO;

/** Percent points of `part` in `total`; null when there is no positive total. */
export function sharePct(part: Decimal | string | null, total: Decimal): number | null {
  if (part === null || !total.gt(0)) return null;
  const p = typeof part === "string" ? parseDecimal(part) : part;
  if (!p) return null;
  return p.div(total).times(100).toNumber();
}

const isOpen = (h: { quantity: string }) => !dec(h.quantity).isZero();

/** Largest display value first; rows without a value last, then by instrument id. */
function byValueDesc(
  a: { value: Decimal | null; id: string },
  b: { value: Decimal | null; id: string },
) {
  if (a.value && b.value && !a.value.eq(b.value)) return b.value.gt(a.value) ? 1 : -1;
  if (a.value && !b.value) return -1;
  if (!a.value && b.value) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function buildRows(
  keyPrefix: string,
  holdings: readonly PositionRowHolding[],
  cashDisplay: Record<string, string>,
  total: Decimal,
): PositionRowData[] {
  const held = holdings
    .filter(isOpen)
    .map((h) => ({ h, value: parseDecimal(h.marketValueDisplay), id: h.instrumentId }))
    .sort(byValueDesc)
    .map(({ h }): PositionRowData => ({
      kind: "holding",
      key: `${keyPrefix}:${h.instrumentId}`,
      holding: h,
      share: h.marketValueDisplay === null ? null : sharePct(h.marketValueDisplay, total),
    }));
  const cash = Object.entries(cashDisplay)
    .filter(([, v]) => !dec(v).isZero())
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([currency, value]): PositionRowData => ({
      kind: "cash",
      key: `${keyPrefix}:cash:${currency}`,
      currency,
      value,
      share: sharePct(value, total),
    }));
  return [...held, ...cash];
}

/** Sum of values grouped by key, in first-seen order, then sorted by value (largest first). */
function groupSum<T>(
  items: readonly T[],
  keyOf: (t: T) => string | null,
  valueOf: (t: T) => Decimal,
): { key: string | null; value: Decimal; items: T[] }[] {
  const map = new Map<string | null, { key: string | null; value: Decimal; items: T[] }>();
  for (const item of items) {
    const key = keyOf(item);
    const entry = map.get(key) ?? { key, value: ZERO, items: [] };
    entry.value = entry.value.plus(valueOf(item));
    entry.items.push(item);
    map.set(key, entry);
  }
  return [...map.values()].sort((a, b) => (a.value.eq(b.value) ? 0 : b.value.gt(a.value) ? 1 : -1));
}

export interface BuildHoldingsBentoInput {
  /** The scope's valuation (`/networth`, or one portfolio's summary shaped as one). */
  summary: NetWorth | null;
  /** The scope's merged rows (instrument meta source, and the fallback group's rows). */
  holdings: readonly HoldingValuation[];
  /** The scope's cash in the display currency (fallback group only). */
  cashDisplay: Record<string, string>;
  /** Whether the scope's cash is inside its boundary (fallback group only). */
  cashTracked: boolean;
  /** EVERY portfolio of the user, not just the scope's: depot codes are stable across scopes. */
  portfolios: readonly Portfolio[];
  /** The selected portfolio in a one-depot scope, for the fallback group's header. */
  selectedPortfolioId?: string | null;
}

export function buildHoldingsBento({
  summary,
  holdings,
  cashDisplay,
  cashTracked,
  portfolios,
  selectedPortfolioId,
}: BuildHoldingsBentoInput): HoldingsBento {
  const codeInput = portfolios.map((p) => ({
    id: p.id,
    accountHolderId: p.accountHolderId,
    country: p.country,
  }));
  const portfolioById = new Map(portfolios.map((p) => [p.id, p]));
  const meta = new Map(holdings.map((h) => [h.instrumentId, h.instrument]));
  const byPortfolio = summary?.byPortfolio;

  const depotSum = (byPortfolio ?? []).reduce((s, d) => s.plus(dec(d.netWorth)), ZERO);
  const scopeTotal = summary ? dec(summary.netWorth) : depotSum;
  const total = scopeTotal.gt(0) ? scopeTotal : depotSum;

  let depots: DepotGroup[];
  if (byPortfolio && byPortfolio.length > 0) {
    depots = byPortfolio
      .map((d) => {
        const p = portfolioById.get(d.portfolioId);
        const rows = buildRows(
          d.portfolioId,
          d.holdings.map((h) => ({ ...h, instrument: meta.get(h.instrumentId) ?? null })),
          d.cashDisplay,
          total,
        );
        return {
          portfolioId: d.portfolioId,
          name: d.name,
          accountHolderId: d.accountHolderId,
          accountHolder: p?.accountHolder ?? null,
          country: d.country,
          code: depotCode(
            { id: d.portfolioId, accountHolderId: d.accountHolderId, country: d.country },
            codeInput,
          ),
          value: d.netWorth,
          share: sharePct(d.netWorth, total),
          rows,
          positionCount: rows.filter((r) => r.kind === "holding").length,
        };
      })
      .filter((g) => g.rows.length > 0 || !dec(g.value).isZero())
      .sort((a, b) =>
        byValueDesc(
          { value: dec(a.value), id: a.portfolioId },
          { value: dec(b.value), id: b.portfolioId },
        ),
      );
  } else {
    const p = selectedPortfolioId ? portfolioById.get(selectedPortfolioId) : undefined;
    const rows = buildRows(p?.id ?? "scope", holdings, cashTracked ? cashDisplay : {}, total);
    depots = [
      {
        portfolioId: p?.id ?? null,
        name: p?.name ?? null,
        accountHolderId: p?.accountHolderId ?? null,
        accountHolder: p?.accountHolder ?? null,
        country: p?.country ?? null,
        code: p ? depotCode(p, codeInput) : null,
        value: summary?.netWorth ?? null,
        share: p && summary ? 100 : null,
        rows,
        positionCount: rows.filter((r) => r.kind === "holding").length,
      },
    ];
  }

  const known = depots.filter((d) => d.portfolioId !== null);
  const countries = groupSum(
    known,
    (d) => d.country,
    (d) => dec(d.value),
  ).map((g) => ({ country: g.key, value: g.value.toString(), share: sharePct(g.value, total) }));

  const people = groupSum(
    known,
    (d) => d.accountHolderId,
    (d) => dec(d.value),
  ).map((g) => ({
    accountHolderId: g.key,
    name: g.items[0]!.accountHolder,
    value: g.value.toString(),
    share: sharePct(g.value, total),
    depotCount: g.items.length,
    onlyPortfolioId: g.items.length === 1 ? g.items[0]!.portfolioId : null,
    countries: groupSum(
      g.items,
      (d) => d.country,
      (d) => dec(d.value),
    ).map((c) => ({
      country: c.key,
      value: c.value.toString(),
      share: sharePct(c.value, g.value),
    })),
  }));

  return {
    depots,
    people,
    countries,
    positionCount: depots.reduce((n, d) => n + d.positionCount, 0),
  };
}

/** A holding row with no measured gain: valued at cost, or without any FX-converted figure. */
export const isUnmeasured = (r: PositionRowData) =>
  r.kind === "holding" && Boolean(r.holding.valuedAtCost || noDisplayFigures(r.holding));

/**
 * How many of the scope's rows are valued at cost and how many have no FX rate, counted on the
 * same per-depot rows the positions list shows (a merged row hides a depot that is at cost while
 * another is priced), plus each asset class's value at cost.
 */
export function unmeasuredCounts(depots: readonly DepotGroup[]) {
  let atCost = 0;
  let noFx = 0;
  const atCostByClass = new Map<string, Decimal>();
  for (const r of depots.flatMap((d) => d.rows)) {
    if (r.kind !== "holding") continue;
    if (noDisplayFigures(r.holding)) noFx++;
    else if (r.holding.valuedAtCost) {
      atCost++;
      const cls = r.holding.instrument?.assetClass;
      const v = parseDecimal(r.holding.marketValueDisplay);
      if (cls && v) atCostByClass.set(cls, (atCostByClass.get(cls) ?? ZERO).plus(v));
    }
  }
  return { atCost, noFx, atCostByClass };
}

/** The country's name in `locale`, or the code itself when the runtime cannot name it. */
export function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
