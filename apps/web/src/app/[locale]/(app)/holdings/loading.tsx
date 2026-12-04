import { Skeleton } from "@/components/ui/skeleton";
import { BENTO_CONTAINER, BENTO_GRID, bentoPlacement } from "@/lib/holdings-bento-layout";
import { getScopeSelection } from "@/lib/server-api/_shared";
import { cn } from "@/lib/utils";

/**
 * The bento's boxes, empty, in their places for the scope being loaded (read from the URL or the
 * `pf` cookie, no data needed): the household has the ranked panel and People, one person's scope
 * the ranked panel only, one depot neither. How many share lists the data yields is not known yet;
 * the skeleton shows the usual two.
 */
export default async function Loading() {
  const scope = await getScopeSelection();
  const place = bentoPlacement({
    ranked: scope.kind !== "portfolio",
    people: scope.kind === "all",
    shareLists: 2,
  });
  const box = "rounded-box bg-card p-3.5 tab:p-[1.125rem]";
  const lines = (n: number) => (
    <div className="space-y-3">
      <Skeleton className="h-4 w-1/3" />
      {Array.from({ length: n }).map((_, i) => (
        <Skeleton key={i} className="h-6 w-full" />
      ))}
    </div>
  );
  return (
    <div className="space-y-3">
      <Skeleton className="h-7 w-1/3" />
      <div className={BENTO_CONTAINER}>
        <div className={BENTO_GRID}>
          <div className={cn(box, place.total)}>{lines(3)}</div>
          <div className={cn(box, place.attention)}>{lines(2)}</div>
          <div className={cn(box, place.map, "min-h-96")}>{lines(1)}</div>
          {scope.kind !== "portfolio" && <div className={cn(box, place.ranked)}>{lines(5)}</div>}
          <div className={cn(box, place.history)}>{lines(2)}</div>
          {scope.kind === "all" && <div className={cn(box, place.people)}>{lines(2)}</div>}
          {place.shareLists.map((c, i) => (
            <div key={i} className={cn(box, c)}>
              {lines(3)}
            </div>
          ))}
          <div className={cn(box, place.positions)}>{lines(10)}</div>
        </div>
      </div>
    </div>
  );
}
