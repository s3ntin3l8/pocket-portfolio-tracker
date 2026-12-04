import { useLocale, useTranslations } from "next-intl";
import { BentoBox } from "@/components/holdings/bento-box";
import { BoxNote } from "@/components/insights/kv-rows";
import { PositionLogo } from "@/components/position-logo";
import { signToneClass } from "@/lib/tone";
import { cn, formatPercent } from "@/lib/utils";
import type { Mover } from "@/lib/movers";

export interface BestWorstPeriod {
  key: string;
  /** "24h", "This month", "This year". */
  label: string;
  /** A short tag after the label ("MTD"), left out when it repeats the label. */
  tag?: string;
  best: Mover | null;
  worst: Mover | null;
  /** Shown in place of the pair when best/worst are null because prices are stale. */
  staleMessage?: string;
}

/** A mover: greyscale logo, symbol over name, the signed change. */
function MoverCell({ mover }: { mover: Mover }) {
  const locale = useLocale();
  return (
    <span className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5">
      <PositionLogo
        label={mover.name}
        symbol={mover.symbol}
        assetClass={mover.assetClass}
        className="size-9"
      />
      <span className="grid min-w-0">
        <span className="truncate text-body font-medium">{mover.symbol}</span>
        <span className="truncate text-body-sm text-muted-foreground" title={mover.name}>
          {mover.name}
        </span>
      </span>
      <span className={cn("tabular whitespace-nowrap text-body", signToneClass(mover.pct))}>
        {formatPercent(mover.pct, locale)}
      </span>
    </span>
  );
}

/**
 * Best and worst (sketch "Best and worst"): one row per period with the open position that rose
 * most and the one that fell most. A period with no pair is left out, unless its prices are too
 * stale to compare, which it says in place of the pair. The box is left out when no period has
 * anything to show. From 760px a three-column table; on phones each period stacks its pair.
 */
export function BestWorstCard({
  periods,
  className,
}: {
  periods: readonly BestWorstPeriod[];
  className?: string;
}) {
  const t = useTranslations("Insights.bestWorst");
  const shown = periods.filter((p) => (p.best && p.worst) || p.staleMessage);
  if (shown.length === 0) return null;

  return (
    <BentoBox title={t("title")} className={className}>
      <div role="table" aria-label={t("title")} className="grid">
        <div
          role="row"
          className="grid grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)] gap-x-4 pb-2 text-body-sm font-semibold uppercase tracking-label text-muted-foreground max-tab:sr-only"
        >
          <span role="columnheader">{t("period")}</span>
          <span role="columnheader">{t("best")}</span>
          <span role="columnheader">{t("worst")}</span>
        </div>
        {shown.map((p) => (
          <div
            key={p.key}
            role="row"
            className="grid gap-x-4 gap-y-2 border-t border-line py-2.5 tab:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)] tab:items-center"
          >
            <span role="rowheader" className="flex items-baseline gap-2 tab:grid tab:gap-0.5">
              <span className="text-body font-medium">{p.label}</span>
              {p.tag && (
                <span className="w-fit rounded-pill px-2 text-body-sm text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
                  {p.tag}
                </span>
              )}
            </span>
            {p.best && p.worst ? (
              <>
                <span role="cell" className="grid min-w-0 gap-1">
                  <span className="text-body-sm text-muted-foreground tab:sr-only">
                    {t("best")}
                  </span>
                  <MoverCell mover={p.best} />
                </span>
                <span role="cell" className="grid min-w-0 gap-1">
                  <span className="text-body-sm text-muted-foreground tab:sr-only">
                    {t("worst")}
                  </span>
                  <MoverCell mover={p.worst} />
                </span>
              </>
            ) : (
              <span role="cell" className="text-body-sm text-muted-foreground tab:col-span-2">
                {p.staleMessage}
              </span>
            )}
          </div>
        ))}
      </div>
      <BoxNote>{t("note")}</BoxNote>
    </BentoBox>
  );
}
