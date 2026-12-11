import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import {
  HUB_LAST_BOX_CLASS,
  HubBoxSkeleton,
  HubGrid,
  LedgerSkeleton,
} from "@/components/reports/overview/hub-skeleton";

export default async function Loading() {
  const t = await getTranslations("Reports");
  return (
    <ReportFrame title={t("title")}>
      <HubGrid label={t("title")}>
        {Array.from({ length: 7 }).map((_, i) => (
          // Seven reports; the last (Tax reports) spans its row, as on the page.
          <HubBoxSkeleton key={i} className={i === 6 ? HUB_LAST_BOX_CLASS : undefined} />
        ))}
      </HubGrid>
      <LedgerSkeleton />
    </ReportFrame>
  );
}
