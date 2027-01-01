import { getTranslations } from "next-intl/server";
import { AlertCircle, AlertTriangle } from "lucide-react";
import { BentoBox, BoxHeading } from "@/components/holdings/bento-box";
import { InstrumentPriceCard } from "@/components/instrument-price-card";
import { InstrumentIncomeCard, type IncomeKvRow } from "@/components/instrument-income-card";
import { CorporateActionsManager } from "@/components/corporate-actions-manager";
import { TransactionsTable, type TxRow } from "@/components/transactions-table";
import { InstrumentLotsTable } from "@/components/instrument-lots-table";
import { InstrumentPositionBody } from "@/components/instrument/instrument-position-body";
import {
  instrumentOnce,
  scopeOnce,
  anomaliesOnce,
  incomeStatsOnce,
  meOnce,
  instrumentTxOnce,
  selectedPortfolioIdOnce,
  type InstrumentTxFilters,
} from "@/components/instrument/instrument-data";
import { formatMoney, formatPercent, rowAnomalyCounts } from "@/lib/utils";
import { listPortfoliosCached } from "@/lib/server-api/_shared";
import { effectiveRateForDate } from "@/lib/bond-rate";
import { lastPayment, nextExDividend } from "@/lib/instrument-income";
import { lastPriceInfo } from "@/lib/instrument-price";
import { lotsTotal, mixedCostCurrency } from "@/lib/instrument-position";

/*
 * One async server component per streamed instrument section. The page has already gated
 * on `instrumentOnce(id)` (not-found / error replace the page), so `instrument` is present
 * here; each section awaits only its own request-cached loaders from ./instrument-data.
 */

type SectionProps = { id: string; locale: string };

async function loadInstrument(id: string) {
  const result = await instrumentOnce(id);
  return result.status === "ok" ? result.data : null;
}

/** The price box: last price, today's move, the range switch and the chart (1Y window first). */
export async function InstrumentPriceSection({
  id,
  className,
}: {
  id: string;
  className?: string;
}) {
  const data = await loadInstrument(id);
  if (!data) return null;
  const { instrument, history } = data;
  // The "Last price · today's change" headline — derived once from the initial (1Y) candle
  // window, independent of `HoldingValuation.dayChange` so it works the same whether or not
  // the instrument is currently held.
  const lastPrice = lastPriceInfo(history, instrument.currency);
  return (
    <InstrumentPriceCard
      instrumentId={id}
      initialHistory={history}
      currency={instrument.currency}
      lastPrice={lastPrice}
      className={className}
    />
  );
}

/** Open lots (only when the active scope holds any), with their total when it matches. */
export async function InstrumentLotsSection({ id }: { id: string }) {
  const [t, data, scope] = await Promise.all([
    getTranslations("Instrument"),
    loadInstrument(id),
    scopeOnce(id),
  ]);
  if (!data) return null;
  const holding = scope.holding;
  const lots = holding?.lots ?? [];
  if (!holding || lots.length === 0) return null;
  // Lot unit cost / cost are qty × price + fees in the trade (cost) currency, not the quote's.
  const lotCurrency = holding.costCurrency ?? holding.currency ?? data.instrument.currency;
  // A merged row whose depots bought in different currencies has no single lot currency (#1302).
  const mixed = holding.costCurrencyMixed === true || mixedCostCurrency(scope.depots ?? []);
  return (
    <BentoBox
      title={t("openLots")}
      aside={
        <span className="shrink-0 text-body-sm text-muted-foreground">
          {mixed
            ? t("lotsCountMixed", { count: lots.length })
            : t("lotsCount", { count: lots.length, currency: lotCurrency })}
        </span>
      }
    >
      <InstrumentLotsTable
        lots={lots}
        currency={mixed ? null : lotCurrency}
        // A total over depots that bought in different currencies would add unlike amounts.
        total={mixed ? null : lotsTotal(lots, holding)}
      />
    </BentoBox>
  );
}

/**
 * This instrument's slice of the existing income analytics — reused as-is (same lifetime
 * `byInstrument` total and trailing `yields` the Income screen's YieldsTable already
 * renders), not a new aggregation.
 */
export async function InstrumentIncomeSection({ id, locale }: SectionProps) {
  const [t, tb, data, incomeStatsResult] = await Promise.all([
    getTranslations("Instrument"),
    getTranslations("BondTerms"),
    loadInstrument(id),
    incomeStatsOnce(),
  ]);
  if (!data) return null;
  const { instrument } = data;
  const incomeStats = incomeStatsResult.status === "ok" ? incomeStatsResult.data : null;
  const instrumentIncome = incomeStats?.byInstrument.find((i) => i.instrumentId === id) ?? null;
  const instrumentYield = incomeStats?.yields.find((y) => y.instrumentId === id) ?? null;
  // A floating-rate bond (SBR/ST) carries no single `couponRate`: the rate that applies
  // today comes from its schedule — the announced period containing today, else the
  // contractual floor. A fixed-rate bond keeps showing its flat rate.
  const todayKey = new Date().toISOString().slice(0, 10);
  const effectiveRate = instrument.couponRateSchedule
    ? effectiveRateForDate(instrument.couponRateSchedule, todayKey)
    : instrument.couponRate;
  // Calendar days from the API render as that day in every timezone (no UTC shift).
  const day = (iso: string) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  const bondInfo =
    instrument.assetClass === "bond" && effectiveRate != null && instrument.maturityDate != null
      ? {
          label: t("bondTermsLabel"),
          couponRate:
            formatPercent(Number(effectiveRate), locale) +
            (instrument.couponRateSchedule ? ` · ${tb("floatingBadge")}` : ""),
          maturityDate: day(instrument.maturityDate),
        }
      : null;
  // Payment rows from the same payload; what each pick may and may not claim is documented
  // in lib/instrument-income.ts (no projected or computed date).
  const paymentRows: IncomeKvRow[] = [];
  const last = incomeStats ? lastPayment(incomeStats.events ?? [], id) : null;
  if (last) {
    const dateNote = day(last.date);
    paymentRows.push({
      label: t("lastPaymentLabel"),
      value: formatMoney(Number(last.amount), last.currency, locale),
      note:
        last.tax != null
          ? `${dateNote} · ${t("withheldTaxNote", {
              amount: formatMoney(Number(last.tax), last.currency, locale),
            })}`
          : dateNote,
    });
  }
  const exDiv = incomeStats ? nextExDividend(incomeStats.upcoming ?? [], id) : null;
  if (exDiv) {
    paymentRows.push({
      label: t("nextExDividendLabel"),
      value: day(exDiv.date),
      note:
        exDiv.perShare != null
          ? t("perShareNote", {
              amount: formatMoney(Number(exDiv.perShare), exDiv.currency, locale),
            })
          : null,
    });
  }
  const lifetimeCaption = t("incomeReceivedCaption");
  const paymentCount = instrumentIncome?.paymentCount;
  const receivedCaption =
    paymentCount != null
      ? `${lifetimeCaption} · ${
          instrument.assetClass === "bond"
            ? t("incomeCountCoupons", { count: paymentCount })
            : t("incomeCountDividends", { count: paymentCount })
        }`
      : lifetimeCaption;
  return (
    <InstrumentIncomeCard
      title={t("incomeCardTitle")}
      dividendsReceived={
        incomeStats && instrumentIncome
          ? formatMoney(Number(instrumentIncome.total), incomeStats.displayCurrency, locale)
          : null
      }
      receivedCaption={receivedCaption}
      emptyMessage={t("incomeEmpty")}
      yieldOnCost={
        instrumentYield?.yieldOnCost != null
          ? formatPercent(Number(instrumentYield.yieldOnCost), locale)
          : null
      }
      yieldTitle={t("yieldOnCostLabel")}
      // The comparison the caption names: the trailing yield on today's market value.
      yieldCaption={
        instrumentYield?.yield != null
          ? `${t("yieldOnCostCaption")} ${formatPercent(Number(instrumentYield.yield), locale)}`
          : t("yieldOnCostCaption")
      }
      paymentRows={paymentRows}
      bondInfo={bondInfo}
    />
  );
}

/**
 * The Transactions box: Activity's own list box (filters, month groups, load more), scoped to
 * this instrument server-side (#585), with the heading and the anomaly flag as its first row.
 * No outer box: the list draws its own.
 */
export async function InstrumentTransactionsSection({
  id,
  filters,
}: {
  id: string;
  filters: InstrumentTxFilters;
}) {
  const [t, ta, scope, allAnomalies, txResult, selectedId, portfolios] = await Promise.all([
    getTranslations("Instrument"),
    getTranslations("Anomalies"),
    scopeOnce(id),
    anomaliesOnce(),
    instrumentTxOnce(id, filters),
    selectedPortfolioIdOnce(),
    listPortfoliosCached().catch(() => []),
  ]);
  const aggregate = selectedId === null;
  const { type: typeFilter, year: yearFilter, q: searchQuery, status: statusFilter } = filters;

  const txRows: TxRow[] = txResult.status === "ok" ? txResult.rows : [];
  const txTotal = txResult.status === "ok" ? txResult.total : 0;
  const txYears = txResult.status === "ok" ? (txResult.years ?? []) : [];
  const txDraftCount = txResult.status === "ok" ? txResult.draftCount : undefined;
  const txMonthCounts = txResult.status === "ok" ? txResult.monthCounts : undefined;
  const hasActiveTxFilter = Boolean(typeFilter || yearFilter || searchQuery || statusFilter);

  // Filter anomalies to those affecting this specific instrument. Portfolio-scoped
  // anomalies (reconciliation_gap, position_gap) are NOT instrument-specific — they used to
  // be included unconditionally here (`|| a.scope === "portfolio"`), which leaked an
  // unrelated portfolio-wide cash/position warning onto every single instrument's page.
  // They already have their own dedicated banner on Holdings/Transactions; this page only
  // needs anomalies that actually attach to one of this instrument's own transactions.
  const instrumentAnomalies = (allAnomalies ?? []).filter((a) => a.instrumentId === id);
  // Same dedup-by-transaction, worst-severity-wins count used everywhere else (Holdings,
  // Transactions) — see apps/web/src/lib/utils.ts `rowAnomalyCounts`.
  const { errors: instrumentAnomalyErrors, warnings: instrumentAnomalyWarnings } =
    rowAnomalyCounts(instrumentAnomalies);

  // Neutral, like every flag outside the map (DESIGN.md "The Two Jobs Rule"): the icon and the
  // words say error or warning.
  const anomalyPill =
    instrumentAnomalyErrors > 0 || instrumentAnomalyWarnings > 0 ? (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-pill px-2.5 py-0.5 text-body-sm font-medium shadow-[inset_0_0_0_1px_var(--line-strong)]">
        {instrumentAnomalyErrors > 0 ? (
          <AlertCircle className="size-3.5" aria-hidden />
        ) : (
          <AlertTriangle className="size-3.5" aria-hidden />
        )}
        {instrumentAnomalyErrors > 0
          ? ta("bannerError", { count: instrumentAnomalyErrors })
          : ta("bannerWarning", { count: instrumentAnomalyWarnings })}
      </span>
    ) : null;
  // Explicit key: the element is handed to the client `TransactionsTable` across the RSC
  // boundary, where React treats it as a list child (as Holdings' export button).
  const heading = (
    <div
      key="instrument-tx-heading"
      className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1"
    >
      <BoxHeading>{t("transactions")}</BoxHeading>
      {anomalyPill}
    </div>
  );

  if (!(txTotal > 0 || hasActiveTxFilter)) {
    return (
      <section className="flex min-w-0 flex-col gap-2 rounded-box bg-card p-3.5 tab:p-[1.125rem]">
        {heading}
        <p className="font-medium">{t("noTransactions")}</p>
        <p className="text-body-sm text-muted-foreground">{t("noTransactionsBody")}</p>
      </section>
    );
  }

  return (
    <TransactionsTable
      rows={txRows}
      showPortfolio={aggregate}
      anomalies={instrumentAnomalies}
      portfolios={portfolios}
      showFilterBanners={false}
      scopeCurrency={scope.displayCurrency}
      years={txYears}
      typeFilter={typeFilter}
      yearFilter={yearFilter}
      searchQuery={searchQuery}
      portfolioId={selectedId ?? undefined}
      total={txTotal}
      instrumentId={id}
      statusFilter={statusFilter}
      draftCount={txDraftCount}
      monthCounts={txMonthCounts}
      heading={heading}
      listLabel={t("transactions")}
    />
  );
}

export async function InstrumentCorporateActionsSection({ id }: { id: string }) {
  const [t, data, me] = await Promise.all([
    getTranslations("Instrument"),
    loadInstrument(id),
    meOnce(),
  ]);
  if (!data) return null;
  const isAdmin = Boolean(me?.isAdmin);
  return (
    <BentoBox title={t("corporateActions")}>
      <CorporateActionsManager items={data.corporateActions} isAdmin={isAdmin} />
    </BentoBox>
  );
}

/** The position box's body: streamed, so the identity row above it renders at once. */
export async function InstrumentPositionSection({ id }: { id: string }) {
  const [data, scope] = await Promise.all([loadInstrument(id), scopeOnce(id)]);
  if (!data) return null;
  const holding = scope.holding;
  // This position's market value ÷ the total market value of every holding in the active
  // scope — reuses `loadInstrumentScope`'s already-fetched holdings list (no new fetch).
  const marketValueDisplay =
    holding?.marketValueDisplay != null ? Number(holding.marketValueDisplay) : null;
  const portfolioWeight =
    marketValueDisplay !== null && scope.totalMarketValueDisplay
      ? marketValueDisplay / scope.totalMarketValueDisplay
      : null;
  return (
    <InstrumentPositionBody
      holding={holding}
      depots={scope.depots}
      displayCurrency={scope.displayCurrency}
      instrumentCurrency={data.instrument.currency}
      portfolioWeight={portfolioWeight}
      unit={data.instrument.unit}
    />
  );
}
