/**
 * The depot code (DESIGN.md "Depot code", "The Blocks Only Rule"): three small blocks before a
 * depot's name, read left to right as owner, country, depot. Depots of the same owner share
 * the first block, depots in the same country share the second, and the third tells that
 * owner's depots in that country apart. Pure; `components/depot-code.tsx` renders it.
 *
 * Every assignment is made on a copy sorted by portfolio id (plain `<`, not locale order), so
 * the same set of portfolios gives the same code whatever order the array arrives in.
 */

/** A block colour: a `--code-*` token, or `ink` (the theme's foreground). */
export type DepotCodeToken =
  "ink" | "code-yellow" | "code-blue" | "code-red" | "code-green" | "code-orange" | "code-grey";

/** The three blocks of one depot's code. */
export interface DepotCode {
  owner: DepotCodeToken;
  country: DepotCodeToken;
  depot: DepotCodeToken;
}

/** The portfolio fields the code reads. */
export interface DepotCodePortfolio {
  id: string;
  accountHolderId: string | null;
  country: string | null;
}

/** Owner blocks by the holder's position among holders sorted by id; cycles after six. */
export const OWNER_TOKENS: readonly DepotCodeToken[] = [
  "code-yellow",
  "code-blue",
  "code-orange",
  "code-grey",
  "code-green",
  "code-red",
];
/** Country blocks in order of first appearance; cycles after four. */
export const COUNTRY_TOKENS: readonly DepotCodeToken[] = [
  "ink",
  "code-red",
  "code-blue",
  "code-orange",
];
/** Depot blocks by index among the same owner's depots in the same country; cycles after three. */
export const DEPOT_TOKENS: readonly DepotCodeToken[] = ["code-green", "code-orange", "code-grey"];

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byId = <T extends { id: string }>(list: readonly T[]) =>
  [...list].sort((a, b) => cmp(a.id, b.id));
const pick = (tokens: readonly DepotCodeToken[], i: number) => tokens[i % tokens.length]!;

/** One legend entry: an owner (holder id) or a country (code), with its block. */
export interface DepotCodeLegendEntry {
  /** The holder id or country code; null for "no holder" / "no country". */
  key: string | null;
  token: DepotCodeToken;
}

/** The owner and country entries of the legend, in block order. */
export interface DepotCodeLegendData {
  owners: DepotCodeLegendEntry[];
  countries: DepotCodeLegendEntry[];
}

/**
 * The owner and country blocks for a set of portfolios: the one ordering {@link depotCode} and
 * the legend both use. Owners are the distinct holder ids sorted by id; countries are in the
 * order first seen walking the portfolios by id. A null holder and a null country each count as
 * one more value, placed after every known one.
 */
export function depotCodeLegend(all: readonly DepotCodePortfolio[]): DepotCodeLegendData {
  const sorted = byId(all);
  const holders = [...new Set(sorted.map((p) => p.accountHolderId))];
  const owners = [
    ...holders.filter((h): h is string => h !== null).sort(cmp),
    ...(holders.includes(null) ? [null] : []),
  ];
  const seen = [...new Set(sorted.map((p) => p.country))];
  const countries = [
    ...seen.filter((c): c is string => c !== null),
    ...(seen.includes(null) ? [null] : []),
  ];
  return {
    owners: owners.map((key, i) => ({ key, token: pick(OWNER_TOKENS, i) })),
    countries: countries.map((key, i) => ({ key, token: pick(COUNTRY_TOKENS, i) })),
  };
}

/**
 * The three blocks of `portfolio`'s code among `allPortfolios` (which should include it; if it
 * does not, it is counted as one of them). When the list's entry with the same id differs (a
 * stale list), `portfolio` replaces it, so its own owner and country always have a block.
 */
export function depotCode(
  portfolio: DepotCodePortfolio,
  allPortfolios: readonly DepotCodePortfolio[],
): DepotCode {
  const all = [...allPortfolios.filter((p) => p.id !== portfolio.id), portfolio];
  const legend = depotCodeLegend(all);
  const owner = legend.owners.find((o) => o.key === portfolio.accountHolderId)!.token;
  const country = legend.countries.find((c) => c.key === portfolio.country)!.token;
  const siblings = byId(all).filter(
    (p) => p.accountHolderId === portfolio.accountHolderId && p.country === portfolio.country,
  );
  const index = siblings.findIndex((p) => p.id === portfolio.id);
  return { owner, country, depot: pick(DEPOT_TOKENS, index) };
}

/** The portfolio fields a depot code needs; present on the full portfolio list. */
export type CodedPortfolio = { id: string } & Partial<Omit<DepotCodePortfolio, "id">>;

/**
 * Depot codes by portfolio id, assigned over the FULL portfolio list so a depot keeps its code
 * whatever the scope. Empty when the list lacks the code fields (an embed that passes only
 * pickable portfolios), so callers fall back to the bare name.
 */
export function depotCodesById(portfolios: readonly CodedPortfolio[]): Map<string, DepotCode> {
  const coded = portfolios.filter(
    (p): p is DepotCodePortfolio => p.accountHolderId !== undefined && p.country !== undefined,
  );
  const out = new Map<string, DepotCode>();
  if (coded.length !== portfolios.length) return out;
  for (const p of coded) out.set(p.id, depotCode(p, coded));
  return out;
}
