import { Gem } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DataState } from "@/components/data-state";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { GoldExportAction, GoldReportView } from "@/components/reports/gold/gold-report";
import { retryAfterOf } from "@/lib/data-status";
import { loadGoldReport } from "@/lib/server-api";

export default async function GoldReportPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("GoldReport");

  const result = await loadGoldReport();
  const hasData =
    result.status === "ok" && (result.data.holdings.length > 0 || result.data.plans.length > 0);

  return (
    <ReportFrame
      title={t("title")}
      subtitle={t("subtitle")}
      actions={
        hasData && result.status === "ok" ? <GoldExportAction data={result.data} /> : undefined
      }
    >
      {result.status !== "ok" ? (
        <DataState
          status={result.status}
          retryAfter={retryAfterOf(result)}
          icon={Gem}
          empty={{ title: t("emptyTitle"), description: t("emptyBody") }}
        />
      ) : !hasData ? (
        <DataState
          status="empty"
          icon={Gem}
          empty={{ title: t("emptyTitle"), description: t("emptyBody") }}
        />
      ) : (
        <GoldReportView data={result.data} />
      )}
    </ReportFrame>
  );
}
