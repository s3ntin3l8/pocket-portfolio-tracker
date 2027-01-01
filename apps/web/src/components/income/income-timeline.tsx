"use client";

import { BentoBox } from "@/components/holdings/bento-box";
import { EmptyState } from "@/components/empty-state";
import { type ComponentProps, type ReactNode, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { usePathname } from "@/i18n/navigation";
import { buildPeriodHref } from "@/components/period-select";
import { replaceUrlParam } from "@/lib/url-state";
import { useRepaintOnResume } from "@/lib/use-repaint-on-resume";
import { useTranslations } from "next-intl";
import { Calendar, ChevronDown, ChevronRight, Check, SearchX } from "lucide-react";
import { useRegisterPageCommands } from "@/components/page-commands";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Collapsible } from "@/components/ui/collapsible";
import { useApiClient } from "@/lib/api";
import type { IncomeScope } from "@/lib/reports/income";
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

/** The panel a year header controls; the header and its Collapsible share the id. */
const yearPanelId = (year: string) => `income-year-panel-${year}`;

/** A year group's sticky header: a tappable `backdrop-filter` layer, so it repaints on resume
 *  (#451). Its own component so each header owns a ref. */
function YearHeaderButton(props: Omit<ComponentProps<"button">, "type" | "className" | "ref">) {
  const ref = useRef<HTMLButtonElement>(null);
  useRepaintOnResume(ref);
  return (
    <button
      {...props}
      ref={ref}
      type="button"
      className="sticky top-0 z-[2] flex min-h-hit w-full items-center justify-between material-chrome border-b border-line bg-card/95 py-2 backdrop-blur-sm text-left hover:bg-muted/30"
    />
  );
}

/**
 * "Payments timeline" card — year dropdown + received/forecast chips + search over
 * the merged historical/upcoming rows, grouped by year (newest first, next-year
 * forecasts split into their own section) after filtering. The year (`?year=`) and the
 * grouping (`?group=instrument`) are URL state; status and search are local `useState`.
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
  scope,
}: {
  rows: IncomeEventRow[];
  locale: string;
  olderYears?: string[];
  /** The selection the page figures were loaded for: older years load from the same scope. */
  scope: IncomeScope;
}) {
  const t = useTranslations("Income");
  const api = useApiClient();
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
  // Group by is URL state too (`?group=instrument`), read back through `useSearchParams`.
  const groupByInstrument = searchParams?.get("group") === "instrument";
  const setGroupByInstrument = (byInstrument: boolean) => {
    replaceUrlParam("group", byInstrument ? "instrument" : null);
  };
  const [loadedYears, setLoadedYears] = useState<Map<string, IncomeEventRow[]>>(new Map());
  const [loadingYear, setLoadingYear] = useState<string | null>(null);
  const [failedYears, setFailedYears] = useState<Set<string>>(new Set());

  // Collapsible state — current year + next year expanded by default
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const s = new Set<string>();
    const year = new Date().getUTCFullYear();
    s.add(String(year));
    s.add(String(year + 1));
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
      const holderId = scope.kind === "holder" ? scope.holderId : undefined;
      const data = await api.getIncomeEventsByYear(Number(year), holderId);
      // The events endpoint has no portfolio filter (and no holderId for a portfolio scope),
      // so a portfolio scope keeps only its own rows — null portfolioId is another depot's or
      // unlinked and must not be shown or summed here either.
      const events = data.events.filter((e) =>
        scope.kind === "portfolio" ? e.portfolioId === scope.portfolioId : true,
      );
      setLoadedYears((prev) => new Map(prev).set(year, events));
      // Clear the failure only once the year arrived, so a retry keeps its group (and its
      // in-place spinner) instead of dropping it from the timeline while in flight.
      setFailedYears((prev) => {
        if (!prev.has(year)) return prev;
        const next = new Set(prev);
        next.delete(year);
        return next;
      });
      setExpanded((prev) => new Set(prev).add(year));
    } catch {
      setFailedYears((prev) => new Set(prev).add(year));
      setExpanded((prev) => new Set(prev).add(year));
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

  // A failed older year still gets its own group so its error line and retry control show.
  const groupYears = new Set(timelineGroups.map((g) => g.year));
  for (const y of olderYears
    .filter((y) => failedYears.has(y) && !loadedYears.has(y) && !groupYears.has(y))
    .sort((a, b) => Number(b) - Number(a))) {
    timelineGroups.push({ year: y });
    groupYears.add(y);
  }

  const hasActiveTextFilter = statusFilter !== "all" || query.trim() !== "";
  const sortedOlder = olderYears
    .filter((y) => !loadedYears.has(y))
    .sort((a, b) => Number(b) - Number(a));
  const nextOlder = yearFilter === "all" && !hasActiveTextFilter ? sortedOlder[0] : null;

  return (
    <BentoBox title={t("paymentsTimelineTitle")} id="income-timeline">
      <div className="-mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-body-sm text-muted-foreground">
          {t("paymentsTimelineSubtitle")}
        </p>
        {/* Ink, not green: received income is not a gain (DESIGN.md "The Two Jobs Rule"). */}
        <div className="flex shrink-0 items-center gap-3.5 text-micro font-medium text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-cell bg-foreground" />
            {t("legendReceived")}
          </span>
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2.5 rounded-cell border-[1.5px] border-dashed border-foreground"
            />
            {t("legendForecast")}
          </span>
        </div>
      </div>

      {/* Filters — chips + year dropdown + group-by + search (same standardized toolbar
          shape as the Activity/transactions and Trades pages). */}
      <div>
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
                      className={cn(
                        CHIP_BASE,
                        CHIP_INACTIVE,
                        "shrink-0 gap-1.5 pr-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      )}
                    >
                      {yearFilter === "all" ? t("allYears") : yearFilter}
                      <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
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
                        {yearFilter === y && <Check className="size-4" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {/* Group-by is a display mode, not a filter — a distinct, smaller pill
                  pair kept last so the search still lands at the far right. */}
              <div className="flex shrink-0 items-center">
                <ToggleGroup
                  value={groupByInstrument ? "instrument" : "date"}
                  onValueChange={(v) => setGroupByInstrument(v === "instrument")}
                  aria-label={t("groupByLabel")}
                >
                  <span
                    aria-hidden
                    className="inline-flex items-center pr-1 pl-4 text-body-sm font-semibold tracking-label text-muted-foreground uppercase"
                  >
                    {t("groupByLabel")}
                  </span>
                  {(
                    [
                      ["date", t("groupByDate")],
                      ["instrument", t("groupByInstrument")],
                    ] as const
                  ).map(([val, label]) => (
                    <ToggleGroupItem key={val} value={val}>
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
              <div key={g.year}>
                <YearHeaderButton
                  aria-expanded={isOpen}
                  aria-controls={yearPanelId(g.year)}
                  onClick={() => {
                    toggle(g.year);
                    if (!hasRows && !lazyRows && loadingYear !== g.year) loadYear(g.year);
                  }}
                >
                  <div className="flex min-w-0 items-baseline gap-2.5">
                    {loadingYear === g.year && !lazyRows ? (
                      <Spinner size="sm" className="shrink-0 text-muted-foreground" />
                    ) : isOpen ? (
                      <ChevronDown className="size-4 shrink-0 self-center text-muted-foreground" />
                    ) : (
                      <ChevronRight className="size-4 shrink-0 self-center text-muted-foreground" />
                    )}
                    <span className="tabular text-body font-medium">{g.year}</span>
                    {g.subtitle && (
                      <span className="truncate text-body-sm text-muted-foreground">
                        {g.subtitle}
                      </span>
                    )}
                  </div>
                  {g.subtotal && (
                    <span className="tabular shrink-0 text-body font-medium">{g.subtotal}</span>
                  )}
                </YearHeaderButton>

                <Collapsible open={isOpen} id={yearPanelId(g.year)}>
                  {g.assumptions && (
                    <p className="pt-2 text-body-sm text-muted-foreground">{g.assumptions}</p>
                  )}
                  {loadingYear === g.year && !lazyRows ? (
                    <div className="flex justify-center py-6">
                      <Spinner size="md" className="text-muted-foreground" />
                    </div>
                  ) : displayRows ? (
                    <IncomeEventsTable
                      rows={displayRows}
                      groupByMonth
                      groupByInstrument={groupByInstrument}
                    />
                  ) : failedYears.has(g.year) ? (
                    <div role="alert" className="grid justify-items-start gap-2 py-3">
                      <p className="text-body-sm text-muted-foreground">
                        {t("yearLoadError", { year: g.year })}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void loadYear(g.year)}
                      >
                        {t("yearLoadRetry")}
                      </Button>
                    </div>
                  ) : null}
                </Collapsible>
              </div>
            );
          })}

          {nextOlder && (
            <button
              type="button"
              onClick={() => loadYear(nextOlder)}
              className="flex min-h-hit w-full items-center justify-center gap-2 text-body-sm font-medium text-muted-foreground hover:text-foreground"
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
    </BentoBox>
  );
}
