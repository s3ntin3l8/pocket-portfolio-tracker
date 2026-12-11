import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { IncomeCardSkeleton } from "@/components/income/income-skeletons";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";

/** Same footprints as the Savings report: strip, chart, side boxes, plans. */
export default async function Loading() {
  const t = await getTranslations("Savings");
  return (
    <ReportFrame title={t("title")} subtitle={t("subtitle")}>
      <IncomeCardSkeleton height="h-28" />
      <SettingsColumns
        interleave
        main={
          <>
            <div className="max-desk:order-1">
              <IncomeCardSkeleton height="h-84" />
            </div>
            <div className="grid gap-3 tab:grid-cols-2 max-desk:order-3">
              <IncomeCardSkeleton />
              <IncomeCardSkeleton />
            </div>
          </>
        }
        side={
          <>
            <div className="max-desk:order-2">
              <IncomeCardSkeleton height="h-96" />
            </div>
            <div className="max-desk:order-4">
              <IncomeCardSkeleton />
            </div>
          </>
        }
      />
      <IncomeCardSkeleton />
    </ReportFrame>
  );
}
