import { HoldingsMap } from "@/components/holdings-map/holdings-map";
import { buildMapData } from "@/components/holdings-map/model";
import type { HoldingsScopeLayout } from "@/lib/holdings-scope-layout";
import { loadAccountHolders, loadNetWorth, loadPreferences } from "@/lib/server-api";
import { getSelectedPortfolioId, listPortfoliosCached } from "@/lib/server-api/_shared";

/**
 * Where the holdings map goes on the Holdings page. A server component that reads what the page
 * already loads (`/networth` for the page's scope and cost basis, the account holders, the
 * portfolio list; all request-cached, so nothing is fetched twice) and renders the client map.
 *
 * `costBasis` is the page's cost-basis mode; without it the saved preference is read (the same
 * value the page resolves). Renders nothing when the net worth could not be loaded: the page
 * shows that state itself.
 */
export async function HoldingsMapSlot({
  costBasis,
  layout,
}: {
  costBasis?: "purchase_price" | "total_paid";
  /** The scope's map decisions (`holdingsScopeLayout`); without them, the household's. */
  layout?: Pick<HoldingsScopeLayout, "mapViews" | "slimMap" | "depotCodes">;
} = {}) {
  const basis = costBasis ?? (await loadPreferences())?.costBasisMode ?? "purchase_price";
  const [netWorth, holders, portfolios, selectedId] = await Promise.all([
    loadNetWorth(basis),
    loadAccountHolders(),
    listPortfoliosCached().catch(() => []),
    getSelectedPortfolioId(),
  ]);
  if (netWorth.status !== "ok") return null;
  const selected = portfolios.find((p) => p.id === selectedId) ?? null;
  const data = buildMapData(netWorth.data, holders, portfolios, selected);
  if (data.positions.length === 0) return null;
  // Keyed on the depots in scope: a scope change (a search-param navigation keeps this mounted)
  // starts the map afresh instead of keeping a zoom or pin from the previous scope.
  return (
    <HoldingsMap
      key={data.depots.map((d) => d.id).join(",")}
      data={data}
      views={layout?.mapViews}
      slim={layout?.slimMap}
      depotCodes={layout?.depotCodes}
    />
  );
}
