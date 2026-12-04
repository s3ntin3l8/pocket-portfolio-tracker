import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the page: header, the total box beside the holdings box, then the plan boxes. */
export default function Loading() {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Skeleton className="size-hit rounded-pill" />
        <div className="space-y-1">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-4 w-64" />
        </div>
      </div>
      <div className="grid gap-3 @3xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <Card>
          <div className="space-y-3 p-3.5 tab:p-[1.125rem]">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-10 w-3/4" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
          </div>
        </Card>
        <Card>
          <div className="space-y-3 p-3.5 tab:p-[1.125rem]">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        </Card>
      </div>
      <div className="grid gap-3 @3xl:grid-cols-2">
        {[0, 1].map((i) => (
          <Card key={i}>
            <div className="space-y-3 p-3.5 tab:p-[1.125rem]">
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-2 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
