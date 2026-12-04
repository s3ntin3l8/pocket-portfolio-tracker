import { Skeleton } from "@/components/ui/skeleton";
import { HoldingsMapSkeleton } from "@/components/holdings-map/map-skeleton";
import { BENTO_CONTAINER, BENTO_GRID, bentoPlacement } from "@/lib/holdings-bento-layout";
import { holdingsScopeLayout } from "@/lib/holdings-scope-layout";
import { getScopeSelection } from "@/lib/server-api/_shared";
import { cn } from "@/lib/utils";

/**
 * The bento's boxes, empty, in their places for the scope being loaded (read from the URL or the
 * `pf` cookie, no data needed). The same layout decision as the page (`holdingsScopeLayout`)
 * without counts: the household has the ranked panel and People, one person the ranked panel,
 * one depot its positions panel. The map has its final box size; the other boxes take the
 * height of their usual content, and on the desktop grid their rows follow the map's.
 */
export default async function Loading() {
  const scope = await getScopeSelection();
  // Without counts, a household reserves the People box (and the needs-attention box's shorter
  // span beside it): a household of one person drops both once the page loads, as the share lists
  // below may differ from the usual two. Only the map's box is exact.
  const layout = holdingsScopeLayout({ scope: scope.kind });
  const place = bentoPlacement({
    ranked: layout.rightPanel !== null,
    people: layout.people,
    // How many share lists the data yields is not known yet; the skeleton shows the usual two.
    shareLists: 2,
  });
  const box = "flex flex-col gap-3 rounded-box bg-card p-3.5 tab:p-[1.125rem]";
  // A box heading (`text-body-sm` line, a <div>: Skeleton is a <div>, invalid in a <p>) and `n`
  // rows of the given height.
  const rows = (n: number, row: string) => (
    <>
      <div className="text-body-sm">
        <Skeleton className="inline-block h-3 w-1/3 align-middle" />
      </div>
      {Array.from({ length: n }).map((_, i) => (
        <Skeleton key={i} className={cn("w-full", row)} />
      ))}
    </>
  );
  return (
    <div className="space-y-3" aria-busy="true">
      <Skeleton className="h-7 w-1/3" />
      <div className={BENTO_CONTAINER}>
        <div className={BENTO_GRID}>
          <div className={cn(box, place.total)}>
            {rows(1, "h-12")}
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
          </div>
          <div className={cn(box, place.attention)}>{rows(2, "h-hit")}</div>
          <div className={place.map}>
            <HoldingsMapSkeleton grouped={layout.mapViews.length > 1} />
          </div>
          {layout.rightPanel !== null && (
            <div className={cn(box, place.ranked)}>{rows(5, "h-16")}</div>
          )}
          <div className={cn(box, place.history)}>{rows(1, "h-64")}</div>
          {layout.people && <div className={cn(box, place.people)}>{rows(2, "h-16")}</div>}
          {place.shareLists.map((c, i) => (
            <div key={i} className={cn(box, c)}>
              {rows(3, "h-7")}
            </div>
          ))}
          <div className={cn(box, place.positions)}>{rows(8, "h-16")}</div>
        </div>
      </div>
    </div>
  );
}
