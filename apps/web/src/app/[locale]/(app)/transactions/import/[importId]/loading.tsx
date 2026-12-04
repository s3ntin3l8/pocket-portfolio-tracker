import { Skeleton } from "@/components/ui/skeleton";

/** Draft-review placeholder: the header, the summary box, then the list box with its rows. */
export default function Loading() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      <div className="mb-1 flex items-center gap-3">
        <Skeleton className="size-hit shrink-0 rounded-pill" />
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-7 w-1/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>
      <div className="grid gap-4 rounded-box bg-card p-[1.15rem] @2xl:grid-cols-2 @6xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1.6fr)_minmax(0,1.2fr)]">
        <div className="space-y-2">
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-10 w-40" />
        </div>
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-6 w-full" />
          ))}
        </div>
        <div className="space-y-2.5 @2xl:col-span-2 @6xl:col-span-1">
          <Skeleton className="h-hit w-full rounded-pill" />
          <Skeleton className="h-hit w-full rounded-pill" />
        </div>
      </div>
      <div className="space-y-3 rounded-box bg-card p-[1.15rem]">
        <Skeleton className="h-hit w-full rounded-pill" />
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 border-t border-line pt-3">
            <Skeleton className="size-5 shrink-0" />
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-5 w-40" />
            <Skeleton className="ml-auto h-5 w-28" />
          </div>
        ))}
      </div>
    </div>
  );
}
