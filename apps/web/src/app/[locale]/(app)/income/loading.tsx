import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  BOX_SKELETON_PAD,
  IncomeCardSkeleton,
  IncomeStatsSkeleton,
} from "@/components/income/income-skeletons";

export default async function Loading() {
  const t = await getTranslations("Income");
  return (
    <ReportFrame title={t("title")} subtitle={t("subtitle")}>
      <div className="grid grid-cols-1 gap-3 @xl:grid-cols-[1fr_320px] @xl:items-start">
        <div className="space-y-3">
          <IncomeCardSkeleton />
          <Card>
            <div className={BOX_SKELETON_PAD}>
              <Skeleton className="h-5 w-1/3" />
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: 28 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 rounded-tile" />
                ))}
              </div>
            </div>
          </Card>
          <div className="grid gap-3 @2xl:grid-cols-2 @2xl:items-start">
            <IncomeCardSkeleton />
            <IncomeCardSkeleton />
          </div>
          <IncomeCardSkeleton height="h-64" />
        </div>
        <IncomeStatsSkeleton />
      </div>
    </ReportFrame>
  );
}
