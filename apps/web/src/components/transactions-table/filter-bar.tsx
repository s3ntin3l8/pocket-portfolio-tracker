"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, ChevronDown, ListChecks, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/tooltip";
import { SEGMENTED, SEGMENT_ITEM } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

type TypeKey = "all" | "buy" | "sell" | "income";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
/** A field's only boundary is its outline, so it is the >= 3:1 `line-strong` (DESIGN.md Neutral). */
const OUTLINE = "shadow-[inset_0_0_0_1px_var(--line-strong)]";

/**
 * A picker (DESIGN.md "Switches and pickers"): a native select styled as a 44px pill, so phones
 * open their own picker. Activity-local on purpose: the shared toolbar pieces still serve the
 * other tables at their older size.
 */
function Picker({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  className?: string;
}) {
  return (
    <span className={cn("relative flex min-w-0", className)}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "h-hit w-full min-w-0 cursor-pointer appearance-none truncate rounded-pill bg-card pl-4 pr-9 text-body-sm font-medium text-foreground",
          OUTLINE,
          FOCUS,
        )}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </span>
  );
}

/**
 * Activity's filters (issue #1323). From a 672px content width the type is a segmented switch
 * and the year and draft filters are pickers beside it; narrower, every filter is a picker
 * (two per row) and the search field shares its row with the needs-review toggle and the
 * export buttons. Every control is 44px tall. All filter state lives in the URL (`?type=`,
 * `?year=`, `?status=`, `?q=`); only "needs review" is local, as before.
 */
export function FilterBar({
  typeFilter,
  showFlagged,
  flaggedCount,
  onToggleFlagged,
  yearOptions,
  yearFilterProp,
  onNavigateWithParam,
  draftCount,
  draftFilter,
  onDraftFilterChange,
  searchQuery,
  onSearchChange,
  actions,
  onEnterSelectionMode,
}: {
  typeFilter?: string;
  showFlagged: boolean;
  flaggedCount: number;
  onToggleFlagged: () => void;
  yearOptions: string[];
  yearFilterProp?: string;
  onNavigateWithParam: (
    keyOrUpdates: string | Record<string, string | undefined>,
    value?: string,
  ) => void;
  draftCount: number;
  draftFilter: "all" | "drafts";
  onDraftFilterChange: (v: "all" | "drafts") => void;
  searchQuery?: string;
  onSearchChange: (v?: string) => void;
  /** Export CSV / export documents buttons, right of the search field. */
  actions?: React.ReactNode;
  /** Enters selection mode; the toggle shows with the desktop table only (from 1104px). */
  onEnterSelectionMode?: () => void;
}) {
  const t = useTranslations("Transactions");
  const tb = useTranslations("Transactions.batch");
  const tBanner = useTranslations("Transactions.banners");

  const [localQuery, setLocalQuery] = useState(searchQuery ?? "");
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    [],
  );

  function handleSearchChange(v: string) {
    setLocalQuery(v);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      onSearchChange(v || undefined);
    }, 300);
  }

  const typeOptions: readonly { value: TypeKey; label: string }[] = [
    { value: "all", label: t("filterAll") },
    { value: "buy", label: tBanner("chipBuys") },
    { value: "sell", label: tBanner("chipSells") },
    { value: "income", label: tBanner("chipIncome") },
  ];
  const activeType: TypeKey =
    typeFilter === "buy" || typeFilter === "sell" || typeFilter === "income" ? typeFilter : "all";
  const setType = (key: string) => onNavigateWithParam("type", key === "all" ? undefined : key);

  const showYear = yearOptions.length > 1;
  const showDrafts = draftCount > 0 || draftFilter !== "all";
  const flaggedLabel = tBanner("chipIssues", { count: flaggedCount });

  return (
    <div className="flex flex-col gap-2 @2xl:flex-row @2xl:flex-wrap @2xl:items-center">
      {/* Type: a segmented switch from 672px. */}
      <div
        role="group"
        aria-label={t("filterType")}
        className={cn(SEGMENTED, "hidden @2xl:inline-flex")}
      >
        {typeOptions.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={activeType === o.value}
            data-state={activeType === o.value ? "on" : "off"}
            onClick={() => setType(o.value)}
            className={SEGMENT_ITEM}
          >
            {o.label}
          </button>
        ))}
      </div>

      {/* Pickers: type (phones only), year, drafts. Two per row on phones; inline from 672px. */}
      <div className="grid grid-cols-2 gap-2 @2xl:flex @2xl:items-center">
        <Picker
          label={t("filterType")}
          value={activeType}
          onChange={setType}
          options={typeOptions}
          className="@2xl:hidden"
        />
        {showYear && (
          <Picker
            label={t("filterYear")}
            value={yearFilterProp ?? "all"}
            onChange={(y) => onNavigateWithParam("year", y === "all" ? undefined : y)}
            options={[
              { value: "all", label: t("allYears") },
              ...yearOptions.map((y) => ({ value: y, label: y })),
            ]}
            className="@2xl:w-auto"
          />
        )}
        {showDrafts && (
          <Picker
            label={t("filterDraftLabel")}
            value={draftFilter}
            onChange={(v) => onDraftFilterChange(v as "all" | "drafts")}
            options={[
              { value: "all", label: t("draftShowAll") },
              { value: "drafts", label: t("draftOnly", { count: draftCount }) },
            ]}
            className="@2xl:w-auto"
          />
        )}
      </div>

      <div className="flex min-w-0 items-center gap-2 @2xl:ml-auto">
        {flaggedCount > 0 && (
          <button
            type="button"
            onClick={onToggleFlagged}
            aria-pressed={showFlagged}
            aria-label={flaggedLabel}
            className={cn(
              "inline-flex h-hit shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-pill px-4 text-body-sm font-semibold uppercase tracking-label",
              FOCUS,
              showFlagged ? "bg-pill text-pill-foreground" : cn("text-foreground", OUTLINE),
            )}
          >
            <AlertTriangle aria-hidden className="size-4 shrink-0" />
            <span className="hidden @4xl:inline">{flaggedLabel}</span>
            <span className="tabular @4xl:hidden">{flaggedCount}</span>
          </button>
        )}
        <span className="relative flex min-w-0 flex-1 items-center @2xl:w-64 @2xl:flex-none">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-4 size-4 text-muted-foreground"
          />
          <input
            type="search"
            aria-label={t("searchPlaceholder")}
            placeholder={t("searchPlaceholder")}
            value={localQuery}
            onChange={(e) => handleSearchChange(e.target.value)}
            className={cn(
              "h-hit w-full min-w-0 rounded-pill bg-card pl-10 text-base font-medium text-foreground placeholder:text-muted-foreground sm:text-body-sm [&::-webkit-search-cancel-button]:hidden",
              // Room for the clear button only while there is something to clear, so the
              // placeholder keeps its width on a narrow phone.
              localQuery ? "pr-11" : "pr-4",
              OUTLINE,
              FOCUS,
            )}
          />
          {localQuery && (
            <button
              type="button"
              onClick={() => handleSearchChange("")}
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
        {actions}
        {onEnterSelectionMode && (
          <InfoTip label={tb("selectRows")}>
            <Button
              size="icon"
              variant="outline"
              aria-label={tb("selectRows")}
              onClick={onEnterSelectionMode}
              className="hidden shrink-0 @min-[69rem]:inline-flex"
            >
              <ListChecks />
            </Button>
          </InfoTip>
        )}
      </div>
    </div>
  );
}
