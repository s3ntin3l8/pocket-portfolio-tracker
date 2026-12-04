import { BackLink } from "@/components/back-button";
import { getTranslations } from "next-intl/server";
import { Pencil } from "lucide-react";
import type { Instrument } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { PositionLogo } from "@/components/position-logo";
import { instrumentLogoTransitionName } from "@/lib/instrument-logo-transition";
import { InstrumentEditDialog } from "@/components/instrument-edit-dialog";
import { cn } from "@/lib/utils";

/**
 * The redesign's back button (DESIGN.md "Buttons": round, 44px, an inset `line-strong` outline),
 * laid over the shared `BackLink` so the scope-preserving link and its label stay one component.
 */
export const ROUND_BACK_CLASS =
  "size-hit rounded-pill border-0 bg-transparent shadow-[inset_0_0_0_1px_var(--line-strong)] before:hidden hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export async function InstrumentBackButton({
  className,
  backHref,
}: {
  className?: string;
  /**
   * Where "back" goes. Defaults to the tab that owns instruments (`/holdings`); a page that
   * knows where the visitor came from passes that route instead, so the link returns them
   * there rather than to the holdings tab (audit R4-G3).
   */
  backHref?: string;
}) {
  const tA11y = await getTranslations("A11y");
  // The "Back to holdings" label only describes the default target - with another target
  // the generic "Back" is the honest name.
  return (
    <BackLink
      href={backHref ?? "/holdings"}
      label={backHref ? tA11y("back") : tA11y("backToHoldings")}
      className={cn(ROUND_BACK_CLASS, className)}
    />
  );
}

/**
 * The instrument's identity, the first row of the position box (the agreed sketch): the round
 * back button, the logo in greyscale (colour is reserved for gain or loss and the depot code),
 * the name as the page's heading, and symbol · asset class · market · currency under it.
 * Admins get the edit button beside the name. The logo keeps its shared-element transition name,
 * so the holdings row still morphs into it.
 */
export async function InstrumentHeader({
  instrument,
  heroName,
  isAdmin,
  backHref,
}: {
  instrument: Instrument;
  heroName: string;
  isAdmin: boolean;
  /** The back target; see {@link InstrumentBackButton}. */
  backHref?: string;
}) {
  const [t, tc] = await Promise.all([getTranslations("Instrument"), getTranslations("AssetClass")]);
  return (
    <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5">
      <InstrumentBackButton backHref={backHref} className="row-span-2" />
      <PositionLogo
        label={instrument.symbol}
        symbol={instrument.symbol}
        market={instrument.market}
        assetClass={instrument.assetClass}
        transitionName={instrumentLogoTransitionName(instrument.id)}
        className="row-span-2 size-[38px] text-body-sm [&>span:first-child]:size-full tab:size-11"
      />
      <div className="flex min-w-0 items-center gap-1">
        <h1 className="min-w-0 truncate text-xl font-medium tab:text-heading">{heroName}</h1>
        {isAdmin && (
          <InstrumentEditDialog instrument={instrument}>
            <Button variant="ghost" size="icon" aria-label={t("edit")} className="-my-2 shrink-0">
              <Pencil className="size-4" />
            </Button>
          </InstrumentEditDialog>
        )}
      </div>
      <p className="col-start-3 min-w-0 truncate text-body-sm text-muted-foreground">
        {[instrument.symbol, tc(instrument.assetClass), instrument.market, instrument.currency]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </div>
  );
}
