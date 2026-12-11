import { depotCode, type DepotCode, type DepotCodePortfolio } from "@/lib/holdings-map/depot-code";

/** What a tax table prints before a cash income row: the paying depot's code and its name. */
export interface TaxDepotRef {
  name: string;
  code: DepotCode;
}

/** Portfolio id → name and depot code, coded over `all` portfolios so a depot has the same
 *  code on the Tax page as everywhere else. Plain data, so it can cross to a client table. */
export function taxDepotRefs(
  all: readonly (DepotCodePortfolio & { name: string })[],
): Record<string, TaxDepotRef> {
  return Object.fromEntries(all.map((p) => [p.id, { name: p.name, code: depotCode(p, all) }]));
}
