import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import {
  HubBoxSkeleton,
  HubGrid,
  LedgerSkeleton,
} from "@/components/reports/overview/hub-skeleton";

export default async function Loading() {
  const t = await getTranslations("Reports");
  return (
    <ReportFrame title={t("title")}>
      <HubGrid label={t("title")}>
        {Array.from({ length: 6 }).map((_, i) => (
          <HubBoxSkeleton key={i} />
        ))}
      </HubGrid>
      <LedgerSkeleton />
    </ReportFrame>
  );
}
