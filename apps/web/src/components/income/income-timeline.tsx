"use client";

import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { type ReactNode, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { usePathname } from "@/i18n/navigation";
import { buildPeriodHref } from "@/components/period-select";
import { replaceUrlParam } from "@/lib/url-state";
import { useTranslations } from "next-intl";
import { Calendar, ChevronDown, ChevronRight, Check, SearchX } from "lucide-react";
import { useRegisterPageCommands } from "@/components/page-commands";
import { Spinner } from "@/components/ui/spinner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CHIP_BASE, CHIP_ACTIVE, CHIP_INACTIVE } from "@/components/ui/table";
import { TableToolbar, TOOLBAR_FILTERS, ToolbarSearch } from "@/components/table-toolbar";
import { formatMoney, cn } from "@/lib/utils";
import {
  IncomeEventsTable,
  TimelineColumnHeader,
  type IncomeEventRow,
} from "@/components/income/income-events-table";
import { tint } from "@/lib/tint";

/** Sum a year's events per currency (income can span currencies). */
function totalsByCurrency(events: IncomeEventRow[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const e of events) {
    totals[e.currency] = (totals[e.currency] ?? 0) + Number(e.amount);
  }
  return totals;
}

type StatusFilter = "all" | "received" | "forecast";

type TimelineGroup = {
  year: string;
  rows?: IncomeEventRow[];
  subtitle?: string;
  subtotal?: string;
  assumptions?: ReactNode;
};

/**
 * "Payments timeline" card — year dropdown + received/forecast chips + search over
 * the merged historical/upcoming rows, grouped by year (newest first, next-year
 * forecasts split into their own section) after filtering. Filters are local,
 * ephemeral `useState` (matches the Activity/transactions and Trades pages — not
 * URL-persisted).
 *
 * Year groups are collapsible (accordion-style). Current year + next-year forecast
 * start expanded; all others start collapsed. Older years without pre-loaded rows
 * are loaded on demand via a "Load {year}" button (like activity's load-more),
 * then auto-expand.
 */
export function IncomeTimeline({
  rows,
  locale,
  olderYears = [],
}: {
  rows: IncomeEventRow[];
  locale: string;
  olderYears?: string[];
}) {
  const t = useTranslations("Income");
  // The year filter is URL state (`?year=`), shallow: a deep link opens on that year.
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const urlYearRaw = searchParams?.get("year");
  const urlYear = urlYearRaw && /^\d{4}$/.test(urlYearRaw) ? urlYearRaw : "all";
  const [yearFilter, setYearFilterState] = useState(urlYear);
  // Browser back/forward changes the URL without remounting this component (the page
  // does not read searchParams), so follow the URL whenever it changes (adjusting state
  // during render, the React-endorsed alternative to a syncing effect).
  const [seenUrlYear, setSeenUrlYear] = useState(urlYear);
  if (seenUrlYear !== urlYear) {
    setSeenUrlYear(urlYear);
    setYearFilterState(urlYear);
  }
  const setYearFilter = (y: string) => {
    setYearFilterState(y);
    replaceUrlParam("year", y === "all" ? null : y);
  };
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [groupByInstrument, setGroupByInstrument] = useState(false);
  const [loadedYears, setLoadedYears] = useState<Map<string, IncomeEventRow[]>>(new Map());
  const [loadingYear, setLoadingYear] = useState<string | null>(null);

  // Collapsible state — current year + next year expanded by default
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const s = new Set<string>();
    const current = String(new Date().getUTCFullYear());
    s.add(current);
    s.add(String(current + 1));
    return s;
  });
  const toggle = (year: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(year)) next.delete(year);
      else next.add(year);
      return next;
    });

  const yearOptions = useMemo(
    () => [...new Set(rows.map((r) => r.date.slice(0, 4)))].sort((a, b) => b.localeCompare(a)),
    [rows],
  );

  // Command bar: the same year filter the dropdown offers, written shallowly via the URL.
  const tSearch = useTranslations("Search");
  useRegisterPageCommands({
    id: "income-year",
    heading: tSearch("groupPage"),
    items:
      yearOptions.length > 1
        ? ["all", ...yearOptions]
            .filter((y) => y !== yearFilter)
            .map((y) => ({
              id: y,
              label: y === "all" ? tSearch("incomeAllYears") : tSearch("incomeYearTo", { year: y }),
              icon: Calendar,
              // Via the palette's `navigate` (router.replace), not the shallow write the
              // dropdown uses: a bare `replaceState` would land on the palette's
              // back-to-close marker entry and be undone when the palette pops it. The
              // timeline follows the URL, so no local state write is needed here.
              run: ({ navigate }) => {
                if (y !== "all") setExpanded((prev) => new Set(prev).add(y));
                navigate(
                  buildPeriodHref(pathname, searchParams?.toString() ?? "", "year", y, "all"),
                  {
                    replace: true,
                  },
                );
              },
            }))
        : [],
  });

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (yearFilter !== "all" && r.date.slice(0, 4) !== yearFilter) return false;
      const forecast = Boolean(r.status);
      if (statusFilter === "received" && forecast) return false;
      if (statusFilter === "forecast" && !forecast) return false;
      if (!q) return true;
      const symbol = r.symbol?.toLowerCase() ?? "";
      const name = (r.displayName ?? r.name)?.toLowerCase() ?? "";
      return symbol.includes(q) || name.includes(q);
    });
  }, [rows, yearFilter, statusFilter, query]);

  // Group + sort (newest-first) — same logic the page used to run unfiltered.
  const byYear = new Map<string, IncomeEventRow[]>();
  for (const r of filteredRows) {
    const year = r.date.slice(0, 4);
    const bucket = byYear.get(year) ?? [];
    bucket.push(r);
    byYear.set(year, bucket);
  }
  for (const bucket of byYear.values()) {
    bucket.sort((a, b) => b.date.localeCompare(a.date));
  }

  // Split off next-year projected rows into a dedicated section to avoid mixing
  // them with historical/current-year rows and to surface their assumptions clearly.
  const nextYearStr = String(new Date().getUTCFullYear() + 1);
  const nextYearRows = byYear.get(nextYearStr) ?? [];
  byYear.delete(nextYearStr);

  const hasGrowth = nextYearRows.some((r) => r.status === "grown");
  const hasContributions = nextYearRows.some((r) => r.assumesContributions);

  const yearSubtitle = (yearRows: IncomeEventRow[]): string => {
    const anyForecast = yearRows.some((r) => r.status);
    const anyReceived = yearRows.some((r) => !r.status);
    return anyForecast
      ? anyReceived
        ? t("yearReceivedForecast")
        : t("yearForecast")
      : t("yearReceived");
  };
  const subtotalOf = (yearRows: IncomeEventRow[]): string =>
    Object.entries(totalsByCurrency(yearRows))
      .map(([cur, amount]) => formatMoney(amount, cur, locale))
      .join(" · ");

  const timelineGroups: TimelineGroup[] = [];

  async function loadYear(year: string) {
    if (loadedYears.has(year) || loadingYear === year) return;
    setLoadingYear(year);
    try {
      const res = await fetch(`/api/backend/networth/income?eventsYear=${year}`);
      if (!res.ok) return;
      const data = await res.json();
      setLoadedYears((prev) => new Map(prev).set(year, data.events));
      setExpanded((prev) => new Set(prev).add(year));
    } catch {
      // Ignore — user can retry by clicking again
    } finally {
      setLoadingYear(null);
    }
  }

  if (nextYearRows.length > 0) {
    timelineGroups.push({
      year: nextYearStr,
      rows: nextYearRows,
      subtitle: yearSubtitle(nextYearRows),
      subtotal: subtotalOf(nextYearRows),
      assumptions: (
        <>
          {t("assumptionsBase")}
          {hasGrowth && <> {t("assumptionsGrowth")}</>}
          {hasContributions && <> {t("assumptionsContributions")}</>}
        </>
      ),
    });
  }
  for (const [year, yearRows] of [...byYear.entries()].sort((a, b) => b[0].localeCompare(a[0]))) {
    timelineGroups.push({
      year,
      rows: yearRows,
      subtitle: yearSubtitle(yearRows),
      subtotal: subtotalOf(yearRows),
    });
  }

  // Add already-loaded lazy years
  const existingYears = new Set(timelineGroups.map((g) => g.year));
  for (const y of olderYears
    .filter((y) => loadedYears.has(y) && !existingYears.has(y))
    .sort((a, b) => Number(b) - Number(a))) {
    const yr = loadedYears.get(y)!;
    timelineGroups.push({
      year: y,
      rows: yr,
      subtitle: yearSubtitle(yr),
      subtotal: subtotalOf(yr),
    });
  }

  // If yearFilter targets a lazy year not yet loaded, add a placeholder so the
  // user can see it and expand to trigger the fetch.
  if (
    yearFilter !== "all" &&
    olderYears.includes(yearFilter) &&
    !loadedYears.has(yearFilter) &&
    !existingYears.has(yearFilter)
  ) {
    timelineGroups.push({ year: yearFilter });
  }

  const hasActiveTextFilter = statusFilter !== "all" || query.trim() !== "";
  const sortedOlder = olderYears
    .filter((y) => !loadedYears.has(y))
    .sort((a, b) => Number(b) - Number(a));
  const nextOlder = yearFilter === "all" && !hasActiveTextFilter ? sortedOlder[0] : null;

  return (
    <Card className="p-[22px]">
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{t("paymentsTimelineTitle")}</h2>
          <p className="mt-0.5 text-xs font-medium text-text-2">{t("paymentsTimelineSubtitle")}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3.5 text-micro font-semibold text-text-2">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-xs bg-success" />
            {t("legendReceived")}
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="size-2.5 rounded-xs"
              style={{
                backgroundColor: tint("primary", 12).bg,
                border: "1.5px dashed var(--primary)",
              }}
            />
            {t("legendForecast")}
          </span>
        </div>
      </div>

      {/* Filters — chips + year dropdown + group-by + search (same standardized toolbar
          shape as the Activity/transactions and Trades pages). */}
      <div className="mt-3">
        <TableToolbar
          filters={
            <div className={TOOLBAR_FILTERS}>
              <ToggleGroup
                value={statusFilter}
                onValueChange={setStatusFilter}
                aria-label={t("filterStatus")}
                className="shrink-0 items-center gap-2"
              >
                {(
                  [
                    ["all", t("filter_all")],
                    ["received", t("legendReceived")],
                    ["forecast", t("legendForecast")],
                  ] as const
                ).map(([key, label]) => (
                  <ToggleGroupItem
                    key={key}
                    value={key}
                    className={cn(CHIP_BASE, statusFilter === key ? CHIP_ACTIVE : CHIP_INACTIVE)}
                  >
                    {label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {yearOptions.length > 1 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={t("filterYear")}
                      className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-input bg-card pl-3 pr-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted/50 focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      {yearFilter === "all" ? t("allYears") : yearFilter}
                      <ChevronDown className="size-3.5 shrink-0 text-text-2" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-[9rem]">
                    {["all", ...yearOptions].map((y) => (
                      <DropdownMenuItem
                        key={y}
                        onSelect={() => {
                          setYearFilter(y);
                          if (y !== "all") setExpanded((prev) => new Set(prev).add(y));
                        }}
                        className="justify-between gap-3"
                      >
                        {y === "all" ? t("allYears") : y}
                        {yearFilter === y && <Check className="size-4 text-primary" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {/* Group-by is a display mode, not a filter — a distinct, smaller pill
                  pair kept last so the search still lands at the far right. */}
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="whitespace-nowrap text-micro font-semibold text-text-2">
                  {t("groupByLabel")}
                </span>
                <ToggleGroup
                  value={groupByInstrument ? "instrument" : "date"}
                  onValueChange={(v) => setGroupByInstrument(v === "instrument")}
                  aria-label={t("groupByLabel")}
                  className="items-center gap-1.5"
                >
                  {(
                    [
                      ["date", t("groupByDate")],
                      ["instrument", t("groupByInstrument")],
                    ] as const
                  ).map(([val, label]) => (
                    <ToggleGroupItem
                      key={val}
                      value={val}
                      className={cn(
                        "whitespace-nowrap rounded-full px-3 py-[5px] text-micro",
                        (val === "instrument") === groupByInstrument
                          ? "bg-pill font-bold text-pill-foreground"
                          : "border border-border bg-card font-semibold text-foreground",
                      )}
                    >
                      {label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
            </div>
          }
          search={
            <ToolbarSearch
              value={query}
              onChange={setQuery}
              placeholder={t("searchPlaceholder")}
              clearLabel={t("searchClear")}
            />
          }
        />
      </div>

      {timelineGroups.length === 0 && !nextOlder ? (
        <EmptyState compact icon={SearchX} title={t("noMatches")} />
      ) : (
        <>
          {timelineGroups.length > 0 && <TimelineColumnHeader />}

          {timelineGroups.map((g) => {
            const isOpen = expanded.has(g.year) || hasActiveTextFilter;
            const hasRows = Boolean(g.rows);
            const lazyRows = loadedYears.get(g.year);
            const displayRows = hasRows ? g.rows! : lazyRows;

            return (
              <div key={g.year} className="mt-3.5">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => {
                    toggle(g.year);
                    if (!hasRows && !lazyRows && loadingYear !== g.year) loadYear(g.year);
                  }}
                  className="sticky top-0 z-[2] flex w-full items-baseline justify-between material-chrome border-b border-border bg-card/95 py-2 backdrop-blur-sm text-left hover:bg-muted/30"
                >
                  <div className="flex items-baseline gap-2.5 min-w-0">
                    {loadingYear === g.year && !lazyRows ? (
                      <Spinner size="sm" className="shrink-0 text-text-2" />
                    ) : isOpen ? (
                      <ChevronDown className="size-4 shrink-0 text-text-2" />
                    ) : (
                      <ChevronRight className="size-4 shrink-0 text-text-2" />
                    )}
                    <span className="text-body font-bold">{g.year}</span>
                    {g.subtitle && (
                      <span className="truncate text-micro font-semibold text-text-2">
                        {g.subtitle}
                      </span>
                    )}
                  </div>
                  {g.subtotal && (
                    <span className="tabular shrink-0 text-body-sm font-bold text-text-mute">
                      {g.subtotal}
                    </span>
                  )}
                </button>

                {isOpen && (
                  <>
                    {g.assumptions && <p className="pt-2 text-xs text-text-2">{g.assumptions}</p>}
                    {loadingYear === g.year && !lazyRows ? (
                      <div className="flex justify-center py-6">
                        <Spinner size="md" className="text-text-2" />
                      </div>
                    ) : displayRows ? (
                      <IncomeEventsTable
                        rows={displayRows}
                        groupByMonth
                        groupByInstrument={groupByInstrument}
                      />
                    ) : null}
                  </>
                )}
              </div>
            );
          })}

          {nextOlder && (
            <button
              type="button"
              onClick={() => loadYear(nextOlder)}
              className="mt-4 flex w-full items-center justify-center gap-2 py-3 text-sm font-semibold text-text-2 hover:text-foreground"
            >
              {loadingYear === nextOlder ? (
                <Spinner size="sm" />
              ) : (
                <>{t("loadOlderYear", { year: nextOlder })} →</>
              )}
            </button>
          )}
        </>
      )}
    </Card>
  );
}
