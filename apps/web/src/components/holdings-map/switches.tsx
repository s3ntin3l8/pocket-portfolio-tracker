"use client";

import { useTranslations } from "next-intl";
import { Picker } from "@/components/ui/picker";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ShadeBasis } from "@/lib/holdings-map/shade";
import { BASES, BASIS_OPTION_KEY, VIEW_KEY, VIEW_PICK_KEY } from "./logic";
import { MAP_VIEWS, type MapView } from "./model";

/**
 * The Group switch (Depot, Person, Type) and the Colour switch (Vs cost, Today, This year):
 * segmented switches from 760px, pickers below (DESIGN.md "Switches and pickers"). The
 * segmented switches also need the map box itself to be at least 30rem wide (each switch on its
 * own row when the box is narrower than both side by side): in a narrower page column they would
 * not fit, so the pickers stay there too.
 */
export function MapSwitches({
  views = MAP_VIEWS,
  view,
  basis,
  onView,
  onBasis,
}: {
  /** The Group options the scope offers; with one, the Group switch is left out. */
  views?: readonly MapView[];
  view: MapView;
  basis: ShadeBasis;
  onView: (v: MapView) => void;
  onBasis: (b: ShadeBasis) => void;
}) {
  const t = useTranslations("HoldingsMap");
  const grouped = views.length > 1;
  return (
    <>
      <div className="hidden flex-wrap items-center justify-end gap-2 tab:@[30rem]/map:flex">
        {grouped && (
          <ToggleGroup value={view} onValueChange={onView} aria-label={t("groupBy")}>
            <span
              aria-hidden
              className="inline-flex items-center pl-4 pr-1 text-body-sm font-semibold tracking-label text-muted-foreground uppercase"
            >
              {t("group")}
            </span>
            {views.map((v) => (
              <ToggleGroupItem key={v} value={v}>
                {t(VIEW_KEY[v])}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        <ToggleGroup value={basis} onValueChange={onBasis} aria-label={t("colourBy")}>
          <span
            aria-hidden
            className="inline-flex items-center pl-4 pr-1 text-body-sm font-semibold tracking-label text-muted-foreground uppercase"
          >
            {t("colour")}
          </span>
          {BASES.map((b) => (
            <ToggleGroupItem key={b} value={b}>
              {t(BASIS_OPTION_KEY[b])}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="flex w-full gap-2 tab:@[30rem]/map:hidden">
        {grouped && (
          <Picker
            label={t("groupBy")}
            value={view}
            onChange={onView}
            options={views.map((v) => ({ value: v, label: t(VIEW_PICK_KEY[v]) }))}
          />
        )}
        <Picker
          label={t("colourBy")}
          value={basis}
          onChange={onBasis}
          options={BASES.map((b) => ({ value: b, label: t(BASIS_OPTION_KEY[b]) }))}
        />
      </div>
    </>
  );
}
