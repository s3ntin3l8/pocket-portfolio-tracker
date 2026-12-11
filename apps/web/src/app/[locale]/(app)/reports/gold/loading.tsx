import { getTranslations } from "next-intl/server";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the page: the strip, then the holdings and plan boxes beside the two side boxes. */
export default async function Loading() {
  const t = await getTranslations("GoldReport");
  const box = (lines: string[]) => (
    <Card>
      <div className="space-y-3 p-3.5 tab:p-[1.125rem]">
        {lines.map((c, i) => (
          <Skeleton key={i} className={c} />
        ))}
      </div>
    </Card>
  );
  return (
    <ReportFrame title={t("title")} subtitle={t("subtitle")}>
      {box(["h-5 w-1/4", "h-10 w-1/3", "h-5 w-full"])}
      <SettingsColumns
        sideTwoUp
        main={
          <>
            {box(["h-5 w-1/3", "h-24 w-full"])}
            {box(["h-5 w-1/2", "h-2 w-full", "h-16 w-full"])}
          </>
        }
        side={
          <>
            {box(["h-5 w-1/2", "h-12 w-full"])}
            {box(["h-5 w-1/3", "h-12 w-full"])}
          </>
        }
      />
    </ReportFrame>
  );
}
