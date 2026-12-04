import { Skeleton } from "@/components/ui/skeleton";
import { ReportCardSkeleton } from "@/components/reports/report-card-skeleton";
import { ReportsBox } from "@/components/reports/report-card";

export default function Loading() {
  return (
    <div className="space-y-3" aria-hidden>
      <Skeleton className="h-8 w-40" />
      <ReportsBox label="">
        {Array.from({ length: 6 }).map((_, i) => (
          <ReportCardSkeleton key={i} />
        ))}
      </ReportsBox>
    </div>
  );
}
