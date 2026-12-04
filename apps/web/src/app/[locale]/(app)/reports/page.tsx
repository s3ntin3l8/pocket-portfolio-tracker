import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/page-header";
import { ReportCardSkeleton } from "@/components/reports/report-card-skeleton";
import { ReportsBox } from "@/components/reports/report-card";
import {
  IncomeCard,
  TradesCard,
  SavingsCard,
  TaxCard,
  GoldCard,
  DocumentsCard,
} from "@/components/reports/reports-cards";
import { ReportsStatus } from "@/components/reports/reports-status";
import { startReportsLoads } from "@/components/reports/reports-data";

/**
 * Reports hub: one box with a row per report (no sketch; a statement list rather than a row of
 * identical cards, DESIGN.md). The heading paints immediately; every row is its own async server component
 * behind its own `<Suspense>`, so a slow endpoint (tax, trades) no longer holds back the
 * rest. All loaders are started up-front (request-cached, see reports-data) so the cards
 * overlap rather than waterfall. A card with no data renders nothing once it resolves.
 *
 * The cards follow the SELECTED scope, exactly like the neighbouring pages: every loader in
 * `reports-data.ts` resolves the scope itself (`getSelectedPortfolioId()` → the portfolio
 * endpoint, `resolveHolderScope()` → the holder endpoint, neither → the all-portfolio one).
 * So the page states no scope of its own — the shell's `PortfolioSwitcher` is the scope
 * control here, and a hard-coded scope line would be false for every scoped page.
 */
export default async function ReportsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Reports");

  startReportsLoads();

  const card = (node: React.ReactNode) => (
    <Suspense fallback={<ReportCardSkeleton />}>{node}</Suspense>
  );

  return (
    <div className="space-y-3">
      <PageHeader title={t("title")} />

      <Suspense fallback={null}>
        <ReportsStatus />
      </Suspense>

      <ReportsBox label={t("title")}>
        {card(<IncomeCard locale={locale} />)}
        {card(<TradesCard locale={locale} />)}
        {card(<SavingsCard locale={locale} />)}
        {card(<TaxCard locale={locale} />)}
        {card(<GoldCard locale={locale} />)}
        {card(<DocumentsCard />)}
      </ReportsBox>
    </div>
  );
}
