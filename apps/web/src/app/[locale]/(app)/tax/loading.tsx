import { Skeleton } from "@/components/ui/skeleton";
import { TAX_CONTAINER, TAX_GRID, taxDePlacement } from "@/lib/tax-bento-layout";
import { cn } from "@/lib/utils";

/** The Tax page's shape while it loads: the header, then the German-regime bento. */
export default function Loading() {
  const place = taxDePlacement({ distribution: true, forecast: true, carryForward: true });
  const box = (className: string, rows: number, key: string) => (
    <div
      key={key}
      className={cn(
        "grid content-start gap-3 rounded-box bg-card p-3.5 tab:p-[1.125rem]",
        className,
      )}
    >
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-10 w-2/3" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="mb-6 flex items-center gap-3">
        <Skeleton className="size-hit rounded-pill" />
        <div className="flex-1 space-y-1">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-56" />
        </div>
        <Skeleton className="h-hit w-24 rounded-pill" />
      </div>
      <div className={TAX_CONTAINER}>
        <div className={TAX_GRID}>
          {box(place.hero, 4, "hero")}
          {box(place.coverage, 4, "coverage")}
          {box(place.distribution, 3, "distribution")}
          {box(place.vorab, 2, "vorab")}
          {box(place.forecast, 2, "forecast")}
          {box(place.carryForward, 2, "carry")}
          {box(place.harvest, 3, "harvest")}
          {box(place.disposals, 4, "disposals")}
          {box(place.income, 4, "income")}
        </div>
      </div>
    </div>
  );
}
