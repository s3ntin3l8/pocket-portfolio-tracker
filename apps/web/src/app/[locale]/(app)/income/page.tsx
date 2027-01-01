import { getTranslations, setRequestLocale } from "next-intl/server";
import { Coins } from "lucide-react";
import { DataState } from "@/components/data-state";
import { EmptyState } from "@/components/empty-state";
import { incomeStatsOnce } from "@/components/income/income-data";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import {
  IncomeExportAction,
  IncomeReportView,
  type IncomeDepot,
} from "@/components/reports/income/income-report";
import { retryAfterOf } from "@/lib/data-status";
import { todayKey } from "@/lib/reports/income";
import { listPortfoliosCached } from "@/lib/server-api/_shared";

/**
 * The Income report (STRUCTURE-reports round 8). `/income` carries every figure; the portfolio
 * list names the depot a payment was paid into (without it a payment shows no depot).
 */
export default async function IncomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Income");
  const te = await getTranslations("Empty");

  const [result, portfolios] = await Promise.all([
    incomeStatsOnce(),
    listPortfoliosCached().catch(() => []),
  ]);

  if (result.status !== "ok") {
    return (
      <ReportFrame title={t("title")} subtitle={t("subtitle")}>
        <DataState
          status={result.status}
          retryAfter={retryAfterOf(result)}
          icon={Coins}
          empty={{ title: te("noPortfolioTitle"), description: te("noPortfolioBody") }}
        />
      </ReportFrame>
    );
  }

  const s = result.data;
  // Cash interest counts too: an interest-only scope must reach the page (its side column
  // shows the interest box), not the "nothing recorded yet" empty state.
  const hasIncome =
    s.events.length > 0 ||
    s.yields.length > 0 ||
    s.upcoming.length > 0 ||
    Number(s.interest?.lifetime ?? 0) > 0;

  if (!hasIncome) {
    return (
      <ReportFrame title={t("title")} subtitle={t("subtitle")}>
        <EmptyState
          headingLevel={2}
          icon={Coins}
          title={t("emptyTitle")}
          description={t("emptyBody")}
        />
      </ReportFrame>
    );
  }

  // Years with income that are not in the first events window: collapsed headers in the
  // timeline that load on demand.
  const eventYears = new Set(s.events.map((e) => e.date.slice(0, 4)));
  const olderYears = s.byYear
    .map((y) => String(y.year))
    .filter((y) => !eventYears.has(y))
    .sort((a, b) => Number(b) - Number(a));
  const depots: IncomeDepot[] = portfolios.map((p) => ({
    id: p.id,
    name: p.name,
    accountHolderId: p.accountHolderId ?? null,
    country: p.country ?? null,
  }));

  return (
    <ReportFrame
      title={t("title")}
      subtitle={t("subtitle")}
      actions={<IncomeExportAction stats={s} />}
    >
      <IncomeReportView
        stats={s}
        depots={depots}
        olderYears={olderYears}
        today={todayKey()}
        scope={result.scope}
      />
    </ReportFrame>
  );
}
