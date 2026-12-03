import { Skeleton } from "@/components/ui/skeleton";

/** Activity's loading shape: title, the summary (boxes from 672px, the strip below), the list box. */
export default function Loading() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-7 w-1/3" />
      <div className="space-y-3">
        <div className="hidden gap-3 @2xl:grid @2xl:grid-cols-2 @6xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-box" />
          ))}
        </div>
        <Skeleton className="h-24 rounded-box @2xl:hidden" />
        <div className="space-y-3 rounded-box bg-card p-3.5 @2xl:p-[1.15rem]">
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-hit w-40 rounded-pill" />
            <Skeleton className="h-hit w-28 rounded-pill" />
            <Skeleton className="h-hit flex-1 rounded-pill @2xl:ml-auto @2xl:w-64 @2xl:flex-none" />
          </div>
          <Skeleton className="h-10 rounded-tile" />
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="size-9 rounded-tile" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-1/3" />
              </div>
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
