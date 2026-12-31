import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { DataState } from "@/components/data-state";
import { DraftReviewClient } from "@/components/draft-review-client";
import { PageHeader } from "@/components/page-header";
import type { ImportDraft, ImportTargetPortfolio } from "@/components/import-flow/types";
import type { CodedPortfolio } from "@/components/transactions-table/row-parts";
import { retryAfterOf } from "@/lib/data-status";
import { loadImport, loadPortfolioList } from "@/lib/server-api";

export default async function ImportReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; importId: string }>;
  /** `?portfolio=<id>`: the depot the "+" overlay's import queue chose ("Import into"), used
   *  when the import itself names none (no account match). */
  searchParams: Promise<{ portfolio?: string | string[] }>;
}) {
  const { locale, importId } = await params;
  const { portfolio: chosen } = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations("ImportHistory");

  const [result, rawPortfolios] = await Promise.all([loadImport(importId), loadPortfolioList()]);
  // Only a successful "not a draft" answer (missing/foreign 404, confirmed, discarded)
  // goes back to the transactions page, where the import history lives. A failed load must
  // not read as "not a draft" — it stays here with a retry state.
  if (result.status === "not_found" || (result.status === "ok" && result.data.status !== "draft")) {
    redirect({ href: "/transactions", locale });
    return null;
  }
  if (result.status !== "ok") {
    return (
      <div className="flex flex-col gap-3">
        <PageHeader
          title={t("reviewTitle")}
          subtitle={t("reviewSubtitle")}
          backHref="/transactions"
          className="mb-1"
        />
        <DataState status={result.status} retryAfter={retryAfterOf(result)} />
      </div>
    );
  }
  const detail = result.data;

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
        initialPortfolioId={
          detail.portfolioId ??
          (typeof chosen === "string" && portfolios.some((p) => p.id === chosen) ? chosen : null)
        }
        drafts={detail.drafts as unknown as ImportDraft[]}
        issues={detail.errors}
        portfolios={portfolios}
      />
    </div>
  );
}
