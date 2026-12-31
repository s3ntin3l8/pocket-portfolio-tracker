import { getTranslations, setRequestLocale } from "next-intl/server";
import { DataState } from "@/components/data-state";
import { DraftReviewClient } from "@/components/draft-review-client";
import { PageHeader } from "@/components/page-header";
import type { ImportDraft, ImportTargetPortfolio } from "@/components/import-flow/types";
import type { CodedPortfolio } from "@/components/transactions-table/row-parts";
import { retryAfterOf } from "@/lib/data-status";
import { loadImport, loadImports, loadPortfolioList } from "@/lib/server-api";

/**
 * The drafts of one upload batch (the "+" overlay's import queue hands several files here): one
 * section per draft import, each the same review the single-import page shows, in the depot the
 * queue gave that file. Read through `GET /imports?batchId=`; nothing is written until a
 * section's own confirm.
 */
export default async function ImportBatchReviewPage({
  params,
}: {
  params: Promise<{ locale: string; batchId: string }>;
}) {
  const { locale, batchId } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("ImportHistory");

  const [importsResult, rawPortfolios] = await Promise.all([
    loadImports(batchId),
    loadPortfolioList(),
  ]);

  const header = (
    <PageHeader
      title={t("batchTitle")}
      subtitle={t("batchSubtitle")}
      backHref="/transactions"
      className="mb-1"
    />
  );

  if (importsResult.status !== "ok") {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <DataState status={importsResult.status} retryAfter={retryAfterOf(importsResult)} />
      </div>
    );
  }

  // Only draft imports are reviewable; the oldest upload first.
  const drafts = importsResult.data
    .filter((r) => r.status === "draft")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const details = await Promise.all(drafts.map((r) => loadImport(r.id)));

  const portfolios: (ImportTargetPortfolio & CodedPortfolio)[] = rawPortfolios.map((p) => ({
    id: p.id,
    name: p.name,
    brokerage: p.brokerage,
    accountHolder: p.accountHolder,
    accountHolderId: p.accountHolderId,
    country: p.country,
  }));

  const sections = drafts.flatMap((record, i) => {
    const result = details[i]!;
    // A draft that is gone (404) or no longer a draft is not reviewable; a failed load of
    // one section is rendered with a retry state instead of being dropped.
    if (result.status === "not_found") return [];
    if (result.status === "ok" && result.data.status !== "draft") return [];
    return [{ record, result }];
  });

  return (
    <div className="flex flex-col gap-6">
      {header}

      {sections.length === 0 && (
        <p className="text-body text-muted-foreground">{t("batchEmpty")}</p>
      )}

      {sections.map(({ record, result }) => {
        const detail = result.status === "ok" ? result.data : null;
        const depot = portfolios.find(
          (p) => p.id === (detail ? detail.portfolioId : record.portfolioId),
        );
        const name = record.originalFilename ?? record.document?.originalFilename ?? record.id;
        return (
          <section
            key={record.id}
            aria-labelledby={`import-${record.id}`}
            data-import-id={record.id}
            className="flex flex-col gap-3"
          >
            <div className="grid gap-0.5">
              <h2 id={`import-${record.id}`} className="text-lg font-medium leading-7">
                {name}
              </h2>
              <p className="text-body-sm text-muted-foreground" data-import-depot>
                {depot ? t("batchDepot", { depot: depot.name }) : t("batchNoDepot")}
              </p>
            </div>
            {result.status === "ok" ? (
              <DraftReviewClient
                importId={record.id}
                initialPortfolioId={result.data.portfolioId ?? null}
                drafts={result.data.drafts as unknown as ImportDraft[]}
                issues={result.data.errors}
                portfolios={portfolios}
              />
            ) : (
              <DataState status={result.status} retryAfter={retryAfterOf(result)} />
            )}
          </section>
        );
      })}
    </div>
  );
}
