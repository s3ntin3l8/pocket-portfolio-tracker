import { getTranslations, setRequestLocale } from "next-intl/server";
import { DraftReviewClient } from "@/components/draft-review-client";
import { PageHeader } from "@/components/page-header";
import type { ImportDraft, ImportTargetPortfolio } from "@/components/import-flow/types";
import type { CodedPortfolio } from "@/components/transactions-table/row-parts";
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

  const [records, rawPortfolios] = await Promise.all([loadImports(batchId), loadPortfolioList()]);
  // Only draft imports are reviewable; the oldest upload first.
  const drafts = records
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
    const detail = details[i];
    return detail && detail.status === "draft" ? [{ record, detail }] : [];
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("batchTitle")}
        subtitle={t("batchSubtitle")}
        backHref="/transactions"
        className="mb-1"
      />

      {sections.length === 0 && (
        <p className="text-body text-muted-foreground">{t("batchEmpty")}</p>
      )}

      {sections.map(({ record, detail }) => {
        const depot = portfolios.find((p) => p.id === detail.portfolioId);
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
            <DraftReviewClient
              importId={record.id}
              initialPortfolioId={detail.portfolioId ?? null}
              drafts={detail.drafts as unknown as ImportDraft[]}
              issues={detail.errors}
              portfolios={portfolios}
            />
          </section>
        );
      })}
    </div>
  );
}
