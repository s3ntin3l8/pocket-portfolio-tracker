import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { IncomeCardSkeleton, IncomeStatsSkeleton } from "@/components/income/income-skeletons";

/** Same footprints as the Savings boxes: chart, plans + forecast, and the one headline box. */
export default async function Loading() {
  const t = await getTranslations("Savings");
  return (
    <ReportFrame title={t("title")} subtitle={t("subtitle")}>
      <div className="grid grid-cols-1 gap-3 @xl:grid-cols-[1fr_320px] @xl:items-start">
        <div className="space-y-3">
          <IncomeCardSkeleton height="h-64" />
          <div className="grid gap-3 lg:grid-cols-2">
            <IncomeCardSkeleton />
            <IncomeCardSkeleton />
          </div>
        </div>
        <IncomeStatsSkeleton />
      </div>
    </ReportFrame>
  );
}
