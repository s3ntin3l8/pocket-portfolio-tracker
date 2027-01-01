import { useTranslations } from "next-intl";
import { Coins } from "lucide-react";
import { Decimal } from "decimal.js";
import { BentoBox } from "@/components/holdings/bento-box";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { BrokerageIcon } from "@/components/brokerage-icon";
import { DepotName } from "@/components/transactions-table/row-parts";
import type { DepotCode } from "@/lib/holdings-map/depot-code";
import { formatMoney } from "@/lib/utils";

/** Assumed money-market annual return used for the idle-cash nudge estimate —
 *  stated explicitly in the copy so it reads as an assumption, not a quote. */
const ASSUMED_IDLE_RATE = 0.04;

/** One depot's cash in one currency, valued in the display currency (`/networth`
 *  `byPortfolio[].cashDisplay` / `idleCashDisplay`). */
export interface CashDepotRow {
  depotId: string;
  /** The shared depot code (same as on every other page), when known. */
  code?: DepotCode;
  name: string;
  /** The currency the balance is held in (the `cashDisplay` key). */
  currency: string;
  /** The balance converted into the display currency (decimal string). */
  amount: string;
  /** Cash inside the depot's boundary: part of its value and contribution, never idle. */
  cashCounted: boolean;
  /** The depot's stored annual interest rate in percent (`cashInterestRatePct`, stated by the
   *  user), the same for every currency of the depot. A label only; null when none is set. */
  ratePct?: string | null;
}

/**
 * "Cash on hand": one row per depot and currency with a positive balance. Cash inside a
 * savings depot (`cashCounted`) is part of that depot's value, so only cash outside the
 * boundary feeds the idle-money nudge. A rate is shown only for a depot with a stored one; it
 * is never estimated and enters no figure.
 * Producers: `cashDisplay` carries inside-boundary cash and `idleCashDisplay` the cash of a
 * `cashCounted = false` depot, on both `/networth`'s `byPortfolio[]` and
 * `/portfolios/:id/summary`; `savingsCashOf` maps both into rows, the idle ones with
 * `cashCounted: false`.
 */
export function CashOnHandCard({
  rows,
  displayCurrency,
  fxMissingCurrencies,
  locale,
  tone,
  className,
}: {
  rows: CashDepotRow[];
  /** The currency every row's `amount` is valued in. */
  displayCurrency: string;
  /** Cash in these currencies has no FX rate and is left out of the rows. */
  fxMissingCurrencies?: string[];
  locale: string;
  /** `side`: the quiet box of a report's side column. */
  tone?: "main" | "side";
  className?: string;
}) {
  const t = useTranslations("Savings");

  const visible = rows.filter((r) => Number(r.amount) > 0);
  if (visible.length === 0) {
    return fxMissingCurrencies?.length ? (
      <BentoBox title={t("cashOnHandTitle")} tone={tone} className={className}>
        <FxMissingBanner currencies={fxMissingCurrencies} />
      </BentoBox>
    ) : null;
  }

  const sum = (list: CashDepotRow[]) => list.reduce((acc, r) => acc.plus(r.amount), new Decimal(0));
  const money = (d: Decimal) => formatMoney(d.toNumber(), displayCurrency, locale);

  const idle = visible.filter((r) => !r.cashCounted);
  const idleTotal = sum(idle);
  const pct = (v: number | string) =>
    new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(
      Number(v) / 100,
    );
  const rateLabel = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(ASSUMED_IDLE_RATE);

  return (
    <BentoBox title={t("cashOnHandTitle")} tone={tone} className={className}>
      <div className="-mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-body-sm text-muted-foreground">{t("cashOnHandSubtitle")}</p>
        <p className="tabular shrink-0 text-display font-light">{money(sum(visible))}</p>
      </div>

      <FxMissingBanner currencies={fxMissingCurrencies} />

      <div className="flex flex-col">
        {visible.map((r) => (
          <div
            key={`${r.depotId}:${r.currency}`}
            className="flex items-center gap-3 border-t border-line py-2.5"
          >
            <BrokerageIcon brokerage={r.currency} className="size-9 rounded-tile" />
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 items-center gap-1.5 text-body font-medium">
                <DepotName name={r.name} code={r.code} />
                <span className="shrink-0">· {r.currency}</span>
              </p>
              <p className="text-body-sm text-muted-foreground">
                {r.cashCounted ? t("cashMetaInside") : t("cashMetaOutside")}
                {r.ratePct != null && Number(r.ratePct) > 0 && (
                  <> · {t("cashEarns", { rate: pct(r.ratePct) })}</>
                )}
              </p>
            </div>
            <p className="tabular shrink-0 text-body font-medium">
              {formatMoney(Number(r.amount), displayCurrency, locale)}
            </p>
          </div>
        ))}
      </div>

      {/* The idle-cash nudge: only cash outside the boundary; savings-depot cash is never idle. */}
      {idleTotal.gt(0) && (
        <div className="flex items-start gap-2.5 rounded-tile bg-muted p-3">
          <Coins aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p className="text-body-sm text-muted-foreground">
            <span className="font-medium text-foreground">
              {t("cashNudgeLead", { amount: money(idleTotal) })}
            </span>{" "}
            {t("cashNudgeSuggestion", {
              rate: rateLabel,
              amount: money(idleTotal.times(ASSUMED_IDLE_RATE)),
            })}
          </p>
        </div>
      )}
    </BentoBox>
  );
}
