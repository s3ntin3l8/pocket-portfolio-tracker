import { useLocale, useTranslations } from "next-intl";
import type { NetWorth } from "@portfolio/api-client";
import { BentoBox, ShareBar, ShareSwatch } from "@/components/holdings/bento-box";
import { GainExplainer } from "@/components/gain-explainer";
import { GainFigure } from "@/components/gain-figure";
import { countryName, type CountrySlice } from "@/lib/holdings-bento";
import { toneClass, toneOf } from "@/lib/tone";
import {
  cn,
  formatMoney,
  formatNetWorth,
  formatPercent,
  formatPercentPoints,
  formatSignedMoney,
} from "@/lib/utils";

/**
 * The Total box: the scope's one hero figure (`formatNetWorth`), the gain vs cost of holdings
 * through `GainFigure` with its explainer, today's move, how many people, depots and positions
 * it covers, and the split by the depots' country. The hero steps down to the display size when
 * the box is narrower than 20rem, so a long currency (IDR) never clips at 1200px.
 */
export function HouseholdTotalBox({
  summary,
  title,
  countries,
  counts,
  subject,
  subline,
  facts,
  action,
  className,
}: {
  summary: NetWorth;
  title: string;
  countries: readonly CountrySlice[];
  /** Shown on the household scope only. */
  counts?: { people: number; depots: number; positions: number };
  /** What the total is of, under the heading: the depot (code and name) or the person. */
  subject?: React.ReactNode;
  /** A muted line under the figures in place of `counts` ("Owner · Country", "2 depots · …"). */
  subline?: React.ReactNode;
  /** Label and value rows at the foot of the box (one depot: positions, cash, last sync). */
  facts?: readonly { label: string; value: string }[];
  /** Right of the heading, e.g. one depot's "Depot settings". */
  action?: React.ReactNode;
  className?: string;
}) {
  const t = useTranslations("HoldingsBento");
  const tDepot = useTranslations("DepotCode");
  const locale = useLocale();
  const currency = summary.displayCurrency;

  const unrealized = Number(summary.totalUnrealizedPnL);
  const cost = Number(summary.totalCost);
  const day = Number(summary.totalDayChange);
  // The day's move over the prior close's book value (securities without a previous close add
  // nothing to either figure); a non-positive base has no percentage.
  const dayBase = Number(summary.totalMarketValue) - day;
  const dayTone = toneOf(day);

  return (
    <BentoBox title={title} aside={action} className={className}>
      {subject && (
        <div className="-mt-1 flex min-w-0 items-center gap-2 font-medium">{subject}</div>
      )}
      <div className="@container flex flex-col gap-2">
        <p className="tabular whitespace-nowrap text-display font-light @xs:text-hero">
          {formatNetWorth(summary.netWorth, currency, locale)}
        </p>
        <GainFigure
          amount={formatSignedMoney(unrealized, currency, locale)}
          pct={cost > 0 ? formatPercent(unrealized / cost, locale) : null}
          tone={toneOf(unrealized)}
          basis="cost"
          amountClassName="whitespace-nowrap"
          pctClassName="whitespace-nowrap"
        />
        {summary.gain && <GainExplainer gain={summary.gain} />}
        <p className="tabular flex flex-wrap items-baseline gap-x-2 text-body-sm">
          <span className={cn("whitespace-nowrap font-semibold", toneClass(dayTone))}>
            {formatSignedMoney(day, currency, locale)}
          </span>
          {dayBase > 0 && (
            <span className={cn("whitespace-nowrap font-semibold", toneClass(dayTone))}>
              {formatPercent(day / dayBase, locale)}
            </span>
          )}
          <span className="whitespace-nowrap text-muted-foreground">{t("today")}</span>
        </p>
        {counts && (
          <p className="text-body-sm text-muted-foreground">
            {t("counts", {
              people: counts.people,
              depots: counts.depots,
              positions: counts.positions,
            })}
          </p>
        )}
        {subline && <p className="text-body-sm text-muted-foreground">{subline}</p>}
      </div>
      {facts && facts.length > 0 && (
        <dl className="mt-auto grid gap-0.5 pt-1 text-body-sm">
          {facts.map((f) => (
            <div
              key={f.label}
              className="grid min-h-7 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3"
            >
              <dt className="truncate text-muted-foreground">{f.label}</dt>
              <dd className="tabular whitespace-nowrap text-right font-medium">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {countries.length > 1 && (
        <div className="mt-auto grid gap-2 pt-1">
          <ShareBar
            segments={countries.map((c) => ({
              key: c.country ?? "",
              value: Number(c.value),
            }))}
          />
          <ul className="grid gap-0.5">
            {countries.map((c, i) => {
              const label = c.country ? countryName(c.country, locale) : tDepot("noCountry");
              return (
                <li
                  key={c.country ?? ""}
                  className="grid min-h-7 grid-cols-[minmax(0,1fr)_auto_3.5rem] items-baseline gap-3 text-body-sm tabular"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <ShareSwatch index={i} />
                    <span className="truncate">{label}</span>
                  </span>
                  <span className="whitespace-nowrap text-right font-medium">
                    {formatMoney(Number(c.value), currency, locale)}
                  </span>
                  <span className="whitespace-nowrap text-right text-muted-foreground">
                    {c.share === null ? "—" : formatPercentPoints(c.share, locale, 1)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </BentoBox>
  );
}
