import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const BOX = "space-y-3 p-3.5 tab:p-[1.125rem]";

/** Mirrors the page: the strip, the per-year lead box beside the side column, and the ledger. */
export default async function Loading() {
  const t = await getTranslations("Trades");
  return (
    <ReportFrame
      title={t("title")}
      subtitle={t("subtitle")}
      controls={<Skeleton className="h-hit w-48 rounded-pill" />}
    >
      <Card>
        <div className="grid grid-cols-2 gap-4 p-3.5 tab:p-[1.125rem] desk:grid-cols-5">
          <div className="col-span-full space-y-2 desk:col-span-1">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-10 w-40" />
          </div>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-6 w-24" />
            </div>
          ))}
        </div>
      </Card>
      <SettingsColumns
        sideTwoUp
        main={
          <Card>
            <div className={BOX}>
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-40 w-full" />
            </div>
          </Card>
        }
        side={
          <>
            {[0, 1].map((i) => (
              <Card key={i}>
                <div className={BOX}>
                  <Skeleton className="h-5 w-1/2" />
                  <Skeleton className="h-16 w-full" />
                </div>
              </Card>
            ))}
          </>
        }
      />
      <Card>
        <div className={BOX}>
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex gap-4">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-5 w-20" />
              <Skeleton className="ml-auto h-5 w-20" />
            </div>
          ))}
        </div>
      </Card>
    </ReportFrame>
  );
}
