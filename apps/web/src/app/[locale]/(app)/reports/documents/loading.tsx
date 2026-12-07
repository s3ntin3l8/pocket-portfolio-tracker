import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { Skeleton } from "@/components/ui/skeleton";

const BOX = "grid min-w-0 gap-3 rounded-box bg-card p-3.5 tab:p-[1.125rem]";
const SIDE =
  "grid min-w-0 gap-3 rounded-box p-3.5 shadow-[inset_0_0_0_1px_var(--line)] tab:p-[1.125rem]";

/** Mirrors `DocumentsReport`: the strip, the coverage grid with its two side boxes, then the
 *  documents list (table from lg, cards below). */
export default async function Loading() {
  const t = await getTranslations("TaxReports");
  return (
    <ReportFrame title={t("title")} subtitle={t("headerSubtitle")}>
      <div className="contents" aria-hidden data-testid="reports-documents-loading">
        <div className={BOX}>
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-10 w-20" />
          <div className="grid grid-cols-2 gap-3 tab:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        </div>
        <SettingsColumns
          sideTwoUp
          main={
            <div className={BOX}>
              <Skeleton className="h-5 w-48" />
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-hit w-full" />
              ))}
            </div>
          }
          side={
            <>
              <div className={SIDE}>
                <Skeleton className="h-5 w-36" />
                <Skeleton className="h-hit w-full" />
              </div>
              <div className={SIDE}>
                <Skeleton className="h-5 w-36" />
                <Skeleton className="h-12 w-full" />
              </div>
            </>
          }
        />
        <div className={BOX}>
          <Skeleton className="h-5 w-40" />
          <div className="flex gap-2">
            <Skeleton className="h-hit w-36 rounded-pill" />
            <Skeleton className="h-hit w-28 rounded-pill" />
          </div>
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-hit w-full" />
          ))}
        </div>
      </div>
    </ReportFrame>
  );
}
