import { useLocale, useTranslations } from "next-intl";
import type { HoldingValuation } from "@portfolio/api-client";
import { BoxHeading } from "@/components/holdings/bento-box";
import { DepotCode } from "@/components/depot-code";
import { DepotOwnerLine } from "@/components/holdings/ranked-depots-box";
import { GainFigure } from "@/components/gain-figure";
import { KvRow } from "@/components/instrument/kv-row";
import { fxPartial, noDisplayFigures } from "@/lib/fx-missing";
import { mixedCostCurrency, type InstrumentDepot } from "@/lib/instrument-position";
import { toneOf } from "@/lib/tone";
import { formatMoney, formatPercent, formatPercentPoints, formatSignedMoney } from "@/lib/utils";

/** A quantity at full precision (crypto and fund units carry up to 8 decimals), grams marked. */
function formatQty(quantity: string, unit: string | null | undefined, locale: string): string {
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(Number(quantity));
  return unit === "grams" ? `${n} g` : n;
}

/** One figure with its label above it: the position box's quantity, average cost and weight. */
function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid min-w-0 content-start">
      <dt className="truncate text-body-sm text-muted-foreground">{label}</dt>
      <dd className="tabular whitespace-nowrap text-lg font-normal">{value}</dd>
    </div>
  );
}

/**
 * The position box's body (the agreed sketch): "Your position", the market value as the box's
 * one large figure, the unrealized gain vs cost of holdings, quantity / average cost / portfolio
 * weight, the depots that hold it (code, name, owner and country) and the cost basis in the trade
 * currency with its value in the display currency at today's rate.
 *
 * A holding valued at cost or without an FX rate has no measured gain: the gain reads "—" with
 * the reason, never a green zero (DESIGN.md "The Basis Rule"). A merged row partly at cost keeps
 * its real gain and says it is only partly measured.
 */
export function InstrumentPositionBody({
  holding,
  depots,
  displayCurrency,
  instrumentCurrency,
  portfolioWeight,
  unit,
}: {
  /** The scope's open position, or null when the scope does not hold it. */
  holding: HoldingValuation | null;
  depots: readonly InstrumentDepot[];
  displayCurrency: string;
  instrumentCurrency: string;
  /** Market value over the scope's total market value (0–1), or null. */
  portfolioWeight: number | null;
  unit?: string | null;
}) {
  const t = useTranslations("Instrument");
  const th = useTranslations("Holdings");
  const locale = useLocale();

  if (!holding || Number(holding.quantity) === 0) {
    return (
      <div className="grid gap-1 border-t border-line pt-3">
        <BoxHeading>{t("position")}</BoxHeading>
        <p className="font-medium">{t("noPosition")}</p>
        <p className="text-body-sm text-muted-foreground">{t("noPositionBody")}</p>
      </div>
    );
  }

  const noFx = noDisplayFigures(holding);
  const unmeasured = Boolean(holding.valuedAtCost) || noFx;
  const value = holding.marketValueDisplay !== null ? Number(holding.marketValueDisplay) : null;
  const pnl =
    !unmeasured && holding.unrealizedPnLDisplay !== null
      ? Number(holding.unrealizedPnLDisplay)
      : null;
  const cost = holding.costBasisDisplay !== null ? Number(holding.costBasisDisplay) : null;
  const pnlPct = pnl !== null && cost !== null && cost !== 0 ? pnl / cost : null;
  const costCurrency = holding.costCurrency ?? holding.currency ?? instrumentCurrency;
  // Depots that bought in different currencies: the merged native cost basis and average cost
  // add unlike currencies, so only the display-currency cost (converted per depot) is shown.
  const mixed = Boolean(holding.costCurrencyMixed) || mixedCostCurrency(depots);

  return (
    <div className="grid gap-3">
      <BoxHeading>{t("position")}</BoxHeading>
      <div className="@container grid gap-1 border-t border-line pt-2">
        <span className="text-body-sm text-muted-foreground">{t("marketValueLabel")}</span>
        <p className="tabular whitespace-nowrap text-display font-light @xs:text-hero">
          {value !== null ? formatMoney(value, displayCurrency, locale) : "—"}
        </p>
        {unmeasured ? (
          <p className="text-body-sm text-muted-foreground">
            <span className="tabular font-semibold" aria-hidden>
              —
            </span>{" "}
            {noFx ? th("fxMissingTooltip") : th("valuedAtCostTooltip")}
          </p>
        ) : (
          <GainFigure
            amount={pnl !== null ? formatSignedMoney(pnl, displayCurrency, locale) : "—"}
            pct={pnlPct !== null ? formatPercent(pnlPct, locale) : null}
            tone={toneOf(pnl)}
            basis="cost"
            amountClassName="whitespace-nowrap text-body font-semibold"
            pctClassName="whitespace-nowrap text-body font-semibold"
          />
        )}
        {holding.valuedAtCostPartial && (
          <p className="text-body-sm text-muted-foreground">{t("partlyAtCost")}</p>
        )}
        {fxPartial(holding) && (
          <p className="text-body-sm text-muted-foreground">{t("partlyNoFx")}</p>
        )}
      </div>
      <dl className="grid grid-cols-[repeat(3,minmax(0,auto))] justify-between gap-x-4">
        <Figure label={t("quantityLabel")} value={formatQty(holding.quantity, unit, locale)} />
        <Figure
          label={t("avgCostLabel")}
          value={mixed ? "—" : formatMoney(Number(holding.avgCost), costCurrency, locale)}
        />
        <Figure
          label={t("portfolioWeightLabel")}
          value={
            portfolioWeight !== null ? formatPercentPoints(portfolioWeight * 100, locale, 1) : "—"
          }
        />
      </dl>
      <dl className="grid">
        {depots.length > 0 && (
          <KvRow label={t("heldIn")}>
            <ul className="grid gap-1.5">
              {depots.map((d) => (
                <li key={d.portfolioId} className="grid justify-items-end">
                  <span className="flex min-w-0 items-center gap-2">
                    <DepotCode code={d.code} />
                    <span className="truncate">{d.name}</span>
                  </span>
                  <span className="text-body-sm font-normal text-muted-foreground">
                    <DepotOwnerLine depot={d} />
                    {depots.length > 1 && d.quantity !== null && (
                      <>
                        {" · "}
                        {formatQty(d.quantity, unit, locale)}
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </KvRow>
        )}
        <KvRow
          label={t("costBasisLabel")}
          note={
            !mixed && cost !== null && costCurrency !== displayCurrency
              ? t("atTodaysRate", { amount: formatMoney(cost, displayCurrency, locale) })
              : undefined
          }
        >
          {mixed
            ? cost !== null
              ? formatMoney(cost, displayCurrency, locale)
              : "—"
            : formatMoney(Number(holding.costBasis), costCurrency, locale)}
        </KvRow>
      </dl>
    </div>
  );
}
