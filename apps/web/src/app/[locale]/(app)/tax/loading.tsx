import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** A box's shape while it loads: a label, a figure and `rows` lines. */
function BoxSkeleton({
  rows,
  side = false,
  className,
}: {
  rows: number;
  side?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid content-start gap-3 rounded-box p-3.5 tab:p-[1.125rem]",
        side ? "shadow-[inset_0_0_0_1px_var(--line)]" : "bg-card",
        className,
      )}
    >
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-10 w-2/3" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );
}

/** The Tax report's shape while it loads: the lead box and tier 2 beside the side column. */
export default async function Loading() {
  const t = await getTranslations("Tax");
  return (
    <ReportFrame title={t("title")} controls={<Skeleton className="h-hit w-24 rounded-pill" />}>
      <SettingsColumns
        sideTwoUp
        main={
          <>
            <BoxSkeleton rows={5} />
            <Skeleton className="mt-3 h-5 w-64" />
            <div className="grid gap-3 tab:grid-cols-2">
              <BoxSkeleton rows={3} />
              <BoxSkeleton rows={3} />
            </div>
          </>
        }
        side={
          <>
            <BoxSkeleton rows={3} side />
            <BoxSkeleton rows={1} side />
          </>
        }
      />
    </ReportFrame>
  );
}
