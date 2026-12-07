import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** The last box (Tax reports) spans its row from 760px, in the page and its loading state. */
export const HUB_LAST_BOX_CLASS = "tab:col-span-2 desk:col-span-3";

/** The overview's report boxes: three across from 1200px, two from 760px, one on phones (an
 *  auto-flow grid, so a new report adds a box; the last box spans its row). */
export function HubGrid({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section
      aria-label={label}
      data-slot="hub-grid"
      className="grid min-w-0 items-stretch gap-3 tab:grid-cols-2 desk:grid-cols-3"
    >
      {children}
    </section>
  );
}

/** A report box's footprint while it loads (the Suspense fallback and loading.tsx). */
export function HubBoxSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "grid content-start gap-3 rounded-box bg-card p-3.5 tab:p-[1.125rem]",
        className,
      )}
    >
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="size-hit rounded-pill" />
      </div>
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-2 w-full" />
      <Skeleton className="hidden h-16 w-full tab:block" />
    </div>
  );
}

/** The year ledger's footprint while it loads. */
export function LedgerSkeleton() {
  return (
    <div aria-hidden className="grid gap-3 rounded-box bg-card p-3.5 tab:p-[1.125rem]">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-4 w-3/4" />
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}
