import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Section content placeholder; the settings layout (rail + nav) stays mounted around it. */
export default function Loading() {
  return (
    <div className="space-y-3" aria-hidden>
      <Skeleton className="mb-4 h-7 w-1/3" />
      {[0, 1, 2].map((i) => (
        <Card key={i}>
          <div className="space-y-3 p-3.5 tab:p-[1.125rem]">
            <Skeleton className="h-5 w-1/4" />
            <Skeleton className="h-11 w-full rounded-pill" />
            <Skeleton className="h-11 w-full rounded-pill" />
          </div>
        </Card>
      ))}
    </div>
  );
}
