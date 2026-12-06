import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the page: header, the total box beside the holdings box, then the plan boxes. */
export default async function Loading() {
  const t = await getTranslations("GoldReport");
  return (
    <ReportFrame title={t("title")} subtitle={t("subtitle")}>
      <div className="grid gap-3 @3xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <Card>
          <div className="space-y-3 p-3.5 tab:p-[1.125rem]">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-10 w-3/4" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
          </div>
        </Card>
        <Card>
          <div className="space-y-3 p-3.5 tab:p-[1.125rem]">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        </Card>
      </div>
      <div className="grid gap-3 @3xl:grid-cols-2">
        {[0, 1].map((i) => (
          <Card key={i}>
            <div className="space-y-3 p-3.5 tab:p-[1.125rem]">
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-2 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          </Card>
        ))}
      </div>
    </ReportFrame>
  );
}
