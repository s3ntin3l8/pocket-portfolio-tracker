"use client";

import { cn } from "@/lib/utils";
import { useImportFlow, type UseImportFlowProps } from "@/components/import-flow/use-import-flow";
import { UploadStep, ParsingStep, ReportStep } from "@/components/import-flow/step-views";
import { FlowReview } from "@/components/import-flow/flow-review";
import { STEPS } from "@/components/import-flow/types";

export type { ImportIssue } from "@portfolio/api-client";
export type {
  ImportDraft,
  ImportContractScheduleRow,
  ImportContract,
  ImportResult,
  ReviewDraft,
  ImportClient,
  MaterializeUnit,
  ImportTask,
  ImportTargetPortfolio,
} from "@/components/import-flow/types";
export { withUid, stripUid } from "@/components/import-flow/types";

export function ImportFlow(props: UseImportFlowProps = {}) {
  const flow = useImportFlow(props);
  const {
    step,
    setStep,
    error,
    reImportFile,
    reportMeta,
    setReportMeta,
    setReportFile,
    reportPortfolioId,
    setReportPortfolioId,
    savingReport,
    fileStatuses,
    dragActive,
    fileRef,
    activeIndex,
    handleFiles,
    onPick,
    handleSaveReport,
    onDragOver,
    onDragLeave,
    onDrop,
    t,
  } = flow;

  return (
    <div className={cn("mx-auto space-y-6", step === "review" ? "max-w-6xl" : "max-w-xl")}>
      <ol className="flex items-center gap-2 text-sm">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-2">
            <span
              className={cn(
                "flex size-6 items-center justify-center rounded-full text-xs font-medium",
                i <= activeIndex
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {i + 1}
            </span>
            <span className={cn(i <= activeIndex ? "text-foreground" : "text-muted-foreground")}>
              {t.has(`steps.${s}`) ? t(`steps.${s}`) : t("stepsOther")}
            </span>
            {i < STEPS.length - 1 && <span className="mx-1 h-px flex-1 bg-border" />}
          </li>
        ))}
      </ol>

      {step === "upload" && (
        <UploadStep
          dragActive={dragActive}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          fileRef={fileRef}
          onPick={onPick}
          error={error}
          reImportFile={reImportFile}
          onReImport={(file) => handleFiles([file], true)}
          entryMode={props.entryMode}
        />
      )}

      {step === "parsing" && <ParsingStep fileStatuses={fileStatuses} />}

      {step === "report" && (
        <ReportStep
          reportMeta={reportMeta}
          portfolios={
            props.portfolios ?? [{ id: "demo", name: "Demo", brokerage: null, accountHolder: null }]
          }
          reportPortfolioId={reportPortfolioId}
          onReportPortfolioChange={setReportPortfolioId}
          savingReport={savingReport}
          onSave={handleSaveReport}
          onCancel={() => {
            setReportFile(null);
            setReportMeta(null);
            setStep("upload");
          }}
        />
      )}

      {step === "review" && <FlowReview flow={flow} portfolios={props.portfolios} />}
    </div>
  );
}
