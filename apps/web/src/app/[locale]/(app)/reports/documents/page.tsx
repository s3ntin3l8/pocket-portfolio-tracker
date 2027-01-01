import { getTranslations, setRequestLocale } from "next-intl/server";
import { DataState } from "@/components/data-state";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import {
  DocumentsReport,
  DocumentsUploadAction,
} from "@/components/reports/documents/documents-report";
import type { DocumentsDepot } from "@/components/reports/documents/depots";
import { retryAfterOf } from "@/lib/data-status";
import { toCoverageDepot } from "@/lib/reports/documents-coverage";
import { loadDocuments, resolveInboxScope } from "@/lib/server-api";
import { listPortfoliosCached } from "@/lib/server-api/_shared";

export default async function TaxReportsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("TaxReports");

  const [documentsResult, scope, allPortfolios] = await Promise.all([
    loadDocuments("tax_report"),
    resolveInboxScope(),
    // The full list (request-cached, the scope resolver reads it too), so a depot's code is the
    // same here as on every other page whatever the scope. No list: no codes, bare names.
    listPortfoliosCached().catch(() => []),
  ]);
  if (documentsResult.status !== "ok") {
    return (
      <ReportFrame title={t("title")} subtitle={t("headerSubtitle")}>
        <DataState status={documentsResult.status} retryAfter={retryAfterOf(documentsResult)} />
      </ReportFrame>
    );
  }
  const documents = documentsResult.data;
  // `?? null`, as the Holdings map does: depot codes are assigned only when every entry carries
  // the code fields, so one undefined would strip the codes from every row.
  const toDepot = (p: {
    id: string;
    name: string;
    firstTransactionDate?: string | null;
    annualTaxReportExpected?: boolean;
    accountHolderId?: string | null;
    accountHolder?: string | null;
    country?: string | null;
  }): DocumentsDepot => ({
    ...toCoverageDepot(p),
    accountHolderId: p.accountHolderId ?? null,
    accountHolder: p.accountHolder ?? null,
    country: p.country ?? null,
  });
  // The grid's rows and the upload targets stay inside the scope: a holder scope used to offer
  // every portfolio, and an upload then vanished from the scoped refresh (#1155).
  const scopeDepots = scope.portfolios.map(toDepot);
  const depots = (allPortfolios.length > 0 ? allPortfolios : scope.portfolios).map(toDepot);
  // Today's year, read once on the server so the client renders the same grid.
  const currentYear = new Date().getFullYear();

  return (
    <ReportFrame
      title={t("title")}
      subtitle={t("headerSubtitle")}
      actions={scopeDepots.length > 0 ? <DocumentsUploadAction /> : undefined}
    >
      <DocumentsReport
        initialDocuments={documents}
        scopeDepots={scopeDepots}
        depots={depots}
        withCodes={allPortfolios.length > 0}
        scopedPortfolioIds={scope.portfolioIds}
        currentYear={currentYear}
      />
    </ReportFrame>
  );
}
