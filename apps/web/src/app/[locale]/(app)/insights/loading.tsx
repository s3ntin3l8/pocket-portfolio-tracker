import { Skeleton } from "@/components/ui/skeleton";
import { BENTO_CONTAINER } from "@/lib/holdings-bento-layout";
import { INSIGHTS_GRID, insightsPlacement, type InsightsBoxKey } from "@/lib/insights-layout";
import { cn } from "@/lib/utils";

const BOXES: { key: InsightsBoxKey; body: string }[] = [
  { key: "hero", body: "h-52" },
  { key: "yearly", body: "h-72" },
  { key: "bestWorst", body: "h-52" },
  { key: "risk", body: "h-72" },
  { key: "streaks", body: "h-80" },
  { key: "benchmark", body: "h-56" },
  { key: "rebalancing", body: "h-64" },
  { key: "concentration", body: "h-64" },
  { key: "composition", body: "h-32" },
];

/** The Insights bento with every box as a placeholder, in the page's own placement. */
export default function Loading() {
  const place = insightsPlacement(new Set(BOXES.map((b) => b.key)));
  return (
    <div className="space-y-3" aria-hidden>
      <Skeleton className="h-7 w-40" />
      <div className={BENTO_CONTAINER}>
        <div className={INSIGHTS_GRID}>
          {BOXES.map((b) => (
            <div
              key={b.key}
              className={cn("grid gap-3 rounded-box bg-card p-3.5 tab:p-[1.125rem]", place[b.key])}
            >
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className={cn("w-full", b.body)} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
