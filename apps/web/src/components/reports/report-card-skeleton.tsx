import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder with the footprint of a {@link ReportCard} row — the Suspense fallback for each
 *  report and the rows of the route's loading.tsx. */
export function ReportCardSkeleton() {
  return (
    <li
      aria-hidden
      className="grid gap-x-6 gap-y-3 border-t border-line py-4 first:border-t-0 @[52rem]:grid-cols-[minmax(0,13rem)_minmax(0,15rem)_minmax(0,1fr)_auto] @[52rem]:items-center"
    >
      <div className="flex items-center gap-2">
        <Skeleton className="size-7 shrink-0 rounded-sm" />
        <Skeleton className="h-5 w-24" />
      </div>
      <div className="grid gap-1.5">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-32" />
      </div>
      <div className="grid gap-3">
        <Skeleton className="h-2 w-full" />
        <div className="flex gap-6">
          <Skeleton className="h-10 w-20" />
          <Skeleton className="h-10 w-20" />
        </div>
      </div>
      <Skeleton className="hidden size-5 @[52rem]:block" />
    </li>
  );
}
