"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { DepotCodeLegend, type DepotCodeLegendPortfolio } from "@/components/depot-code";
import { ToolbarSearch } from "@/components/table-toolbar";
import { CHIP_BASE, CHIP_ACTIVE, CHIP_INACTIVE } from "@/components/ui/table";
import { DepotHeaderRow, PositionRow, PositionsHeader } from "@/components/holdings/position-row";
import { BoxHeading } from "@/components/holdings/bento-box";
import { isUnmeasured, type DepotGroup, type PositionRowData } from "@/lib/holdings-bento";
import { noDisplayFigures } from "@/lib/fx-missing";
import { instrumentLogoTransitionName } from "@/lib/instrument-logo-transition";
import { cn } from "@/lib/utils";

/**
 * The Positions box: every position grouped by depot, largest depot first, largest position
 * first inside it (DESIGN.md "Position row"). Above the list the asset-class chips, the "needs a
 * price or FX rate" chip (`?filter=at-cost` opens with it on), search, and CSV export; filters
 * narrow the rows inside each depot and hide a depot with none left, while the depot header keeps
 * the depot's full value. Search is client-local: every row is already loaded.
 */
export function PositionsList({
  depots,
  currency,
  classTabs,
  actions,
  initialAtCostOnly = false,
  needsRenewPortfolioId,
  legend,
  fxMissingCash = [],
  className,
}: {
  depots: readonly DepotGroup[];
  currency: string;
  /** The asset classes held in this scope (incl. "all", and "cash" when cash is tracked). */
  classTabs: readonly string[];
  actions?: React.ReactNode;
  initialAtCostOnly?: boolean;
  needsRenewPortfolioId?: string | null;
  /** EVERY portfolio of the user (the list the codes are computed over), for the legend. */
  legend?: readonly DepotCodeLegendPortfolio[];
  /** Cash currencies with no FX rate: out of every figure, named under the list. */
  fxMissingCash?: readonly string[];
  className?: string;
}) {
  const t = useTranslations("Holdings");
  const tb = useTranslations("HoldingsBento");
  const tc = useTranslations("AssetClass");
  const [query, setQuery] = useState("");
  const [assetClass, setAssetClass] = useState("all");
  const [atCostOnly, setAtCostOnly] = useState(initialAtCostOnly);

  const allRows = useMemo(() => depots.flatMap((d) => d.rows), [depots]);
  const atCostCount = allRows.filter(isUnmeasured).length;
  const valuedAtCostCount = allRows.filter(
    (r) => r.kind === "holding" && r.holding.valuedAtCost,
  ).length;
  const fxMissingCount = allRows.filter(
    (r) => r.kind === "holding" && noDisplayFigures(r.holding),
  ).length;
  const positionCount = depots.reduce((n, d) => n + d.positionCount, 0);
  // The legend lists only the owners and countries of the depots in this scope.
  const shownDepots = depots.flatMap((d) => (d.portfolioId ? [d.portfolioId] : []));

  const q = query.trim().toLowerCase();
  const cashLabel = t("cash").toLowerCase();
  const keep = (r: PositionRowData) => {
    if (atCostOnly && !isUnmeasured(r)) return false;
    if (r.kind === "cash") {
      if (assetClass !== "all" && assetClass !== "cash") return false;
      return !q || r.currency.toLowerCase().includes(q) || cashLabel.includes(q);
    }
    const inst = r.holding.instrument;
    if (assetClass !== "all" && inst?.assetClass !== assetClass) return false;
    if (!q) return true;
    const name = (inst?.displayName ?? inst?.name ?? "").toLowerCase();
    return (inst?.symbol ?? "").toLowerCase().includes(q) || name.includes(q);
  };
  const groups = depots
    .map((d) => ({ depot: d, rows: d.rows.filter(keep) }))
    .filter((g) => g.rows.length > 0);

  // One morph name per instrument per page: only its first row carries it.
  const seen = new Set<string>();
  const morphName = (r: PositionRowData) => {
    if (r.kind !== "holding" || seen.has(r.holding.instrumentId)) return undefined;
    seen.add(r.holding.instrumentId);
    return instrumentLogoTransitionName(r.holding.instrumentId);
  };

  const showHeaders = depots.length > 1 || depots[0]?.portfolioId !== null;

  return (
    <section
      id="positions"
      aria-labelledby="positions-heading"
      className={cn(
        "@container flex min-w-0 scroll-mt-24 flex-col gap-3 rounded-box bg-card px-2 py-3.5 text-card-foreground tab:p-[1.125rem]",
        className,
      )}
    >
      <div className="grid gap-1 px-1.5 tab:px-0">
        <BoxHeading id="positions-heading">{tb("positions")}</BoxHeading>
        <p className="text-body-sm text-muted-foreground">
          {tb("positionsSummary", { positions: positionCount, depots: depots.length })}
        </p>
        {legend && shownDepots.length > 1 && (
          <DepotCodeLegend portfolios={legend} shown={shownDepots} className="mt-1" />
        )}
      </div>

      <div className="flex flex-col gap-2 px-1.5 tab:flex-row tab:items-center tab:px-0">
        <div
          role="group"
          aria-label={tb("filterLabel")}
          className="scroll-shadow-x flex min-w-0 items-center gap-2 pb-0.5 [--scroll-shadow-bg:var(--card)] [scrollbar-width:none] tab:flex-1 tab:flex-wrap tab:overflow-visible tab:bg-none tab:pb-0 [&::-webkit-scrollbar]:hidden"
        >
          {classTabs.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={assetClass === key}
              onClick={() => setAssetClass(key)}
              className={cn(CHIP_BASE, assetClass === key ? CHIP_ACTIVE : CHIP_INACTIVE)}
            >
              {key === "all" ? t("all") : tc(key)}
            </button>
          ))}
          {(atCostCount > 0 || atCostOnly) && (
            <button
              type="button"
              aria-pressed={atCostOnly}
              aria-label={atCostOnly ? t("atCostFilterClear") : undefined}
              onClick={() => setAtCostOnly((v) => !v)}
              className={cn(CHIP_BASE, atCostOnly ? CHIP_ACTIVE : CHIP_INACTIVE)}
            >
              {t("atCostFilterChip", { count: atCostCount })}
            </button>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ToolbarSearch
            value={query}
            onChange={setQuery}
            placeholder={t("searchPlaceholder")}
            clearLabel={t("searchClear")}
          />
          {actions}
        </div>
      </div>

      {groups.length === 0 ? (
        <EmptyState compact icon={SearchX} title={t("noResults")} />
      ) : (
        <>
          <p className="px-1.5 text-body-sm text-muted-foreground @min-[60rem]:hidden">
            {tb("gainBasisNote")}
          </p>
          {/* An ARIA table (see POSITION_GRID): every figure is read with its column name, in
              the two-line rows too. One rowgroup per depot, named after it. */}
          <div role="table" aria-labelledby="positions-heading" className="grid gap-2">
            <div role="rowgroup">
              <PositionsHeader />
            </div>
            {groups.map(({ depot, rows }) => (
              <div
                key={depot.portfolioId ?? "scope"}
                role="rowgroup"
                aria-label={depot.name ?? undefined}
              >
                {showHeaders && (
                  <DepotHeaderRow
                    depot={depot}
                    currency={currency}
                    needsRenew={
                      depot.portfolioId !== null && depot.portfolioId === needsRenewPortfolioId
                    }
                  />
                )}
                {rows.map((r) => (
                  <PositionRow
                    key={r.key}
                    row={r}
                    currency={currency}
                    transitionName={morphName(r)}
                  />
                ))}
              </div>
            ))}
          </div>
        </>
      )}

      <div className="grid gap-1 px-1.5 text-body-sm text-muted-foreground empty:hidden tab:px-0">
        {valuedAtCostCount > 0 && (
          <p>{t("valuedAtCostFooterNote", { count: valuedAtCostCount })}</p>
        )}
        {fxMissingCount > 0 && <p>{t("fxMissingFooterNote", { count: fxMissingCount })}</p>}
        {fxMissingCash.length > 0 && (
          <p>{t("fxMissingCashFooterNote", { currencies: fxMissingCash.join(", ") })}</p>
        )}
      </div>
    </section>
  );
}
