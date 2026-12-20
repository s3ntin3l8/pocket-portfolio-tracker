import { Skeleton } from "@/components/ui/skeleton";

/** Batch-review placeholder: the header, then one box per file. */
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
      <Skeleton className="h-6 w-1/4" />
      <div className="space-y-3 rounded-box bg-card p-[1.15rem]">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-5 w-full" />
        ))}
      </div>
    </div>
  );
}
