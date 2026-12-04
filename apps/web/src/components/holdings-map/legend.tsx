"use client";

import Decimal from "decimal.js";
import { DepotCodeLegend } from "@/components/depot-code";
import { gainScaleTop, SHADE_CLASS, type ShadeBasis } from "@/lib/holdings-map/shade";
import { cn } from "@/lib/utils";
import { BASES, BASIS_KEY, formatPct } from "./logic";
import type { MapData } from "./model";
import type { MapText } from "./use-map-text";

const SWATCH = "block h-3 w-4.5 rounded-xs";

/**
 * Text that changes with the colour switch, laid out in the space of its longest variant: every
 * variant is stacked in one grid cell and only the current one is visible, so switching never
 * re-wraps the line and the box keeps its size (DESIGN.md "The Stable Box Rule").
 */
export function ReserveText<T extends string>({
  current,
  variants,
  render,
}: {
  current: T;
  variants: readonly T[];
  render: (v: T) => React.ReactNode;
}) {
  return (
    <span className="inline-grid">
      {variants.map((v) => (
        <span
          key={v}
          aria-hidden={v === current ? undefined : true}
          className={cn("col-start-1 row-start-1", v !== current && "invisible")}
        >
          {render(v)}
        </span>
      ))}
    </span>
  );
}

/**
 * The legend under the map (DESIGN.md "Holdings map"): the loss and gain scale with the basis
 * named, cash, valued at cost, and the depot code key (left out when `codePortfolios` is empty:
 * one depot in scope, no codes on the map).
 */
export function MapLegend({
  basis,
  codePortfolios,
  shown,
  text,
}: {
  basis: ShadeBasis;
  codePortfolios: MapData["codePortfolios"];
  /** The depots on the map: the key names only their owners and countries. */
  shown?: readonly string[];
  text: MapText;
}) {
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
      <span className="flex items-center gap-0.5">
        {(["gain-1", "gain-2", "gain-3", "gain-4", "gain-5"] as const).map((s) => (
          <i key={s} aria-hidden className={cn(SWATCH, "shrink-0", SHADE_CLASS[s])} />
        ))}
        <span className="ml-1.5">
          <ReserveText
            current={basis}
            variants={BASES}
            render={(b) =>
              text.t("gainScale", {
                basis: text.t(BASIS_KEY[b]),
                top: formatPct(new Decimal(gainScaleTop(b)), text.locale),
              })
            }
          />
        </span>
      </span>
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        <i aria-hidden className={cn(SWATCH, SHADE_CLASS.cash)} />
        {text.t("cashKey")}
      </span>
      <span className="flex items-center gap-1.5">
        <i aria-hidden className={cn(SWATCH, "shrink-0", SHADE_CLASS.unmeasured)} />
        {text.t("unmeasuredKey")}
      </span>
      {codePortfolios.length > 0 && <DepotCodeLegend portfolios={codePortfolios} shown={shown} />}
    </div>
  );
}
