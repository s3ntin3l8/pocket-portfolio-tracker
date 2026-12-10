import type { Instrument, InstrumentSearchResult } from "@portfolio/api-client";

/** A depot that holds an instrument, as the search's "In your depots" group names it. */
export interface HoldingDepot {
  id: string;
  name: string;
}

/** Which depots hold each saved instrument (quantity ≠ 0), keyed by instrument id. */
export type HeldIn = ReadonlyMap<string, readonly HoldingDepot[]>;

/** One row of the instrument search, in the order the list shows it. */
export type SearchRow =
  | { kind: "held"; key: string; instrument: Instrument; depots: readonly HoldingDepot[] }
  | { kind: "saved"; key: string; instrument: Instrument }
  | { kind: "discovered"; key: string; match: InstrumentSearchResult };

type Listing = { symbol: string; market: string; currency: string; isin?: string | null };
const norm = (v: string | null | undefined) => (v ?? "").trim().toUpperCase();
/** The listing without its ISIN: symbol, market and currency. */
const listing = (r: Listing) => [norm(r.symbol), norm(r.market), norm(r.currency)].join("|");
/** What makes two rows look the same to the user: symbol, market, currency and ISIN. */
const sameness = (r: Listing) => `${listing(r)}|${norm(r.isin)}`;

/**
 * The search's two groups (STRUCTURE-add §B4). "In your depots": saved matches held in any of
 * the user's depots, those the current depot holds first (each keeps its search order), each
 * with the depots that hold it, the current one first. "From market data": every other saved
 * match, then what the providers found. A row identical to an earlier one (same symbol, market,
 * currency and ISIN, e.g. one listing from two providers) is dropped, so the first one stays.
 * A provider's copy of a saved instrument goes too when either of them has no ISIN: a saved
 * instrument is unique per market and symbol, and many carry none.
 */
export function groupSearchRows({
  results,
  discovered,
  heldIn,
  portfolioId,
}: {
  results: readonly Instrument[];
  discovered: readonly InstrumentSearchResult[];
  heldIn: HeldIn;
  portfolioId: string;
}): { held: SearchRow[]; market: SearchRow[] } {
  const seen = new Set<string>();
  // Saved listings by symbol, market and currency, with their ISINs ("" for none).
  const savedIsins = new Map<string, Set<string>>();
  for (const i of results) {
    const isins = savedIsins.get(listing(i)) ?? new Set<string>();
    savedIsins.set(listing(i), isins.add(norm(i.isin)));
  }
  const copiesSaved = (m: InstrumentSearchResult) => {
    const isins = savedIsins.get(listing(m));
    return Boolean(isins && (norm(m.isin) === "" || isins.has("") || isins.has(norm(m.isin))));
  };
  const fresh = (r: Listing) => {
    const key = sameness(r);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };

  const depotsOf = (id: string) => {
    const depots = heldIn.get(id) ?? [];
    return [...depots].sort((a, b) => Number(b.id === portfolioId) - Number(a.id === portfolioId));
  };
  const heldInstruments = results
    .filter((i) => (heldIn.get(i.id)?.length ?? 0) > 0)
    .map((instrument, order) => ({ instrument, depots: depotsOf(instrument.id), order }))
    .sort(
      (a, b) =>
        Number(b.depots[0]?.id === portfolioId) - Number(a.depots[0]?.id === portfolioId) ||
        a.order - b.order,
    );

  const held: SearchRow[] = [];
  for (const { instrument, depots } of heldInstruments)
    if (fresh(instrument)) held.push({ kind: "held", key: instrument.id, instrument, depots });

  const market: SearchRow[] = [];
  for (const instrument of results)
    if (!heldIn.get(instrument.id)?.length && fresh(instrument))
      market.push({ kind: "saved", key: instrument.id, instrument });
  for (const match of discovered)
    if (!copiesSaved(match) && fresh(match))
      market.push({
        kind: "discovered",
        key: `${match.market}:${match.symbol}:${match.source}:${match.currency}:${match.isin ?? ""}`,
        match,
      });
  return { held, market };
}
