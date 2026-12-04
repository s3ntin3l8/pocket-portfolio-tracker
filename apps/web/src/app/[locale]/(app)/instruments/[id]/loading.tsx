import { InstrumentLogoPlaceholder } from "@/components/instrument/instrument-logo-placeholder";
import {
  InstrumentCardSkeleton,
  InstrumentPositionSkeleton,
  InstrumentTransactionsSkeleton,
} from "@/components/instrument/instrument-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import {
  INSTRUMENT_CONTAINER,
  INSTRUMENT_GRID,
  INSTRUMENT_PLACE,
} from "@/lib/instrument-bento-layout";

/** The instrument page's bento in outline, box for box (see `instrument-bento-layout.ts`). */
export default function Loading() {
  return (
    <div className={INSTRUMENT_CONTAINER}>
      <div className={INSTRUMENT_GRID}>
        <div
          className={`${INSTRUMENT_PLACE.position} grid content-start gap-3 rounded-box bg-card p-3.5 tab:p-[1.125rem]`}
        >
          <div className="flex items-center gap-3">
            <Skeleton className="size-hit shrink-0 rounded-pill" />
            <InstrumentLogoPlaceholder />
            <div className="grid min-w-0 flex-1 gap-1.5">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-4 w-48" />
            </div>
          </div>
          <InstrumentPositionSkeleton />
        </div>
        <InstrumentCardSkeleton height="h-72" className={INSTRUMENT_PLACE.price} />
        <div className={INSTRUMENT_PLACE.strip}>
          <InstrumentCardSkeleton height="h-48" />
          <InstrumentCardSkeleton height="h-48" />
          <InstrumentCardSkeleton height="h-48" />
        </div>
        <InstrumentTransactionsSkeleton className={INSTRUMENT_PLACE.full} />
      </div>
    </div>
  );
}
