import type {
  AccountHolder,
  HoldingValuation,
  NetWorth,
  NetWorthPortfolio,
  Portfolio,
} from "@portfolio/api-client";
import { depotCode, type DepotCode } from "@/lib/holdings-map/depot-code";
import { parseDecimal } from "@/lib/holdings-map/decimal";
import type { ShadeRow } from "@/lib/holdings-map/shade";

/**
 * The holdings map's data (DESIGN.md "Holdings map"), built on the server from `GET /networth`
 * and handed to the client component, which groups it by the current switch. Pure.
 *
 * Every figure and flag comes from the depot's own row (`byPortfolio[].holdings`), never the
 * merged one: the same instrument in two depots is two cells, each with its own value, cost and
 * `valuedAtCost` / `fxMissing`. The merged row only supplies the instrument's ticker, name and
 * asset class.
 */

/** How the map groups its cells. */
export type MapView = "depot" | "person" | "type";
export const MAP_VIEWS: readonly MapView[] = ["depot", "person", "type"];

/** One depot on the map: its name, owner, country and three-block code. */
export interface MapDepot {
  id: string;
  name: string;
  accountHolderId: string | null;
  /** The owner's name, or null when the depot has no owner. */
  holderName: string | null;
  country: string | null;
  code: DepotCode;
}

/** One cell: a position in one depot, or one currency's cash in one depot. */
export interface MapPosition {
  /** `<portfolioId>:<instrumentId>`, or `<portfolioId>:cash:<currency>`. */
  id: string;
  portfolioId: string;
  /** Null for cash. */
  instrumentId: string | null;
  /** Ticker, or "" for cash (the component prints its "Cash" label). */
  ticker: string;
  /** Instrument name, or the currency code for cash. */
  name: string;
  /** The instrument's asset class; "cash" for cash. */
  assetClass: string;
  /** Market value in the display currency, as a number: the cell's weight. Always > 0. */
  weight: number;
  /** The same value as the API's decimal string, for exact formatting. */
  value: string;
  /** Quantity and price in the instrument's own currency (null for cash or when unpriced). */
  quantity: string | null;
  unit: string | null;
  price: string | null;
  priceCurrency: string | null;
  cash: boolean;
  /** The fields `shadeFor` reads. */
  shade: ShadeRow;
}

/** Everything the client component needs. */
export interface MapData {
  currency: string;
  depots: MapDepot[];
  positions: MapPosition[];
  /**
   * Every portfolio of the user with its owner's name: the set the depot codes are computed
   * against, so the legend under the map uses the same blocks.
   */
  codePortfolios: {
    id: string;
    accountHolderId: string | null;
    country: string | null;
    accountHolder: string | null;
  }[];
  /**
   * Depot rows left off the map because they have no display value (wholly without an FX rate):
   * they cannot be sized. The FX banner already names their currency.
   */
  omitted: number;
}

/** The fields of a holding row the map copies into {@link MapPosition.shade}. */
function shadeOf(row: Partial<HoldingValuation>): ShadeRow {
  return {
    unrealizedPnLDisplay: row.unrealizedPnLDisplay ?? null,
    costBasisDisplay: row.costBasisDisplay ?? null,
    dayChangePct: row.dayChangePct ?? null,
    ytdChangePct: row.ytdChangePct ?? null,
    valuedAtCost: row.valuedAtCost,
    fxMissing: row.fxMissing,
  };
}

/** A positive finite number from a decimal string, or null. */
function positiveWeight(value: string | null | undefined): number | null {
  const d = parseDecimal(value);
  if (!d || !d.gt(0)) return null;
  const n = d.toNumber();
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The depots the map shows: `byPortfolio`, or the one selected portfolio of a depot scope. */
function depotsOf(netWorth: NetWorth, selected: Portfolio | null): NetWorthPortfolio[] {
  if (netWorth.byPortfolio) return netWorth.byPortfolio;
  if (!selected) return [];
  // A one-depot scope is a portfolio summary shaped as `NetWorth`, without `byPortfolio`: its
  // merged rows are that depot's own rows.
  return [
    {
      portfolioId: selected.id,
      name: selected.name,
      accountHolderId: selected.accountHolderId,
      country: selected.country,
      cashCounted: selected.cashCounted,
      lastUpdatedAt: netWorth.lastUpdatedAt ?? null,
      netWorth: "0",
      totalMarketValue: "0",
      totalUnrealizedPnL: "0",
      totalDayChange: "0",
      cashDisplay: netWorth.cashTracked ? netWorth.cashDisplay : {},
      idleCash: netWorth.idleCash ?? {},
      idleCashDisplay: netWorth.idleCashDisplay ?? {},
      holdings: netWorth.holdings.map(
        ({ instrument: _i, sparkline: _s, valuedAtCostPartial: _p, ...h }) => h,
      ),
    },
  ];
}

/**
 * Builds the map data.
 *
 * - `allPortfolios` is every portfolio of the user (not just the scope), so a depot's code does
 *   not change when the scope narrows.
 * - `selected` is the portfolio of a one-depot scope (`?scope=p:<id>`), used when the response
 *   has no `byPortfolio`.
 * - Cash is a cell only in a depot whose cash is inside its boundary (`cashCounted`): that is
 *   the cash net worth counts. A currency without an FX rate is absent from `cashDisplay`, and a
 *   zero or negative balance has no area, so neither is drawn.
 * - A row without a positive display value is left out and counted in `omitted` when it is
 *   `fxMissing` (a wholly unconvertible row); a closed or zero-value row is simply skipped.
 */
export function buildMapData(
  netWorth: NetWorth,
  holders: readonly Pick<AccountHolder, "id" | "name">[],
  allPortfolios: readonly Pick<Portfolio, "id" | "accountHolderId" | "country">[],
  selected: Portfolio | null = null,
): MapData {
  const meta = new Map(netWorth.holdings.map((h) => [h.instrumentId, h.instrument]));
  const holderName = new Map(holders.map((h) => [h.id, h.name]));
  const codeBase = allPortfolios.map((p) => ({
    id: p.id,
    accountHolderId: p.accountHolderId,
    country: p.country ?? null,
  }));

  const depots: MapDepot[] = [];
  const positions: MapPosition[] = [];
  let omitted = 0;
  for (const d of depotsOf(netWorth, selected)) {
    depots.push({
      id: d.portfolioId,
      name: d.name,
      accountHolderId: d.accountHolderId,
      holderName: d.accountHolderId ? (holderName.get(d.accountHolderId) ?? null) : null,
      country: d.country,
      code: depotCode(
        { id: d.portfolioId, accountHolderId: d.accountHolderId, country: d.country },
        codeBase,
      ),
    });
    for (const h of d.holdings) {
      if (parseDecimal(h.quantity)?.isZero()) continue;
      const weight = positiveWeight(h.marketValueDisplay);
      if (weight === null) {
        if (h.fxMissing) omitted++;
        continue;
      }
      const inst = meta.get(h.instrumentId) ?? null;
      positions.push({
        id: `${d.portfolioId}:${h.instrumentId}`,
        portfolioId: d.portfolioId,
        instrumentId: h.instrumentId,
        ticker: inst?.symbol ?? "",
        name: inst?.displayName ?? inst?.name ?? "",
        assetClass: inst?.assetClass ?? "equity",
        weight,
        value: h.marketValueDisplay!,
        quantity: h.quantity ?? null,
        unit: inst?.unit ?? null,
        price: h.price ?? null,
        priceCurrency: h.currency ?? null,
        cash: false,
        shade: shadeOf(h),
      });
    }
    if (d.cashCounted) {
      for (const [ccy, amount] of Object.entries(d.cashDisplay).sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      )) {
        const weight = positiveWeight(amount);
        if (weight === null) continue;
        positions.push({
          id: `${d.portfolioId}:cash:${ccy}`,
          portfolioId: d.portfolioId,
          instrumentId: null,
          ticker: "",
          name: ccy,
          assetClass: "cash",
          weight,
          value: amount,
          quantity: null,
          unit: null,
          price: null,
          priceCurrency: null,
          cash: true,
          shade: { cash: true },
        });
      }
    }
  }
  const codePortfolios = codeBase.map((p) => ({
    ...p,
    accountHolder: p.accountHolderId ? (holderName.get(p.accountHolderId) ?? null) : null,
  }));
  return { currency: netWorth.displayCurrency, depots, positions, codePortfolios, omitted };
}

/** One group on the map, with its cells. */
export interface MapGroup {
  /** `depot:<id>`, `person:<id|none>` or `type:<assetClass>`. */
  id: string;
  /** What the group is: a depot id, a holder id (null: no owner), or an asset class. */
  key: string | null;
  kind: MapView;
  total: number;
  positions: MapPosition[];
}

/**
 * Groups the cells for a view. Groups and cells come out largest first (ties by id), the order
 * the layout uses; empty groups are left out.
 */
export function groupPositions(data: MapData, view: MapView): MapGroup[] {
  const depotById = new Map(data.depots.map((d) => [d.id, d]));
  const keyOf = (p: MapPosition): string | null => {
    if (view === "depot") return p.portfolioId;
    if (view === "type") return p.assetClass;
    return depotById.get(p.portfolioId)?.accountHolderId ?? null;
  };
  const groups = new Map<string, MapGroup>();
  for (const p of data.positions) {
    const key = keyOf(p);
    const id = `${view}:${key ?? "none"}`;
    let g = groups.get(id);
    if (!g) {
      g = { id, key, kind: view, total: 0, positions: [] };
      groups.set(id, g);
    }
    g.positions.push(p);
    g.total += p.weight;
  }
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const out = [...groups.values()];
  for (const g of out) g.positions.sort((a, b) => b.weight - a.weight || cmp(a.id, b.id));
  return out.sort((a, b) => b.total - a.total || cmp(a.id, b.id));
}
