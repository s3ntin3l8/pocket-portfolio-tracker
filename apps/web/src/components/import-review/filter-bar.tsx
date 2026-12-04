"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHIP_ACTIVE, CHIP_BASE, CHIP_INACTIVE } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { FOCUS, LABEL, OUTLINE } from "./parts";

/**
 * One filter dimension as toggle chips. Several chips can be on at once (OR within the
 * dimension); "All" is on when none is, and turns them all off.
 */
function ChipGroup({
  label,
  values,
  labelOf,
  selected,
  onToggle,
  onClear,
}: {
  label: string;
  values: string[];
  labelOf: (value: string) => string;
  selected: Set<string>;
  onToggle: (value: string) => void;
  onClear: () => void;
}) {
  const t = useTranslations("Import.review.filters");
  const chip = (on: boolean) =>
    cn(CHIP_BASE, FOCUS, "cursor-pointer", on ? CHIP_ACTIVE : CHIP_INACTIVE);
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span aria-hidden className={cn(LABEL, "pl-1 pr-0.5")}>
        {label}
      </span>
      <button
        type="button"
        aria-pressed={selected.size === 0}
        onClick={onClear}
        className={chip(selected.size === 0)}
      >
        {t("all")}
      </button>
      {values.map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={selected.has(v)}
          onClick={() => onToggle(v)}
          className={chip(selected.has(v))}
        >
          {labelOf(v)}
        </button>
      ))}
    </div>
  );
}

export interface FilterBarProps {
  assetClasses: string[];
  assetClassLabel: (value: string) => string;
  assetClassFilter: Set<string>;
  onToggleAssetClass: (value: string) => void;
  onClearAssetClass: () => void;
  actions: string[];
  actionLabel: (value: string) => string;
  actionFilter: Set<string>;
  onToggleAction: (value: string) => void;
  onClearAction: () => void;
  needsReviewOnly: boolean;
  onNeedsReviewChange: (checked: boolean) => void;
  query: string;
  onQueryChange: (value: string) => void;
  filtersActive: boolean;
  viewLength: number;
  draftsLength: number;
  onClearFilters: () => void;
}

/**
 * The review's filters. From a 672px content width every filter is on one wrapping row: the
 * asset-class and action chips, the needs-review switch and the search field. Narrower, the
 * search field shares its row with a Filters button that shows the rest.
 */
export function FilterBar(props: FilterBarProps) {
  const t = useTranslations("Import.review.filters");
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const activeCount =
    props.assetClassFilter.size + props.actionFilter.size + (props.needsReviewOnly ? 1 : 0);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 @2xl:flex-row @2xl:flex-wrap @2xl:items-center">
        <div className="flex min-w-0 items-center gap-2 @2xl:order-last @2xl:min-w-48 @2xl:flex-1">
          <Button
            variant="outline"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((o) => !o)}
            className="shrink-0 @2xl:hidden"
          >
            <SlidersHorizontal aria-hidden />
            {t("button")}
            {activeCount > 0 ? <span className="tabular">({activeCount})</span> : null}
          </Button>
          <span className="relative flex min-w-0 flex-1 items-center">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-4 size-4 text-muted-foreground"
            />
            <input
              type="search"
              aria-label={t("search")}
              placeholder={t("search")}
              value={props.query}
              onChange={(e) => props.onQueryChange(e.target.value)}
              className={cn(
                "h-hit w-full min-w-0 rounded-pill bg-card pl-10 text-base font-medium text-foreground placeholder:text-muted-foreground sm:text-body-sm [&::-webkit-search-cancel-button]:hidden",
                props.query ? "pr-11" : "pr-4",
                OUTLINE,
                FOCUS,
              )}
            />
            {props.query && (
              <button
                type="button"
                onClick={() => props.onQueryChange("")}
                aria-label={t("searchClear")}
                className={cn(
                  "absolute right-0 flex size-hit cursor-pointer items-center justify-center rounded-pill text-muted-foreground hover:text-foreground",
                  FOCUS,
                )}
              >
                <X aria-hidden className="size-4" />
              </button>
            )}
          </span>
        </div>

        <div
          id={panelId}
          className={cn(
            // From 672px the panel dissolves into the row, so the search field wraps with
            // the chips and the switch instead of taking a row of its own.
            "flex-col gap-2 @2xl:contents",
            open ? "flex" : "hidden",
          )}
        >
          {props.assetClasses.length > 1 && (
            <ChipGroup
              label={t("assetClass")}
              values={props.assetClasses}
              labelOf={props.assetClassLabel}
              selected={props.assetClassFilter}
              onToggle={props.onToggleAssetClass}
              onClear={props.onClearAssetClass}
            />
          )}
          {props.actions.length > 1 && (
            <ChipGroup
              label={t("action")}
              values={props.actions}
              labelOf={props.actionLabel}
              selected={props.actionFilter}
              onToggle={props.onToggleAction}
              onClear={props.onClearAction}
            />
          )}
          <label
            className={cn(
              "inline-flex min-h-hit w-fit cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-pill pl-2.5 pr-4 text-body-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
              props.needsReviewOnly ? CHIP_ACTIVE : OUTLINE,
            )}
          >
            <input
              type="checkbox"
              role="switch"
              className="peer sr-only"
              checked={props.needsReviewOnly}
              onChange={(e) => props.onNeedsReviewChange(e.target.checked)}
            />
            <span
              aria-hidden
              className={cn(
                "relative h-5 w-9 shrink-0 rounded-pill",
                props.needsReviewOnly
                  ? "bg-pill-foreground"
                  : "bg-card-2 shadow-[inset_0_0_0_1px_var(--line-strong)]",
              )}
            >
              <span
                className={cn(
                  "absolute top-1 size-3 rounded-pill",
                  props.needsReviewOnly ? "left-5 bg-pill" : "left-1 bg-muted-foreground",
                )}
              />
            </span>
            {t("needsReview")}
          </label>
        </div>
      </div>

      {props.filtersActive && (
        <div className="flex items-center gap-2 text-body-sm text-muted-foreground">
          <span role="status">
            {t("showing", { shown: props.viewLength, total: props.draftsLength })}
          </span>
          <Button variant="ghost" size="sm" onClick={props.onClearFilters}>
            {t("clear")}
          </Button>
        </div>
      )}
    </div>
  );
}
