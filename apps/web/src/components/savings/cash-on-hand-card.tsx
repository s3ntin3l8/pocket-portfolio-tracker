import { useTranslations } from "next-intl";
import { Coins } from "lucide-react";
import { BentoBox } from "@/components/holdings/bento-box";
import { BrokerageIcon } from "@/components/brokerage-icon";
import { formatMoney } from "@/lib/utils";

/** Assumed money-market annual return used for the idle-cash nudge estimate —
 *  stated explicitly in the copy so it reads as an assumption, not a quote. */
const ASSUMED_IDLE_RATE = 0.04;

/**
 * "Cash on hand": idle balances the portfolio(s) currently carry, one row per
 * currency. `loadHoldings()`'s `cash` is only per-currency (not per brokerage
 * account, unlike the design mock's per-account rows), so this card is
 * deliberately scoped to what that data actually supports — see the PR report
 * for why. Each row reuses `BrokerageIcon`'s monogram/tint fallback (passing the
 * currency code through it) rather than inventing new badge-color logic.
 */
export function CashOnHandCard({
  cash,
  locale,
  tone,
  className,
}: {
  cash: Record<string, string>;
  locale: string;
  /** `side`: the quiet box of a report's side column. */
  tone?: "main" | "side";
  className?: string;
}) {
  const t = useTranslations("Savings");

  const entries = Object.entries(cash).filter(([, v]) => Number(v) > 0);
  if (entries.length === 0) return null;

  const totalLabel = entries
    .map(([ccy, amount]) => formatMoney(Number(amount), ccy, locale))
    .join(" · ");
  const idleEstimateLabel = entries
    .map(([ccy, amount]) => formatMoney(Number(amount) * ASSUMED_IDLE_RATE, ccy, locale))
    .join(" · ");
  const rateLabel = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(ASSUMED_IDLE_RATE);

  return (
    <BentoBox title={t("cashOnHandTitle")} tone={tone} className={className}>
      <div className="-mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-body-sm text-muted-foreground">{t("cashOnHandSubtitle")}</p>
        <p className="tabular shrink-0 text-display font-light">{totalLabel}</p>
      </div>

      <div className="flex flex-col">
        {entries.map(([ccy, amount]) => (
          <div key={ccy} className="flex items-center gap-3 border-t border-line py-2.5">
            <BrokerageIcon brokerage={ccy} className="size-9 rounded-tile" />
            <div className="min-w-0 flex-1">
              <p className="text-body font-medium">{ccy}</p>
              <p className="text-body-sm text-muted-foreground">{t("cashMeta")}</p>
            </div>
            <p className="tabular shrink-0 text-body font-medium">
              {formatMoney(Number(amount), ccy, locale)}
            </p>
          </div>
        ))}
      </div>

      {/* The idle-cash nudge: a note on the raised surface, ink and muted (no accent). */}
      <div className="flex items-start gap-2.5 rounded-tile bg-muted p-3">
        <Coins aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p className="text-body-sm text-muted-foreground">
          <span className="font-medium text-foreground">
            {t("cashNudgeLead", { amount: totalLabel })}
          </span>{" "}
          {t("cashNudgeSuggestion", { rate: rateLabel, amount: idleEstimateLabel })}
        </p>
      </div>
    </BentoBox>
  );
}
