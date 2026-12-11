import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { ReportsStatus } from "@/components/reports/reports-status";
import { startReportsLoads } from "@/components/reports/reports-data";
import {
  CostsBox,
  DocumentsBox,
  GoldBox,
  IncomeBox,
  SavingsBox,
  TaxBox,
  TradesBox,
} from "@/components/reports/overview/hub-boxes";
import { HubExport, HubLedger } from "@/components/reports/overview/hub-ledger";
import {
  HUB_LAST_BOX_CLASS,
  HubBoxSkeleton,
  HubGrid,
  LedgerSkeleton,
} from "@/components/reports/overview/hub-skeleton";

/**
 * Reports › Overview (`/reports`, STRUCTURE-reports rounds 6/7): a box per report carrying its
 * real figure (Income, Realized P&L, Costs, Savings, Tax, Gold, Tax reports), then the year
 * ledger "Money by year" (`GET /networth/years`), whose rows open the year sheet (`?year=`).
 *
 * On phones this page is the Reports menu: no pill row, each box is one link to its report, and
 * Export CSV follows the boxes.
 *
 * Every box and the ledger is its own async server component behind its own <Suspense>, so a
 * slow endpoint holds back only its own box. All loaders start up front (request-cached, see
 * reports-data) so they overlap. Everything follows the SELECTED scope (the scope picker states
 * it), so the page claims no scope of its own.
 */
export default async function ReportsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Reports");
  // Today's year, read once on the server so every box and the sheet agree on "this year".
  const currentYear = new Date().getUTCFullYear();

  startReportsLoads();

  const box = (node: React.ReactNode) => <Suspense fallback={<HubBoxSkeleton />}>{node}</Suspense>;
  const props = { locale, currentYear };

  return (
    <ReportFrame
      title={t("title")}
      actions={
        <Suspense fallback={null}>
          <HubExport iconOnly />
        </Suspense>
      }
    >
      <Suspense fallback={null}>
        <ReportsStatus />
      </Suspense>

      <HubGrid label={t("title")}>
        {box(<IncomeBox {...props} />)}
        {box(<TradesBox {...props} />)}
        {box(<CostsBox {...props} />)}
        {box(<SavingsBox {...props} />)}
        {box(<TaxBox {...props} />)}
        {box(<GoldBox {...props} />)}
        <Suspense fallback={<HubBoxSkeleton className={HUB_LAST_BOX_CLASS} />}>
          <DocumentsBox {...props} />
        </Suspense>
      </HubGrid>

      {/* Phones have no pill row to carry the frame's Export: it follows the report tiles. */}
      <Suspense fallback={null}>
        <HubExport className="w-full tab:hidden" />
      </Suspense>

      <Suspense fallback={<LedgerSkeleton />}>
        <HubLedger currentYear={currentYear} />
      </Suspense>
    </ReportFrame>
  );
}
