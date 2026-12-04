import { useTranslations } from "next-intl";
import { BentoBox } from "@/components/holdings/bento-box";

/**
 * Where the holdings map goes (DESIGN.md "Holdings map"): a box of the map's final size with
 * its heading and a neutral placeholder. The map component replaces this file's contents; the
 * page places the box on the grid.
 */
export function HoldingsMapSlot() {
  const t = useTranslations("HoldingsBento");
  return (
    <BentoBox title={t("map")} className="h-full">
      <div
        data-testid="holdings-map-placeholder"
        className="flex min-h-[clamp(34rem,160vw,41rem)] flex-1 items-center justify-center rounded-strip bg-card-2 p-4 text-center text-body-sm text-muted-foreground tab:min-h-[clamp(26rem,58vw,44rem)] @min-[72rem]:min-h-[max(24rem,min(calc(100vh-31rem),38rem))]"
      >
        {t("mapPlaceholder")}
      </div>
    </BentoBox>
  );
}
