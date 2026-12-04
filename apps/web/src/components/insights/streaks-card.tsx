import { useTranslations } from "next-intl";
import { BentoBox } from "@/components/holdings/bento-box";
import { KvRows, type KvRow } from "@/components/insights/kv-rows";
import { SHADE_CLASS, monthShade } from "@/lib/holdings-map/shade";
import { signToneClass } from "@/lib/tone";
import { cn, formatMonth, formatPercent } from "@/lib/utils";
import type { InsightsStreak, InsightsStreaks } from "@portfolio/api-client";

type MonthReturn = NonNullable<InsightsStreaks["months"]>[number];

/**
 * The year × month grid of the monthly returns (sketch "Streaks"): one row per year from the first
 * to the last month the API reports, J–D columns, each month shaded on the gain/loss heat scale
 * (DESIGN.md "Gain greens", "Loss reds"). A month inside that range without an entry is outlined
 * only (neutral, not zero); a month before the first or after the last entry is left blank. The
 * grid is one image to assistive tech, named by its basis; each cell's title prints its return.
 */
export function MonthHeatmap({
  months,
  label,
  locale,
}: {
  months: readonly MonthReturn[];
  label: string;
  locale: string;
}) {
  if (months.length === 0) return null;
  const byMonth = new Map(months.map((m) => [m.month, m.returnPct]));
  const first = months[0]!.month;
  const last = months[months.length - 1]!.month;
  const firstYear = Number(first.slice(0, 4));
  const lastYear = Number(last.slice(0, 4));
  const narrow = new Intl.DateTimeFormat(locale, { month: "narrow", timeZone: "UTC" });
  const heads = Array.from({ length: 12 }, (_, i) => narrow.format(Date.UTC(2000, i, 1)));
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i);

  return (
    <div
      role="img"
      aria-label={label}
      className="grid grid-cols-[2.5rem_repeat(12,minmax(0,1fr))] items-center gap-0.5 text-micro text-muted-foreground"
    >
      <span />
      {heads.map((h, i) => (
        <span key={i} className="text-center">
          {h}
        </span>
      ))}
      {years.map((y) => (
        <MonthRow key={y} year={y} first={first} last={last} byMonth={byMonth} locale={locale} />
      ))}
    </div>
  );
}

function MonthRow({
  year,
  first,
  last,
  byMonth,
  locale,
}: {
  year: number;
  first: string;
  last: string;
  byMonth: ReadonlyMap<string, string>;
  locale: string;
}) {
  return (
    <>
      <span className="tabular">{year}</span>
      {Array.from({ length: 12 }, (_, i) => {
        const month = `${year}-${String(i + 1).padStart(2, "0")}`;
        if (month < first || month > last) return <i key={month} />;
        const ret = byMonth.get(month);
        const shade = ret === undefined ? null : monthShade(ret);
        const name = formatMonth(month, locale);
        return (
          <i
            key={month}
            data-month={month}
            title={shade ? `${name} ${formatPercent(Number(ret), locale)}` : `${name} —`}
            className={cn(
              "block h-4 rounded-xs",
              shade ? SHADE_CLASS[shade] : "ring-1 ring-line ring-inset",
            )}
          />
        );
      })}
    </>
  );
}

/**
 * Streaks (sketch "Streaks"): the longest run of rising and of falling months with its total
 * return and months, the best and the worst single month, the month-by-month heatmap, and the
 * share of positive months. All on the monthly time-weighted return the API reports.
 */
export function StreaksCard({
  streaks,
  locale,
  className,
}: {
  streaks: InsightsStreaks;
  locale: string;
  className?: string;
}) {
  const t = useTranslations("Insights.streaks");
  const tU = useTranslations("UiText");
  const winRate = streaks.totalMonths > 0 ? streaks.positiveMonths / streaks.totalMonths : 0;

  const run = (s: InsightsStreak | null): Pick<KvRow, "value" | "sub" | "valueClassName"> => {
    if (!s) return { value: "—", valueClassName: "text-muted-foreground" };
    const ret = Number(s.totalReturnPct);
    return {
      value: (
        <>
          <span>{tU("streakMonths", { count: s.length })}</span>
          {" · "}
          <span>{formatPercent(ret, locale)}</span>
        </>
      ),
      valueClassName: signToneClass(ret),
      sub: `${s.start.slice(0, 7)} → ${s.end.slice(0, 7)}`,
    };
  };

  const rows: KvRow[] = [{ key: "bestRun", label: t("bestRun"), ...run(streaks.bestStreak) }];
  if (streaks.bestMonth) {
    const v = Number(streaks.bestMonth.returnPct);
    rows.push({
      key: "bestMonth",
      label: t("bestMonth"),
      value: formatPercent(v, locale),
      valueClassName: signToneClass(v),
      sub: streaks.bestMonth.date,
    });
  }
  rows.push({ key: "worstRun", label: t("worstRun"), ...run(streaks.worstStreak) });
  if (streaks.worstMonth) {
    const v = Number(streaks.worstMonth.returnPct);
    rows.push({
      key: "worstMonth",
      label: t("worstMonth"),
      value: formatPercent(v, locale),
      valueClassName: signToneClass(v),
      sub: streaks.worstMonth.date,
    });
  }

  return (
    <BentoBox title={t("title")} className={className}>
      <KvRows rows={rows} />
      {streaks.months && streaks.months.length > 0 && (
        <MonthHeatmap months={streaks.months} label={t("heatmap")} locale={locale} />
      )}
      <p className="mt-auto text-body-sm text-muted-foreground">
        {t("positiveMonths", {
          pct: Math.round(winRate * 100),
          pos: streaks.positiveMonths,
          total: streaks.totalMonths,
        })}
        {` · ${t("basis")}`}
      </p>
    </BentoBox>
  );
}
