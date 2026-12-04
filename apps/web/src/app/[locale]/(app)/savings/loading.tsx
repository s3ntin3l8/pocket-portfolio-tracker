import { Skeleton } from "@/components/ui/skeleton";
import { IncomeCardSkeleton, IncomeStatsSkeleton } from "@/components/income/income-skeletons";

/** Same footprints as the Savings boxes: chart, plans + forecast, and the one headline box. */
export default function Loading() {
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <Skeleton className="h-7 w-1/3" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <div className="grid grid-cols-1 gap-3 @xl:grid-cols-[1fr_320px] @xl:items-start">
        <div className="space-y-3">
          <IncomeCardSkeleton height="h-64" />
          <div className="grid gap-3 lg:grid-cols-2">
            <IncomeCardSkeleton />
            <IncomeCardSkeleton />
          </div>
        </div>
        <IncomeStatsSkeleton />
      </div>
    </div>
  );
}
