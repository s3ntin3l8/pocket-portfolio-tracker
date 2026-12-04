import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** The padding of a `BentoBox`, so a skeleton holds the same footprint as the box it stands in for. */
export const BOX_SKELETON_PAD = "space-y-3 p-3.5 tab:p-[1.125rem]";

/** Suspense fallbacks for the streamed Income sections (same footprints as loading.tsx). */
export function IncomeCardSkeleton({ height = "h-48" }: { height?: string }) {
  return (
    <Card>
      <div className={BOX_SKELETON_PAD} aria-hidden>
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className={`${height} w-full`} />
      </div>
    </Card>
  );
}

/** The rail's headline box: heading, the large figure, then a few rows. */
export function IncomeStatsSkeleton() {
  return (
    <Card>
      <div className={BOX_SKELETON_PAD} aria-hidden>
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-10 w-2/3" />
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="ml-auto h-4 w-1/4" />
          </div>
        ))}
      </div>
    </Card>
  );
}
