import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** A bento box's outline while its section streams in: the heading line, then a body block. */
export function InstrumentCardSkeleton({
  height = "h-40",
  className,
}: {
  height?: string;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "grid content-start gap-3 rounded-box bg-card p-3.5 tab:p-[1.125rem]",
        className,
      )}
    >
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className={cn(height, "w-full")} />
    </div>
  );
}

/** The position box's body while it streams (the identity row above it is already there). */
export function InstrumentPositionSkeleton() {
  return (
    <div aria-hidden className="grid gap-3">
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-5 w-1/2" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}

export function InstrumentTransactionsSkeleton({ className }: { className?: string }) {
  return <InstrumentCardSkeleton height="h-64" className={className} />;
}
