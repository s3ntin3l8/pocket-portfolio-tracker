import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** A box's shape while it loads: a heading and `rows` lines. */
function BoxSkeleton({ rows, side = false }: { rows: number; side?: boolean }) {
  return (
    <div
      className={cn(
        "grid content-start gap-3 rounded-box p-3.5 tab:p-[1.125rem]",
        side ? "shadow-[inset_0_0_0_1px_var(--line)]" : "bg-card",
      )}
    >
      <Skeleton className="h-4 w-1/2" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/** The tax-return figures while they load: the lines of Anlage KAP beside the side column. */
export default async function Loading() {
  const t = await getTranslations("TaxReturn");
  return (
    <ReportFrame
      title={t("title")}
      subtitle={t("subtitle")}
      controls={<Skeleton className="h-hit w-24 rounded-pill" />}
    >
      <SettingsColumns
        sideTwoUp
        main={
          <>
            <BoxSkeleton rows={9} />
            <Skeleton className="mt-3 h-5 w-64" />
            <BoxSkeleton rows={4} />
          </>
        }
        side={
          <>
            <BoxSkeleton rows={2} side />
            <BoxSkeleton rows={5} side />
          </>
        }
      />
    </ReportFrame>
  );
}
