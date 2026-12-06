import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the page: header, the trades table and the tax-lens boxes, and the one total box. */
export default async function Loading() {
  const t = await getTranslations("Trades");
  return (
    <ReportFrame
      title={t("title")}
      subtitle={t("subtitle")}
      controls={<Skeleton className="h-hit w-48 rounded-pill" />}
    >
      <div className="grid grid-cols-1 gap-3 @xl:grid-cols-[1fr_320px] @xl:items-start">
        <div className="space-y-3">
          <Card>
            <div className="space-y-3 p-3.5 tab:p-[1.125rem]">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="flex gap-4">
                  <Skeleton className="h-5 w-24" />
                  <Skeleton className="h-5 w-16" />
                  <Skeleton className="h-5 w-20" />
                  <Skeleton className="h-5 w-24" />
                  <Skeleton className="ml-auto h-5 w-20" />
                </div>
              ))}
            </div>
          </Card>
          <div className="grid gap-3 @lg:grid-cols-2">
            {[0, 1].map((i) => (
              <Card key={i}>
                <div className="space-y-3 p-3.5 tab:p-[1.125rem]">
                  <Skeleton className="h-5 w-1/2" />
                  <Skeleton className="h-32 w-full" />
                </div>
              </Card>
            ))}
          </div>
        </div>
        <Card>
          <div className="space-y-3 p-3.5 tab:p-[1.125rem]">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-10 w-3/4" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-1.5 w-full rounded-pill" />
          </div>
        </Card>
      </div>
    </ReportFrame>
  );
}
