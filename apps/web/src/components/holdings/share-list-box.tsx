import { useLocale, useTranslations } from "next-intl";
import { BentoBox, ShareBar, ShareSwatch } from "@/components/holdings/bento-box";
import { formatMoney, formatPercentPoints } from "@/lib/utils";

export interface ShareListRow {
  key: string;
  label: string;
  /** Display-currency value (decimal string or number). */
  value: string | number;
  /** Share in percent points. */
  pct: number;
  /** The part of the value that is valued at cost (no market price), when there is one. */
  atCost?: string;
}

/**
 * A share list box (Currencies, Asset types, Regions): an ink bar, then one row per entry with
 * its swatch, exact value and share. Rows arrive largest first.
 */
export function ShareListBox({
  title,
  rows,
  currency,
  className,
}: {
  title: string;
  rows: readonly ShareListRow[];
  currency: string;
  className?: string;
}) {
  const locale = useLocale();
  const t = useTranslations("HoldingsBento");
  return (
    <BentoBox title={title} className={className}>
      <ShareBar segments={rows.map((r) => ({ key: r.key, value: Number(r.value) }))} />
      <ul className="grid gap-0.5">
        {rows.map((r, i) => (
          <li
            key={r.key}
            className="grid min-h-7 grid-cols-[minmax(0,1fr)_auto_3.5rem] items-baseline gap-3 text-body tabular"
          >
            <span className="flex min-w-0 items-center gap-2">
              <ShareSwatch index={i} />
              <span className="truncate" title={r.label}>
                {r.label}
              </span>
            </span>
            <span className="whitespace-nowrap text-right font-medium">
              {formatMoney(Number(r.value), currency, locale)}
            </span>
            <span className="whitespace-nowrap text-right text-muted-foreground">
              {formatPercentPoints(r.pct, locale, 1)}
            </span>
            {r.atCost && (
              <span className="col-span-3 -mt-1 pl-[1.125rem] text-body-sm text-muted-foreground">
                {t("atCostPart", { amount: formatMoney(Number(r.atCost), currency, locale) })}
              </span>
            )}
          </li>
        ))}
      </ul>
    </BentoBox>
  );
}
