import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { Skeleton } from "@/components/ui/skeleton";

const BOX = "grid min-w-0 gap-3 rounded-box bg-card p-3.5 tab:p-[1.125rem]";
const SIDE =
  "grid min-w-0 gap-3 rounded-box p-3.5 shadow-[inset_0_0_0_1px_var(--line)] tab:p-[1.125rem]";

/** Mirrors `CostsReport`: the strip, the per-year chart and three breakdowns beside the two
 *  side boxes, then the ledger. */
export default async function Loading() {
  const t = await getTranslations("CostsReport");
  return (
    <ReportFrame title={t("title")} subtitle={t("subtitle")}>
      <div className="contents" aria-hidden data-testid="reports-costs-loading">
        <div className={BOX}>
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-10 w-32" />
          <div className="grid grid-cols-2 gap-3 tab:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        </div>
        <SettingsColumns
          sideTwoUp
          main={
            <>
              <div className={BOX}>
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-52 w-full" />
              </div>
              <div className="grid gap-3 tab:grid-cols-2">
                {Array.from({ length: 2 }).map((_, i) => (
                  <div key={i} className={SIDE}>
                    <Skeleton className="h-5 w-28" />
                    {Array.from({ length: 3 }).map((__, j) => (
                      <Skeleton key={j} className="h-8 w-full" />
                    ))}
                  </div>
                ))}
              </div>
            </>
          }
          side={
            <>
              <div className={SIDE}>
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-20 w-full" />
              </div>
              <div className={SIDE}>
                <Skeleton className="h-5 w-36" />
                <Skeleton className="h-32 w-full" />
              </div>
            </>
          }
        />
        <div className={BOX}>
          <Skeleton className="h-5 w-48" />
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-hit w-full" />
          ))}
        </div>
      </div>
    </ReportFrame>
  );
}
