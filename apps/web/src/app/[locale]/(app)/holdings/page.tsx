import { Suspense } from "react";
import { DataState } from "@/components/data-state";
import { retryAfterOf } from "@/lib/data-status";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { FileUp, Layers, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { ExportCsvButton } from "@/components/export-csv-button";
import { AddTransactionMenu } from "@/components/add-transaction-menu";
import { PortfolioFormDialog } from "@/components/portfolio-form-dialog";
import { PositionsList } from "@/components/holdings/positions-list";
import { HoldingsMapSlot } from "@/components/holdings/holdings-map-slot";
import { HouseholdTotalBox } from "@/components/holdings/household-total-box";
import { PeopleBox } from "@/components/holdings/people-box";
import { RankedDepotsBox } from "@/components/holdings/ranked-depots-box";
import { RankedPositionsBox } from "@/components/holdings/ranked-positions";
import { DepotCode, DepotOwnerLine } from "@/components/depot-code";
import { ScopeLink } from "@/components/scope-link";
import { ShareListBox, type ShareListRow } from "@/components/holdings/share-list-box";
import { BentoBox } from "@/components/holdings/bento-box";
import { AttentionAnomalyRows, AttentionRow } from "@/components/holdings/needs-attention";
import {
  HoldingsHeroSection,
  startHoldingsHeroData,
} from "@/components/holdings/holdings-hero-section";
import { HoldingsHeroSkeleton } from "@/components/holdings/holdings-hero-skeleton";
import { HoldingsPageCommands } from "@/components/holdings/holdings-page-commands";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { TrConnectionBanner } from "@/components/holdings/tr-connection-banner";
import { collectFxMissing } from "@/lib/fx-missing";
import { trRenewState } from "@/lib/tr-renew";
import { buildHoldingsBento, unmeasuredCounts } from "@/lib/holdings-bento";
import { BENTO_CONTAINER, BENTO_GRID, bentoPlacement } from "@/lib/holdings-bento-layout";
import { holdingsScopeLayout, multiRow } from "@/lib/holdings-scope-layout";
import { HOLDINGS_EXPORT_HEADERS, positionsExportRows } from "@/lib/holdings-export";
import {
  loadHoldings,
  loadNetWorth,
  loadPreferences,
  loadMe,
  loadScopeAnomalies,
  loadTrConnection,
} from "@/lib/server-api";
import {
  getScopeSelection,
  legacyScopeValue,
  listPortfoliosCached,
  resolveEffectiveScope,
} from "@/lib/server-api/_shared";
import { PageHeader } from "@/components/page-header";
import Decimal from "decimal.js";
import { formatDate, formatMoney } from "@/lib/utils";

const CLASS_TABS = [
  "all",
  "equity",
  "etf",
  "gold",
  "bond",
  "mutual_fund",
  "crypto",
  "cash",
] as const;

const TIMING = typeof process !== "undefined" && process.env?.TIMING_ENABLED === "true";

export default async function HoldingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ portfolio?: string; scope?: string; filter?: string; range?: string }>;
}) {
  // eslint-disable-next-line react-hooks/purity
  const t0 = TIMING ? performance.now() : 0;
  const { locale } = await params;
  const sp = await searchParams;
  const { portfolio: portfolioParam, filter: filterParam, range: rangeParam } = sp;
  setRequestLocale(locale);
  const t = await getTranslations("Holdings");
  const te = await getTranslations("Empty");
  const tf = await getTranslations("PortfolioForm");
  const ti = await getTranslations("Import");

  // `?portfolio=<id>` was the Holdings page's own drill-in parameter. It overrode ONLY the
  // positions table while the hero chart, the allocation donut and the sidebar net worth
  // followed `?scope=` — two different scopes on one screen, with nothing saying so (audit
  // R4-C2). `?scope=p:<id>` is the documented encoding, so a legacy deep link is translated
  // to it (a redirect) instead of being read as a second, parallel scope.
  const legacyScope = legacyScopeValue({ scope: sp.scope, portfolio: portfolioParam });
  if (legacyScope) {
    const query: Record<string, string> = {};
    for (const [key, value] of Object.entries(sp)) {
      if (value && key !== "portfolio" && key !== "scope") query[key] = value;
    }
    query.scope = legacyScope;
    redirect({ href: { pathname: "/holdings", query }, locale });
  }

  // The page's scope — the `?scope=` the proxy surfaced, or the `pf` cookie fallback. Every
  // part of this page (positions, hero, allocation, sidebar) follows it.
  const scope = await getScopeSelection();
  const portfolioId = scope.kind === "portfolio" ? scope.portfolioId : undefined;

  // A holder scope only counts for a holder that owns ≥2 portfolios (the switcher's rule) —
  // the same qualification every other scope-aware page applies. The positions table
  // resolves it the same way (its loader falls back to the aggregate for a
  // single-portfolio holder), so the anomalies have to be qualified identically: otherwise
  // the banners on this page would show one scope's anomalies over another scope's rows.
  const effectiveScope =
    scope.kind === "holder" ? await resolveEffectiveScope(await listPortfoliosCached()) : scope;

  // Blocking path: only what decides WHICH page this is (error / empty / table) plus the
  // net-worth payload — loadHoldings and loadNetWorth share one cached API call. Everything
  // else (hero history, anomalies, `me`) is independent and streams in behind <Suspense>
  // below, so the positions table and the allocation rail no longer wait on it.
  // Cost basis is a single global preference (Settings → Investing), not a per-page toggle —
  // threaded into every cost-basis-sensitive loader.
  // The streamed sections' loaders are started NOW (not awaited) so they overlap with the
  // blocking fetches below instead of waterfalling after them: the hero via an explicit
  // promise prop, the anomalies via their request-`cache()`d loaders (the section's own
  // call returns the same in-flight promise).
  const heroData = startHoldingsHeroData(rangeParam);
  void loadScopeAnomalies(effectiveScope);
  const prefs = await loadPreferences();
  const costBasis = prefs?.costBasisMode;

  const [result, netWorthResult, trConnectionResult] = await Promise.all([
    loadHoldings(costBasis),
    loadNetWorth(costBasis),
    loadTrConnection(),
  ]);
  // A failed connection read shows no expired-session notice (as before).
  const trConnection = trConnectionResult.status === "ok" ? trConnectionResult.data : null;

  if (TIMING) {
    // eslint-disable-next-line react-hooks/purity
    const durationMs = performance.now() - t0;
    console.log(
      JSON.stringify({
        level: "info",
        msg: `[timing] HoldingsPage data fetch`,
        durationMs: Math.round(durationMs * 100) / 100,
      }),
    );
  }

  // Open positions only (computeHoldings also returns closed, zero-quantity ones).
  const holdings =
    result.status === "ok" ? result.holdings.filter((h) => Number(h.quantity) !== 0) : [];
  const currency = result.status === "ok" ? result.displayCurrency : "IDR";

  // Cash for cash-inclusive portfolios (cashTracked = cashCounted && hasCashMovement).
  // `cash` is native per currency; `cashDisplay` is the same balances converted into the
  // display currency by the API (a currency with no FX rate is absent from it).
  const cash = result.status === "ok" ? result.cash : {};
  const cashDisplay = result.status === "ok" ? result.cashDisplay : {};
  const cashTracked = result.status === "ok" ? result.cashTracked : false;
  const hasCash = cashTracked && Object.values(cash).some((v) => Number(v) !== 0);

  // Count holdings per asset class to determine which tabs to show. Reference
  // (Pocket Prototype.dc.html) only renders a pill for classes actually held in the
  // current scope — not a fixed set with disabled placeholders for empty ones.
  const classCounts = holdings.reduce<Record<string, number>>((acc, h) => {
    const c = h.instrument?.assetClass;
    if (c) acc[c] = (acc[c] ?? 0) + 1;
    return acc;
  }, {});
  const visibleClassTabs = CLASS_TABS.filter(
    (key) => key === "all" || (key === "cash" ? hasCash : (classCounts[key] ?? 0) > 0),
  );

  const Heading = <PageHeader title={t("title")} titleHidden />;

  if (result.status !== "ok" && result.status !== "empty") {
    return (
      <div className="space-y-5">
        {Heading}
        <DataState status={result.status} retryAfter={retryAfterOf(result)} />
      </div>
    );
  }

  if (holdings.length === 0 && !hasCash) {
    // Only this branch needs `me` (the add menu's admin-only entries) — not the happy path.
    const isAdmin = Boolean((await loadMe())?.isAdmin);
    return (
      <div className="space-y-5">
        {Heading}
        <EmptyState
          headingLevel={2}
          icon={Layers}
          title={result.status === "empty" ? te("noPortfolioTitle") : te("noHoldingsTitle")}
          description={result.status === "empty" ? te("noPortfolioBody") : te("noHoldingsBody")}
          action={
            result.status === "empty" ? (
              <PortfolioFormDialog
                mode="create"
                trigger={
                  <Button>
                    <Plus className="size-4" />
                    {tf("new")}
                  </Button>
                }
              />
            ) : (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <AddTransactionMenu autoOpenFromParams={false} isAdmin={isAdmin} />
                {/* The shell's add menu opens its import step on `?entry=import`. */}
                <Button variant="outline" asChild>
                  <ScopeLink href="/holdings?entry=import">
                    <FileUp className="size-4" />
                    {ti("menu.import")}
                  </ScopeLink>
                </Button>
              </div>
            )
          }
        />
      </div>
    );
  }

  const summary = netWorthResult.status === "ok" ? netWorthResult.data : null;

  // Currencies with no FX rate (audit B2): their holdings are left out of the totals.
  const fxMissing = collectFxMissing(summary, result.status === "ok" ? result : null);

  const [ta, tc, tr] = await Promise.all([
    getTranslations("HoldingsBento"),
    getTranslations("AssetClass"),
    getTranslations("Region"),
  ]);

  // Every box reads one view model. The FULL portfolio list goes in so depot codes are the
  // same in every scope.
  const portfolios = await listPortfoliosCached();
  const bento = buildHoldingsBento({
    summary,
    holdings,
    cashDisplay,
    cashTracked: hasCash,
    portfolios,
    selectedPortfolioId: portfolioId,
  });
  // The CSV is exactly the rows the positions list shows, per depot (see positionsExportRows).
  // Explicit key: this element is created in the server component and handed to the client
  // `PositionsList`; once serialized across the RSC boundary React treats it as a list child
  // there, and a keyless one trips the "unique key" warning (audit E8).
  const exportButton = (
    <ExportCsvButton
      key="export-csv"
      filename="holdings.csv"
      headers={[...HOLDINGS_EXPORT_HEADERS]}
      rows={positionsExportRows({
        depots: bento.depots,
        cash: hasCash ? cash : {},
        cashDisplay,
        currency,
        cashLabel: t("cash"),
      })}
      label={t("exportCsv")}
      iconOnly
      className="shrink-0"
    />
  );
  // Every scope-dependent choice (right panel, People, map grouping, slim map, depot codes) is
  // one pure decision over what the scope shows.
  // A depot id that is not one of the user's (a stale link) loads the household: lay it out as one.
  const scopeKind =
    effectiveScope.kind === "portfolio" &&
    !portfolios.some((p) => p.id === effectiveScope.portfolioId)
      ? "all"
      : effectiveScope.kind;
  const cashCounted = new Set(portfolios.filter((p) => p.cashCounted).map((p) => p.id));
  const layout = holdingsScopeLayout({
    scope: scopeKind,
    depots: bento.depots.length,
    // The map's own cells: priced rows, and cash only where the depot counts it.
    positions: bento.depots.reduce(
      (n, d) =>
        n +
        d.rows.filter((r) =>
          r.kind === "cash"
            ? d.portfolioId !== null && cashCounted.has(d.portfolioId)
            : Number(r.holding.marketValueDisplay ?? 0) > 0,
        ).length,
      0,
    ),
    people: bento.people.length,
  });
  const depot = layout.kind === "depot" ? (bento.depots[0] ?? null) : null;
  // An expired broker login is this page's concern only when its depot is in the scope (every
  // depot of the scope, not only those with rows: a sold-out depot still needs its login).
  const scopeDepotIds = new Set(
    portfolios
      .filter((p) =>
        effectiveScope.kind === "portfolio" && scopeKind === "portfolio"
          ? p.id === effectiveScope.portfolioId
          : effectiveScope.kind === "holder"
            ? p.accountHolderId === effectiveScope.holderId
            : true,
      )
      .map((p) => p.id),
  );
  const trRenew = trRenewState(trConnection);
  const renew = trRenew && scopeDepotIds.has(trRenew.portfolioId ?? "") ? trRenew : null;
  const renewPortfolioId = renew?.portfolioId ?? null;

  // Rows valued at cost or without any FX-converted figure: no measured gain. Counted on the
  // per-depot rows the positions list shows, so the count matches the list it links to.
  const unmeasured = unmeasuredCounts(bento.depots);

  // A box that would hold a single row is left out (DESIGN.md "Layout").
  const allocation = summary?.allocation;
  const shareRows = (
    slices: readonly { key: string; value: string; pct: number }[] | undefined,
    label: (key: string) => string,
    atCost?: ReadonlyMap<string, { toString(): string }>,
  ): ShareListRow[] =>
    (slices ?? [])
      .filter((s) => Number(s.value) > 0)
      .map((s) => ({
        key: s.key,
        label: label(s.key),
        value: s.value,
        pct: s.pct,
        // The part of an asset class valued at cost (no market price), disclosed under its row.
        atCost: atCost?.get(s.key)?.toString(),
      }));
  const shareLists = [
    { title: ta("currencies"), rows: shareRows(allocation?.byCurrency, (k) => k) },
    {
      title: ta("assetTypes"),
      rows: shareRows(allocation?.byAssetClass, (k) => tc(k), unmeasured.atCostByClass),
    },
    { title: ta("regions"), rows: shareRows(allocation?.byRegion, (k) => tr(k)) },
  ];
  const shownShareLists = multiRow(shareLists);
  const showRanked = layout.rightPanel !== null;
  const showPeople = layout.people && bento.people.length > 1;
  const place = bentoPlacement({
    ranked: showRanked,
    people: showPeople,
    shareLists: shownShareLists.length,
  });

  // The Total box names what it totals: the household, one person, or one depot.
  const tDepot = await getTranslations("DepotCode");
  const personName = bento.people[0]?.name ?? tDepot("noOwner");
  const depotCash = depot?.rows
    .filter((r) => r.kind === "cash")
    .reduce((sum, r) => (r.kind === "cash" ? sum.plus(r.value) : sum), new Decimal(0));
  // An aggregate response carries it per depot; a one-depot scope's summary carries its own.
  const depotLastUpdatedAt = summary?.byPortfolio
    ? summary.byPortfolio.find((d) => d.portfolioId === depot?.portfolioId)?.lastUpdatedAt
    : summary?.lastUpdatedAt;
  const totalBox =
    layout.kind === "depot" && depot
      ? {
          title: ta("depotTotal"),
          subject: (
            <>
              {depot.code && <DepotCode code={depot.code} />}
              <span className="truncate">{depot.name}</span>
            </>
          ),
          subjectLine: <DepotOwnerLine depot={depot} omitMissingCountry />,
          subline: <DepotOwnerLine depot={depot} />,
          // One depot's Holdings links to its own settings (Accounts' depot page).
          action: depot.portfolioId ? (
            <ScopeLink
              href={`/accounts/depot/${depot.portfolioId}`}
              // Phones: 44px tall in the height of the name's 22px line, flush with the box edge.
              className="-my-2 max-tab:-my-[11px] max-tab:-mr-3 inline-flex min-h-hit shrink-0 items-center whitespace-nowrap rounded-pill px-3 text-body-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {ta("depotSettings")}
            </ScopeLink>
          ) : undefined,
          facts: [
            { label: ta("positions"), value: String(depot.positionCount) },
            {
              label: t("cash"),
              value:
                depotCash && !depotCash.isZero()
                  ? formatMoney(depotCash.toNumber(), currency, locale)
                  : "—",
            },
            ...(depotLastUpdatedAt
              ? [
                  {
                    label: ta("lastUpdate"),
                    // The UTC day, like every other stored date.
                    value: formatDate(depotLastUpdatedAt.slice(0, 10), locale),
                  },
                ]
              : []),
          ],
        }
      : layout.kind === "person"
        ? {
            title: ta("personTotal"),
            subject: <span className="truncate">{personName}</span>,
            subline: ta("personCounts", {
              depots: bento.depots.length,
              positions: bento.positionCount,
            }),
          }
        : { title: ta("householdTotal") };

  const atCostCount = unmeasured.atCost;
  const noFxCount = unmeasured.noFx;
  const atCostTitle = [
    atCostCount > 0 ? t("heroAtCostBanner", { count: atCostCount }) : null,
    noFxCount > 0 ? t("heroNoFxBanner", { count: noFxCount }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const fxMissingCash = Object.entries(cash)
    .filter(([ccy, v]) => Number(v) !== 0 && cashDisplay[ccy] === undefined && ccy !== currency)
    .map(([ccy]) => ccy);

  // The legend reads the FULL list (the codes are computed over it); the positions list narrows
  // it to the owners and countries of the depots in this scope.
  const legend = portfolios.map((p) => ({
    id: p.id,
    accountHolderId: p.accountHolderId,
    country: p.country,
    accountHolder: p.accountHolder,
  }));

  return (
    <div className="space-y-3">
      {Heading}
      <FxMissingBanner currencies={fxMissing} />
      <HoldingsPageCommands />

      <div className={BENTO_CONTAINER}>
        <div className={BENTO_GRID}>
          {summary && (
            <HouseholdTotalBox
              summary={summary}
              {...totalBox}
              countries={bento.countries}
              counts={
                layout.kind === "household"
                  ? {
                      people: bento.people.length,
                      depots: bento.depots.length,
                      positions: bento.positionCount,
                    }
                  : undefined
              }
              className={place.total}
            />
          )}

          {renew && (
            <TrConnectionBanner connection={trConnection} variant="strip" className={place.alert} />
          )}

          <BentoBox title={ta("attention")} className={place.attention}>
            <div className="grid">
              {renew && (
                <TrConnectionBanner
                  connection={trConnection}
                  variant="row"
                  className="max-tab:hidden"
                />
              )}
              {atCostTitle && (
                <AttentionRow
                  title={atCostTitle}
                  detail={ta("atCostDetail")}
                  action={{ href: "/holdings?filter=at-cost#positions", label: ta("show") }}
                />
              )}
              <Suspense fallback={null}>
                <AttentionAnomalyRows
                  scope={effectiveScope}
                  locale={locale}
                  otherRows={atCostTitle ? 1 : 0}
                  phoneHiddenRows={renew ? 1 : 0}
                />
              </Suspense>
            </div>
          </BentoBox>

          <div className={place.map}>
            <HoldingsMapSlot costBasis={costBasis} layout={layout} />
          </div>

          {layout.rightPanel === "positions" && depot && (
            <RankedPositionsBox rows={depot.rows} currency={currency} className={place.ranked} />
          )}
          {(layout.rightPanel === "depots" || layout.rightPanel === "depots-nested") && (
            <RankedDepotsBox
              depots={bento.depots}
              currency={currency}
              needsRenewPortfolioId={renewPortfolioId}
              nested={layout.rightPanel === "depots-nested"}
              className={place.ranked}
            />
          )}

          {/* The history chart with its range switch and benchmark: not in the design sketch,
            kept as its own box under the bento's first rows. */}
          {summary && (
            <div className={place.history}>
              <Suspense fallback={<HoldingsHeroSkeleton />}>
                <HoldingsHeroSection
                  summary={summary}
                  data={heroData}
                  portfolioParam={portfolioId}
                  benchmarkSymbol={prefs?.benchmarkSymbols?.[0]?.symbol ?? "^GSPC"}
                  showTotal={false}
                />
              </Suspense>
            </div>
          )}

          {showPeople && (
            <PeopleBox people={bento.people} currency={currency} className={place.people} />
          )}

          {shownShareLists.map((l, i) => (
            <ShareListBox
              key={l.title}
              title={l.title}
              rows={l.rows}
              currency={currency}
              className={place.shareLists[i]}
            />
          ))}

          <PositionsList
            // A new `?filter=` (the at-cost link) re-seeds the list's own filter state.
            key={filterParam ?? ""}
            depots={bento.depots}
            currency={currency}
            classTabs={visibleClassTabs}
            actions={exportButton}
            initialAtCostOnly={filterParam === "at-cost"}
            needsRenewPortfolioId={renewPortfolioId}
            legend={legend}
            fxMissingCash={fxMissingCash}
            className={place.positions}
          />
        </div>
      </div>
    </div>
  );
}
