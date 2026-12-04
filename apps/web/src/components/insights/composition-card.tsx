"use client";

import { useState } from "react";
import { ChevronLeft } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { BentoBox, ShareBar, ShareSwatch } from "@/components/holdings/bento-box";
import { TargetDialog } from "@/components/allocation/target-dialog";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { getDrillDownInstruments, type DrillDownDimension } from "@/lib/sector-drilldown";
import { cn, formatMoney, formatPercentPoints } from "@/lib/utils";
import type { AllocationBreakdown, AllocationSlice, HoldingValuation } from "@portfolio/api-client";

const DIMENSIONS = [
  { key: "asset_class", tab: "allocationTabClass", by: "byAssetClass" },
  { key: "currency", tab: "allocationTabCurrency", by: "byCurrency" },
  { key: "region", tab: "allocationTabRegion", by: "byRegion" },
  { key: "country", tab: "allocationTabCountry", by: "byCountry" },
  { key: "sector", tab: "allocationTabSector", by: "bySector" },
  { key: "industry", tab: "allocationTabIndustry", by: "byIndustry" },
] as const satisfies readonly {
  key: DrillDownDimension;
  tab: string;
  by: keyof AllocationBreakdown;
}[];

type Dimension = (typeof DIMENSIONS)[number]["key"];

interface Row {
  key: string;
  label: string;
  value: number;
  pct: number;
}

/** A decimal-string slice value as a number, negatives clamped to 0 (display only). */
const positive = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * The share list of a composition view: an ink share bar, then the groups in columns (as many as
 * fit at 17rem), each with its swatch, exact value and share. With `onOpen` a row is a button
 * that opens the group's positions.
 */
function ShareRows({
  rows,
  currency,
  onOpen,
  openLabel,
}: {
  rows: readonly Row[];
  currency: string;
  onOpen?: (key: string) => void;
  /** A screen-reader prefix that names what a row button does ("Show the positions in"). */
  openLabel?: string;
}) {
  const locale = useLocale();
  if (rows.length === 0) return <p className="text-body-sm text-muted-foreground">—</p>;
  return (
    <>
      <ShareBar segments={rows.map((r) => ({ key: r.key, value: r.value }))} className="h-3" />
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-x-10">
        {rows.map((r, i) => {
          const body = (
            <>
              {openLabel && <span className="sr-only">{openLabel} </span>}
              <span className="flex min-w-0 items-center gap-2">
                <ShareSwatch index={i} />
                <span className="truncate" title={r.label}>
                  {r.label}
                </span>
              </span>
              <span className="whitespace-nowrap text-right font-medium">
                {formatMoney(r.value, currency, locale)}
              </span>
              <span className="whitespace-nowrap text-right text-muted-foreground">
                {formatPercentPoints(r.pct, locale, 1)}
              </span>
            </>
          );
          const cls =
            "grid min-h-hit w-full grid-cols-[minmax(0,1fr)_auto_3.5rem] items-center gap-3 border-t border-line text-left text-body tabular";
          return (
            <li key={r.key} className="min-w-0">
              {onOpen ? (
                <button
                  type="button"
                  onClick={() => onOpen(r.key)}
                  className={cn(
                    cls,
                    "cursor-pointer hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  )}
                >
                  {body}
                </button>
              ) : (
                <div className={cls}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/**
 * Composition (sketch "Composition"): the allocation by class, currency, region, country, sector
 * or industry, picked with a segmented switch (a native picker where the six options do not fit:
 * below the 72rem desktop column). Each view is an ink
 * share bar and the groups with value and share; a group opens the positions in it (back with
 * "‹ All"). "Set targets" opens the target dialog for the dimension in view.
 */
export function CompositionCard({
  allocation,
  currency,
  holdings,
  portfolioId,
  className,
}: {
  allocation: AllocationBreakdown;
  currency: string;
  holdings?: HoldingValuation[];
  portfolioId?: string;
  className?: string;
}) {
  const t = useTranslations("Insights.composition");
  const td = useTranslations("Dashboard");
  const ta = useTranslations("AssetClass");
  const tr = useTranslations("Region");

  const [dimension, setDimension] = useState<Dimension>("asset_class");
  const [opened, setOpened] = useState<string | null>(null);

  const labelOf = (dim: Dimension, key: string) =>
    dim === "asset_class"
      ? (ta as (k: string) => string)(key)
      : dim === "region"
        ? (tr as (k: string) => string)(key)
        : key;
  const rowsOf = (dim: (typeof DIMENSIONS)[number]): Row[] =>
    (allocation[dim.by] as AllocationSlice[])
      .map((s) => ({
        key: s.key,
        label: labelOf(dim.key, s.key),
        value: positive(s.value),
        pct: s.pct,
      }))
      .filter((s) => s.value > 0);

  const current = DIMENSIONS.find((d) => d.key === dimension)!;
  const rows = rowsOf(current);
  const dimensionLabel = td(current.tab);
  const change = (next: Dimension) => {
    setDimension(next);
    setOpened(null);
  };

  const openedRow = opened ? rows.find((r) => r.key === opened) : undefined;
  const drill =
    openedRow && holdings
      ? getDrillDownInstruments(holdings, dimension, openedRow.key).map((i) => ({
          key: i.key,
          label: i.name,
          value: i.value,
          pct: 0,
        }))
      : null;
  const drillTotal = drill?.reduce((a, r) => a + r.value, 0) ?? 0;

  const controls = (
    <div className="flex min-w-0 items-center gap-2 max-tab:w-full">
      <ToggleGroup
        value={dimension}
        onValueChange={change}
        aria-label={t("view")}
        className="hidden @min-[72rem]:inline-flex"
      >
        {DIMENSIONS.map((d) => (
          <ToggleGroupItem key={d.key} value={d.key}>
            {td(d.tab)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Select
        aria-label={t("view")}
        value={dimension}
        onChange={(e) => change(e.target.value as Dimension)}
        className="min-w-0 flex-1 tab:w-56 tab:flex-none @min-[72rem]:hidden"
      >
        {DIMENSIONS.map((d) => (
          <option key={d.key} value={d.key}>
            {td(d.tab)}
          </option>
        ))}
      </Select>
      <TargetDialog
        portfolioId={portfolioId}
        dimension={dimension}
        dimensionLabel={dimensionLabel}
        slices={rows.map((r) => ({ key: r.key, label: r.label, actualPct: r.pct }))}
        trigger={
          <Button variant="outline" size="sm" className="shrink-0">
            {t("setTargets")}
          </Button>
        }
      />
    </div>
  );

  const concentration = td(
    allocation.concentration.label === "diversified"
      ? "concentrationDiversified"
      : allocation.concentration.label === "moderate"
        ? "concentrationModerate"
        : "concentrationConcentrated",
  );

  return (
    <BentoBox title={t("title")} className={className}>
      <div className="-mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <span className="w-fit rounded-pill px-2.5 text-body-sm text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
          {concentration}
        </span>
        {controls}
      </div>

      {drill && openedRow ? (
        <div className="grid gap-3">
          <button
            type="button"
            onClick={() => setOpened(null)}
            className="flex min-h-hit w-fit cursor-pointer items-center gap-1 text-body font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ChevronLeft className="size-4" aria-hidden />
            <span>{t("all")}</span>
            <span className="text-muted-foreground">· {openedRow.label}</span>
          </button>
          <ShareRows
            rows={drill.map((r) => ({
              ...r,
              pct: drillTotal > 0 ? (r.value / drillTotal) * 100 : 0,
            }))}
            currency={currency}
          />
        </div>
      ) : (
        <div className="grid gap-3">
          <h3 className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
            {t("groups", { dimension: dimensionLabel, count: rows.length })}
          </h3>
          <ShareRows
            rows={rows}
            currency={currency}
            onOpen={holdings ? setOpened : undefined}
            openLabel={holdings ? t("openGroup") : undefined}
          />
        </div>
      )}
    </BentoBox>
  );
}
