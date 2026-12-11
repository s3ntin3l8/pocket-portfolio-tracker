import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { MAP_BOX_FULL, MAP_BOX_SLIM } from "./logic";

/**
 * A placeholder bar inside a line of `text-body-sm`, so the line keeps its real height. A `<div>`,
 * not a `<p>`: `Skeleton` is a `<div>`, which a `<p>` cannot contain (a hydration error).
 */
function Line({ className }: { className: string }) {
  return (
    <div className="text-body-sm">
      <Skeleton className={cn("inline-block h-3 align-middle", className)} />
    </div>
  );
}

/**
 * The holdings map while the page loads: the same box, header, switches, strip and legend rows as
 * {@link HoldingsMap} with its exact box size classes, so nothing moves when the map arrives.
 */
export function HoldingsMapSkeleton({
  slim = false,
  grouped = true,
}: {
  slim?: boolean;
  /** Whether the scope offers a Group switch (more than one grouping). */
  grouped?: boolean;
}) {
  return (
    <div
      aria-hidden
      data-testid="holdings-map-skeleton"
      className="@container/map flex h-full min-w-0 flex-col gap-3 rounded-box bg-card p-3.5 tab:p-[1.125rem]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Line className="w-28" />
          <Line className="w-56" />
        </div>
        <div className="flex w-full gap-2 tab:@[30rem]/map:w-auto">
          {grouped && <Skeleton className="h-hit flex-1 rounded-pill tab:@[30rem]/map:w-64" />}
          <Skeleton className="h-hit flex-1 rounded-pill tab:@[30rem]/map:w-72" />
        </div>
      </div>
      <div className={cn("relative flex flex-col", !slim && "@min-[72rem]/bento:flex-1")}>
        <div
          data-testid="holdings-map-skeleton-box"
          className={cn("relative w-full", slim ? MAP_BOX_SLIM : MAP_BOX_FULL)}
        >
          <Skeleton className="absolute inset-0 rounded-tile" />
        </div>
      </div>
      <Skeleton className="hidden h-18 rounded-strip tab:block" />
      <Line className="w-3/4" />
    </div>
  );
}
