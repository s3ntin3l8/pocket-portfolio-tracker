"use client";

import { signToneClass } from "@/lib/tone";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Pencil } from "lucide-react";
import { BentoBox } from "@/components/holdings/bento-box";
import { BoxNote, KvRows } from "@/components/insights/kv-rows";
import { Button } from "@/components/ui/button";
import { cn, formatFixed, formatPercent, formatPercentUnsigned } from "@/lib/utils";
import { benchmarkLabel } from "@/lib/benchmark-labels";
import { EditBenchmarkDialog } from "./edit-benchmark-dialog";
import type { BenchmarkSymbolEntry, InsightsBenchmark } from "@portfolio/api-client";

/**
 * Benchmark (sketch "vs ^GSPC"): the cumulative active return against the first benchmark as the
 * box's figure, with tracking error and correlation, and a round edit button that opens the
 * benchmark dialog. Without a benchmark the box asks for one. A second benchmark is compared year
 * by year in Per-year returns, which the note says.
 */
export function BenchmarkCard({
  benchmark,
  symbols,
  locale,
  className,
}: {
  benchmark: InsightsBenchmark | null;
  symbols: BenchmarkSymbolEntry[];
  locale: string;
  className?: string;
}) {
  const t = useTranslations("Insights.benchmark");
  const [dialogOpen, setDialogOpen] = useState(false);
  const dialog = (
    <EditBenchmarkDialog open={dialogOpen} onOpenChange={setDialogOpen} currentSymbols={symbols} />
  );

  if (!benchmark) {
    return (
      <BentoBox title={t("setBenchmark")} className={className}>
        <p className="text-body-sm text-muted-foreground">{t("setBenchmarkHint")}</p>
        <Button size="sm" variant="outline" className="w-fit" onClick={() => setDialogOpen(true)}>
          {t("setBenchmark")}
        </Button>
        {dialog}
      </BentoBox>
    );
  }

  const activeReturn = Number(benchmark.activeReturn);
  // null (or absent, from an older API) = not measurable ("—"); a measured 0 is a real 0.00%
  // (an exactly-replicated index).
  const trackingError = benchmark.trackingError == null ? null : Number(benchmark.trackingError);
  const correlation = Number(benchmark.correlation);
  // Active return is cumulative portfolio return minus cumulative benchmark return over the
  // whole window, not an annual figure — say so, next to the per-year table on the page.
  const since = benchmark.since
    ? new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
        new Date(`${benchmark.since}T00:00:00Z`),
      )
    : null;
  const others = symbols.filter((s) => s.symbol !== benchmark.symbol);

  return (
    <BentoBox
      title={t("vs", { symbol: benchmarkLabel(benchmark.symbol) })}
      className={className}
      aside={
        <Button
          variant="outline"
          size="icon"
          className="-my-2.5 shrink-0"
          onClick={() => setDialogOpen(true)}
          aria-label={t("editBenchmark")}
        >
          <Pencil />
        </Button>
      }
    >
      <div className="grid gap-0.5">
        <p className={cn("tabular text-display font-light", signToneClass(activeReturn))}>
          {formatPercent(activeReturn, locale)}
        </p>
        <p className="text-body-sm text-muted-foreground">
          {since ? t("activeReturnSince", { date: since }) : t("activeReturn")}
        </p>
      </div>
      <KvRows
        rows={[
          {
            key: "te",
            label: t("trackingError"),
            value: trackingError === null ? "—" : formatPercentUnsigned(trackingError, locale),
          },
          {
            key: "corr",
            label: t("correlation"),
            value: correlation ? formatFixed(correlation, locale, 2) : "—",
          },
        ]}
      />
      {others.length > 0 && (
        <BoxNote>
          {t("othersNote", {
            symbols: others.map((s) => s.displayName || benchmarkLabel(s.symbol)).join(", "),
          })}
        </BoxNote>
      )}
      {dialog}
    </BentoBox>
  );
}
