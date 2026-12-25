import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { BasisLabel } from "@/components/basis-label";
import { toneClass, type Tone } from "@/lib/tone";

/**
 * Which denominator a gain is measured against (audit G2):
 * - `cost` — the cost of the holdings still open ("vs cost of holdings"; Holdings rail, sidebar)
 * - `contributed` — net money that crossed the portfolio boundary ("vs net contributed"; Savings)
 */
export type GainBasis = "cost" | "contributed";

/**
 * One gain figure with its basis spelled out. Every gain number in the app goes through this
 * so the same scope can't show differently-based numbers side by side without saying which is
 * which. Takes pre-formatted strings (callers format with `formatSignedMoney`/`formatPercent`)
 * so it renders identically from server and client components.
 *
 * - `stacked` — amount and percent on one line, the basis label underneath (rails, cards).
 *   `basisAction` (the explainer) follows the label: beside it on phones, under it from 760px.
 * - `inline` — percent followed by the basis label on a single line (tight spots: sidebar).
 */
export function GainFigure({
  amount,
  pct,
  tone,
  basis,
  layout = "stacked",
  basisAction,
  amountClassName,
  pctClassName,
  className,
}: {
  amount?: string | null;
  pct?: string | null;
  tone: Tone;
  basis: GainBasis;
  layout?: "stacked" | "inline";
  basisAction?: React.ReactNode;
  amountClassName?: string;
  pctClassName?: string;
  className?: string;
}) {
  const t = useTranslations("Gain");
  const label = basis === "cost" ? t("basisCost") : t("basisContributed");
  const colour = toneClass(tone);

  if (layout === "inline") {
    return (
      <p className={cn("tabular", className)}>
        {pct != null && <span className={cn("font-medium", colour, pctClassName)}>{pct}</span>}
        {pct != null && amount != null && " "}
        {amount != null && (
          <span className={cn("font-medium", colour, amountClassName)}>{amount}</span>
        )}{" "}
        <span className="font-medium text-text-2">{label}</span>
      </p>
    );
  }

  return (
    <div className={className}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        {amount != null && (
          <p className={cn("tabular text-lg font-medium", colour, amountClassName)}>{amount}</p>
        )}
        {pct != null && (
          <p className={cn("tabular text-body-sm font-medium", colour, pctClassName)}>{pct}</p>
        )}
      </div>
      {basisAction ? (
        <div className="max-tab:flex max-tab:items-start">
          <BasisLabel>{label}</BasisLabel>
          {basisAction}
        </div>
      ) : (
        <BasisLabel>{label}</BasisLabel>
      )}
    </div>
  );
}
