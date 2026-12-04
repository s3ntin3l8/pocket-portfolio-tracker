import { useLocale, useTranslations } from "next-intl";
import { BentoBox } from "@/components/holdings/bento-box";
import { KvRows, type KvRow } from "@/components/insights/kv-rows";
import { signToneClass } from "@/lib/tone";
import { cn, formatPercent } from "@/lib/utils";
import { benchmarkLabel } from "@/lib/benchmark-labels";

/**
 * The Insights hero (sketch "Annualised return · XIRR"): the all-time money-weighted return as
 * the page's one large figure, then the figures that put it in context, each naming its own
 * basis: this year's XIRR, the time-weighted return since the first snapshot, and the active
 * return against the first benchmark. Every figure comes from the API as is; a missing one is
 * left out (the XIRR itself shows "—").
 */
export function ReturnHeroCard({
  xirr,
  sinceYear,
  young,
  thisYearXirr,
  twrSincePct,
  benchmark,
  className,
}: {
  /** All-time XIRR as a fraction (`/networth`), null when it can't be measured. */
  xirr: number | null;
  /** Year of the first daily snapshot. */
  sinceYear: number;
  /** Under a year of contributions: the annualised figure may overstate. */
  young: boolean;
  /** The current year's XIRR as a fraction (`/insights` per-year row), when there is one. */
  thisYearXirr: number | null;
  /** Cumulative time-weighted return in percent points (the history's last `pct`). */
  twrSincePct: number | null;
  /** Cumulative active return vs the first benchmark, as a fraction. */
  benchmark: { symbol: string; activeReturn: number; since: string | null } | null;
  className?: string;
}) {
  const t = useTranslations("Insights");
  const locale = useLocale();

  const rows: KvRow[] = [];
  if (thisYearXirr !== null) {
    rows.push({
      key: "year",
      label: t("hero.thisYear"),
      value: formatPercent(thisYearXirr, locale),
      valueClassName: signToneClass(thisYearXirr),
      sub: t("hero.thisYearSub"),
    });
  }
  if (twrSincePct !== null) {
    rows.push({
      key: "twr",
      label: t("hero.twr", { year: sinceYear }),
      value: formatPercent(twrSincePct / 100, locale),
      valueClassName: signToneClass(twrSincePct),
      sub: t("hero.cumulative"),
    });
  }
  if (benchmark) {
    rows.push({
      key: "active",
      label: t("hero.active", { symbol: benchmarkLabel(benchmark.symbol) }),
      value: formatPercent(benchmark.activeReturn, locale),
      valueClassName: signToneClass(benchmark.activeReturn),
      sub: benchmark.since ? t("hero.activeSince", { date: benchmark.since }) : undefined,
    });
  }

  return (
    <BentoBox title={t("xirr.label")} className={className}>
      <div className="grid gap-1">
        <p className={cn("tabular text-hero font-light", signToneClass(xirr))}>
          {xirr !== null ? formatPercent(xirr, locale) : "—"}
        </p>
        <p className="text-body-sm text-muted-foreground">
          {t("xirr.caption", { year: sinceYear })}
        </p>
        {xirr !== null && young && (
          <p className="text-body-sm text-muted-foreground">{t("xirr.youngHint")}</p>
        )}
      </div>
      <KvRows rows={rows} />
    </BentoBox>
  );
}
