import { useTranslations } from "next-intl";
import { BentoBox } from "@/components/holdings/bento-box";
import { KvRows, type KvRow } from "@/components/insights/kv-rows";
import { signToneClass } from "@/lib/tone";
import { formatPercent } from "@/lib/utils";
import type { InsightsStreak, InsightsStreaks } from "@portfolio/api-client";

/**
 * Streaks (sketch "Streaks"): the longest run of rising and of falling months with its total
 * return and months, the best and the worst single month, and the share of positive months. All
 * on the monthly time-weighted return the API reports.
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
      <p className="mt-auto text-body-sm text-muted-foreground">
        {t("positiveMonths", {
          pct: Math.round(winRate * 100),
          pos: streaks.positiveMonths,
          total: streaks.totalMonths,
        })}
      </p>
    </BentoBox>
  );
}
