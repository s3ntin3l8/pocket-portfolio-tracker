"use client";

import { ReviewStep } from "./review-step";
import type { UseImportFlowReturn } from "./use-import-flow";
import type { ImportTargetPortfolio } from "./types";

const DEMO_PORTFOLIOS: ImportTargetPortfolio[] = [
  { id: "demo", name: "Demo", brokerage: null, accountHolder: null },
];

/** The review of parsed drafts, wired to `useImportFlow`'s state. Shared by `ImportFlow` and
 *  the "+" overlay's import workspace, which shows it for a batch of several files. */
export function FlowReview({
  flow,
  portfolios = DEMO_PORTFOLIOS,
}: {
  flow: UseImportFlowReturn;
  portfolios?: ImportTargetPortfolio[];
}) {
  return (
    <ReviewStep
      error={flow.error}
      accountMismatch={flow.accountMismatch}
      mismatchImportId={flow.mismatchImportId}
      submitting={flow.submitting}
      onMaterializeImportAnyway={() => flow.submitMaterialize(true)}
      onConfirmImportAnyway={() => flow.submitConfirm(true)}
      groups={flow.groups}
      skipped={flow.skipped}
      onSkippedChange={flow.setSkipped}
      onReImportFile={flow.handleFiles}
      savedReports={flow.savedReports}
      contracts={flow.contracts}
      onUpdateContract={flow.updateContract}
      onContractSubmitConfirm={() => flow.submitConfirm()}
      onReset={flow.reset}
      drafts={flow.drafts}
      importId={flow.importId}
      portfolioByImport={flow.portfolioByImport}
      matchedImports={flow.matchedImports}
      issueMap={flow.issueMap}
      onPortfolioChange={(iid, pid) => flow.setPortfolioByImport((m) => new Map(m).set(iid, pid))}
      isMultiGroup={flow.isMultiGroup}
      reviewGroups={flow.reviewGroups}
      portfolios={portfolios}
      onMaterialize={flow.submitMaterialize}
    />
  );
}
