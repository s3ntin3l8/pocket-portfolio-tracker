"use client";

import type { DriftRow, SparplanContributionSplit } from "@portfolio/api-client";
import type { useTranslations } from "next-intl";
import { formatFixed, formatMoney, formatPercentPoints } from "@/lib/utils";
import { shareOpacity } from "@/components/holdings/bento-box";

/**
 * One swatch per sleeve: ink at falling opacity, the same steps as the share bars elsewhere
 * (DESIGN.md "The Two Jobs Rule": no hue for a sleeve; the name is always printed beside it).
 */
export const SEG_COLORS = [0, 1, 2, 3, 4, 5].map(
  (i) => `color-mix(in srgb, var(--foreground) ${Math.round(shareOpacity(i) * 100)}%, transparent)`,
);

export function AllocationSection({
  drift,
  contributionSplit,
  nameByKey,
  colorByKey,
  monthlyTotalLabel,
  currency,
  locale,
  t,
}: {
  drift: DriftRow[];
  contributionSplit?: SparplanContributionSplit[];
  nameByKey: Map<string, string>;
  colorByKey: Map<string, string>;
  monthlyTotalLabel: string;
  currency: string;
  locale: string;
  t: ReturnType<typeof useTranslations>;
}) {
  const splitByKey = new Map((contributionSplit ?? []).map((s) => [s.key, s]));
  const nameOf = (key: string) => nameByKey.get(key) ?? key;

  const worst = drift
    .filter((d) => d.status !== "on_target")
    .sort((a, b) => Math.abs(b.driftPct) - Math.abs(a.driftPct))[0];

  let strong: string;
  let rest: string;
  if (!worst) {
    strong = t("driftOnTargetStrong");
    rest = t("driftOnTargetRest");
  } else {
    const name = nameOf(worst.key);
    const pct = formatFixed(Math.abs(worst.driftPct), locale, 1);
    const target = formatPercentPoints(worst.targetPct, locale, 0);
    if (worst.status === "under") {
      const s = splitByKey.get(worst.key);
      strong = t("driftUnderStrong", { name, pct });
      rest = t("driftUnderRest", {
        amount: s ? formatMoney(Number(s.amount), currency, locale) : "—",
        target,
      });
    } else {
      strong = t("driftOverStrong", { name, pct });
      rest = t("driftOverRest", { target });
    }
  }

  return (
    <div className="border-t border-line pt-3">
      <p className="mb-2 text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
        {t("allocTitle")}
      </p>

      <div aria-hidden className="mb-2.5 flex h-2 gap-0.5 overflow-hidden rounded-pill">
        {drift.map((d) => (
          <span
            key={d.key}
            className="h-full"
            style={{ width: `${d.actualPct.toFixed(1)}%`, backgroundColor: colorByKey.get(d.key) }}
          />
        ))}
      </div>

      <div className="mb-3 flex flex-col gap-1.5">
        {drift.map((d) => (
          <div key={d.key} className="flex items-center gap-2 text-body-sm">
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-cell"
              style={{ backgroundColor: colorByKey.get(d.key) }}
            />
            <span className="min-w-0 flex-1 truncate">{nameOf(d.key)}</span>
            <span className="tabular text-muted-foreground">
              {t("allocTarget", { pct: formatPercentPoints(d.targetPct, locale, 0) })}
            </span>
            <span className="tabular w-[72px] text-right font-medium">
              {t("allocNow", { pct: formatPercentPoints(d.actualPct, locale, 0) })}
            </span>
          </div>
        ))}
      </div>

      {/* The drift summary: a note on the raised surface, ink and muted (no warning hue). */}
      <div className="flex items-start gap-2.5 rounded-tile bg-muted px-3 py-2.5">
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="mt-px shrink-0 text-muted-foreground"
          aria-hidden
        >
          <path d="M12 2v20M2 12h20" />
        </svg>
        <p className="text-body-sm">
          <span className="font-medium text-foreground">{strong}</span>
          <span className="text-muted-foreground">{rest}</span>
        </p>
      </div>

      {contributionSplit && contributionSplit.length > 0 && (
        <div className="mt-3">
          <p className="mb-2 text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
            {t("recommendedTopUp", { total: monthlyTotalLabel })}
          </p>
          <div className="flex flex-col gap-1.5">
            {contributionSplit.map((s) => (
              <div key={s.key} className="flex items-center gap-2 text-body-sm">
                <span className="min-w-0 flex-1 truncate">{nameOf(s.key)}</span>
                <span className="tabular font-medium">
                  {formatMoney(Number(s.amount), currency, locale)}
                </span>
                <span className="tabular w-[42px] text-right text-muted-foreground">
                  {formatPercentPoints(s.sharePct, locale, 0)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
