"use client";

import Decimal from "decimal.js";
import { DepotCodeLegend } from "@/components/depot-code";
import { gainScaleTop, SHADE_CLASS, type ShadeBasis } from "@/lib/holdings-map/shade";
import { cn } from "@/lib/utils";
import { formatPct } from "./logic";
import type { MapData } from "./model";
import type { MapText } from "./use-map-text";

const SWATCH = "block h-3 w-4.5 rounded-[3px]";

/**
 * The legend under the map (DESIGN.md "Holdings map"): the loss and gain scale with the basis
 * named, cash, valued at cost, and the depot code key.
 */
export function MapLegend({
  basis,
  codePortfolios,
  text,
}: {
  basis: ShadeBasis;
  codePortfolios: MapData["codePortfolios"];
  text: MapText;
}) {
  const top = formatPct(new Decimal(gainScaleTop(basis)), text.locale);
  return (
    <div
      role="group"
      aria-label={text.t("legend")}
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-body-sm text-muted-foreground"
    >
      <span className="flex items-center gap-0.5 whitespace-nowrap">
        {(["loss-3", "loss-2", "loss-1"] as const).map((s) => (
          <i key={s} aria-hidden className={cn(SWATCH, SHADE_CLASS[s])} />
        ))}
        <span className="ml-1.5">{text.t("loss")}</span>
      </span>
      <span className="flex items-center gap-0.5 whitespace-nowrap">
        {(["gain-1", "gain-2", "gain-3", "gain-4", "gain-5"] as const).map((s) => (
          <i key={s} aria-hidden className={cn(SWATCH, SHADE_CLASS[s])} />
        ))}
        <span className="ml-1.5">{text.t("gainScale", { basis: text.basisLabel, top })}</span>
      </span>
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        <i aria-hidden className={cn(SWATCH, SHADE_CLASS.cash)} />
        {text.t("cashKey")}
      </span>
      <span className="flex items-center gap-1.5">
        <i aria-hidden className={cn(SWATCH, "shrink-0", SHADE_CLASS.unmeasured)} />
        {text.t("unmeasuredKey")}
      </span>
      <DepotCodeLegend portfolios={codePortfolios} />
    </div>
  );
}
