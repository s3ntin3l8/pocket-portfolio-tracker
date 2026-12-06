import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { ReportCardSkeleton } from "@/components/reports/report-card-skeleton";
import { ReportsBox } from "@/components/reports/report-card";

export default async function Loading() {
  const t = await getTranslations("Reports");
  return (
    <ReportFrame title={t("title")}>
      <ReportsBox label="">
        {Array.from({ length: 6 }).map((_, i) => (
          <ReportCardSkeleton key={i} />
        ))}
      </ReportsBox>
    </ReportFrame>
  );
}
