import { Skeleton } from "@/components/ui/skeleton";

/** Settings placeholder: the title, the pill row (from 760px), a lead box and the side column. */
export default function Loading() {
  return (
    <div className="grid gap-3" aria-hidden>
      <Skeleton className="h-7 w-40" />
      <div className="hidden gap-2 tab:flex">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-11 w-32 rounded-pill" />
        ))}
      </div>
      <div className="grid items-start gap-3 tab:grid-cols-[minmax(0,1fr)_18rem] desk:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid gap-3 rounded-box bg-card p-3.5 tab:p-[1.125rem]">
          <Skeleton className="h-6 w-1/4" />
          <Skeleton className="h-20 w-full rounded-box" />
          <Skeleton className="h-20 w-full rounded-box" />
          <Skeleton className="h-11 w-full rounded-pill" />
        </div>
        <div className="hidden gap-3 tab:grid">
          <Skeleton className="h-32 w-full rounded-box" />
          <Skeleton className="h-48 w-full rounded-box" />
        </div>
      </div>
    </div>
  );
}
