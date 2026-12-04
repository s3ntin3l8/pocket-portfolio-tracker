import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { DraftReviewClient } from "@/components/draft-review-client";
import { PageHeader } from "@/components/page-header";
import type { ImportDraft, ImportTargetPortfolio } from "@/components/import-flow/types";
import type { CodedPortfolio } from "@/components/transactions-table/row-parts";
import { loadImport, loadPortfolioList } from "@/lib/server-api";

export default async function ImportReviewPage({
  params,
}: {
  params: Promise<{ locale: string; importId: string }>;
}) {
  const { locale, importId } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("ImportHistory");

  const [detail, rawPortfolios] = await Promise.all([loadImport(importId), loadPortfolioList()]);
  // Only draft imports are reviewable; anything else (missing, confirmed, discarded)
  // goes back to the transactions page, where the import history lives.
  if (!detail || detail.status !== "draft") {
    redirect({ href: "/transactions", locale });
    return null;
  }

  // The code fields ride along so the picker can show each depot's code (DESIGN.md Depot code).
  const portfolios: (ImportTargetPortfolio & CodedPortfolio)[] = rawPortfolios.map((p) => ({
    id: p.id,
    name: p.name,
    brokerage: p.brokerage,
    accountHolder: p.accountHolder,
    accountHolderId: p.accountHolderId,
    country: p.country,
  }));

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title={t("reviewTitle")}
        subtitle={t("reviewSubtitle")}
        backHref="/transactions"
        className="mb-1"
      />

      <DraftReviewClient
        importId={importId}
        initialPortfolioId={detail.portfolioId}
        drafts={detail.drafts as unknown as ImportDraft[]}
        issues={detail.errors}
        portfolios={portfolios}
      />
    </div>
  );
}
