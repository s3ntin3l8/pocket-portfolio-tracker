import { InstrumentLogo } from "@/components/instrument-logo";
import { SHADE_CLASS, type Shade } from "@/lib/holdings-map/shade";
import { cn } from "@/lib/utils";

/**
 * A position row's logo (DESIGN.md "Position row"): the instrument's logo in a rounded square,
 * in greyscale (colour is reserved for gain/loss and the depot code), with the position's map
 * shade as a tab on its left edge. Without a logo the monogram shows, unchanged. Decorative:
 * the row prints the gain the tab shades, so the tab is never the only carrier of it.
 */
export function PositionLogo({
  label,
  symbol,
  market,
  assetClass,
  shade,
  className,
  transitionName,
}: {
  label: string;
  symbol?: string | null;
  market?: string | null;
  assetClass?: string | null;
  /** The heat tab's shade (`shadeFor(row, basis)`); no tab when omitted. */
  shade?: Shade | null;
  className?: string;
  /** Passed to {@link InstrumentLogo} for the holdings-row → instrument-header morph. */
  transitionName?: string;
}) {
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 overflow-hidden rounded-sm [&_img]:grayscale",
        className,
      )}
      data-shade={shade ?? undefined}
      aria-hidden
    >
      <InstrumentLogo
        label={label}
        symbol={symbol}
        market={market}
        assetClass={assetClass}
        transitionName={transitionName}
      />
      {shade ? (
        <span
          data-testid="heat-tab"
          className={cn("absolute inset-y-0 left-0 w-1", SHADE_CLASS[shade])}
        />
      ) : null}
    </span>
  );
}
