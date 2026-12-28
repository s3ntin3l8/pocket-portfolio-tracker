import { harvestSummary } from "@portfolio/core";
import type { TaxYearSummaryEntry, YearLedger } from "@portfolio/api-client";
import { Link } from "@/i18n/navigation";
import { DataState } from "@/components/data-state";
import { ScopeLink } from "@/components/scope-link";
import { buttonVariants } from "@/components/ui/button";
import { taxReturnHref } from "@/lib/reports/tax-return";
import {
  DistributionBox,
  ForecastBox,
  VorabBox,
  type FsaDepot,
  type TaxTranslator,
} from "@/components/tax/tax-cards";
import { HarvestBox } from "@/components/tax/harvest-cards";
import { LossCarryforwardEditor } from "@/components/tax/loss-carryforward-editor";
import {
  DividendsTable,
  IdIncomeTable,
  IdForeignIncomeTable,
  IdByYearTable,
} from "@/components/tax/tax-tables";
import { DisposalTable, IdSalesTable } from "@/components/tax/disposal-table";
import { TaxBox, TaxEmpty, TaxNote } from "@/components/tax/tax-table";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { ReportBreakdowns } from "@/components/reports/frame/report-slots";
import { TaxLeadDe, TaxLeadId } from "@/components/reports/tax/tax-lead";
import { TaxTierHeading } from "@/components/reports/tax/tax-tier";
import { TaxByYear } from "@/components/reports/tax/tax-by-year";
import { ForeignTaxByCountry, WithheldByKind } from "@/components/reports/tax/tax-withheld";
import type { TaxYearDetail } from "@/lib/server-api";
import type { TaxSummaryHolderWithCarryForward } from "@/lib/server-api/_shared";
import { retryAfterOf, type DataFailure } from "@/lib/data-status";
import { cn, formatDate, formatMoney, formatMoneyWhole } from "@/lib/utils";
import type { TaxDepotRef } from "@/lib/tax-depot-refs";

/** Two boxes side by side from 760px; a lone one spans the row. */
const PAIR = "grid min-w-0 items-start gap-3 tab:grid-cols-2";
const pairSpan = (count: number) => (count === 1 ? "tab:col-span-2" : undefined);

/** "The regime is set in Settings › Investing." (the regime is a global preference). */
function RegimeLink({ t }: { t: TaxTranslator }) {
  return (
    <p className="text-body-sm text-muted-foreground">
      {t("about.regimeSet")}{" "}
      <Link
        href="/settings/investing"
        className="font-medium text-foreground underline underline-offset-2"
      >
        {t("about.settingsLink")}
      </Link>
      .
    </p>
  );
}

/**
 * One holder's Tax report under the German regime (STRUCTURE-reports round 6, "Tax: three
 * tiers", round 7 section 4):
 *
 * 1. The lead box: estimated tax and how it is covered.
 * 2. "What you can still do this year": allowance across depots, expected income, harvest.
 *    Beside tiers 1 and 2, the side column: loss carry-forward and "About this estimate".
 * 3. "Evidence", spanning both columns: realized gains (lots in the overlay), income and tax
 *    withheld, Vorabpauschale, tax withheld by kind and foreign tax by country (each opening its
 *    payments), and "By year" last.
 *
 * Renders nothing without allowance data (`allowanceUsage` is absent), as before.
 */
export function TaxHolderDe({
  entry,
  detail,
  failure,
  summary,
  ledger,
  depots,
  depotRefs,
  holderName,
  locale,
  t,
}: {
  entry: TaxSummaryHolderWithCarryForward;
  detail: TaxYearDetail | null;
  /** Set when this holder's detail failed to load: no sales count, a retry for the tables. */
  failure?: DataFailure | null;
  /** The year summary (holder scope only; absent for a single depot or on a failed load). */
  summary?: (TaxYearSummaryEntry & { regime: "DE" }) | null;
  /** The year ledger behind "By year". */
  ledger?: YearLedger | null;
  depots: readonly FsaDepot[];
  /** Portfolio id → name and code, for the paying depot of a cash income row. */
  depotRefs?: Readonly<Record<string, TaxDepotRef>>;
  /** Shown in overlays when the page has several holders. */
  holderName?: string;
  locale: string;
  t: TaxTranslator;
}) {
  const u = entry.allowanceUsage;
  if (!u) return null;
  const currency = entry.currency;
  const holderKey = entry.holder.id;
  // Whole amounts drop their ".00" in these summary figures (the FSA tiles do the same), so the
  // allowance never shows as "€1,000" in one box and "€1,000.00" in the next.
  const money = (n: string | number) => formatMoneyWhole(Number(n), currency, locale);
  const moneyCents = (n: string | number) => formatMoney(Number(n), currency, locale);
  const { harvestSuggestions, distribution, accountHolderId } = entry;

  const estimatedTax =
    u.estimatedTax != null && u.estimatedTax !== ""
      ? u.estimatedTax
      : String(Number(u.taxableExcess) * Number(u.taxRate));
  const ratePct = (Number(u.taxRate) * 100).toLocaleString(locale, { maximumFractionDigits: 3 });
  const hasForecast = Number(u.forecastIncomeRestOfYear) > 0;
  const combinedHarvest = harvestSummary(
    harvestSuggestions,
    u.projectedRemaining ?? u.remaining,
    u.taxRate,
  );
  const tier2Count = (distribution ? 1 : 0) + (hasForecast ? 1 : 0);
  const currentYear = new Date().getUTCFullYear();
  const sum = summary?.summary;

  return (
    <>
      <SettingsColumns
        sideTwoUp
        main={
          <>
            <TaxLeadDe
              allowanceUsage={u}
              estimatedTax={estimatedTax}
              disposalCount={failure ? null : (detail?.disposals.length ?? 0)}
              money={moneyCents}
              locale={locale}
              t={t}
            >
              {/* The figures for Anlage KAP (round 7): per person, so only with a person. */}
              {accountHolderId && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3">
                  <ScopeLink
                    href={taxReturnHref(accountHolderId, entry.year, currentYear)}
                    className={buttonVariants({ variant: "outline" })}
                  >
                    {t("lead.returnLink")}
                  </ScopeLink>
                  <span className="text-body-sm text-muted-foreground">{t("lead.returnDesc")}</span>
                </div>
              )}
            </TaxLeadDe>
            <TaxTierHeading title={t("tiers.act.title")} description={t("tiers.act.desc")} />
            <div className={PAIR}>
              {distribution && (
                <DistributionBox
                  className={pairSpan(tier2Count)}
                  distribution={distribution}
                  depots={depots}
                  locale={locale}
                  t={t}
                />
              )}
              {hasForecast && (
                <ForecastBox
                  className={pairSpan(tier2Count)}
                  allowanceUsage={u}
                  money={money}
                  t={t}
                />
              )}
              <HarvestBox
                className="tab:col-span-2"
                allowanceUsage={u}
                suggestions={harvestSuggestions}
                combined={combinedHarvest}
                depotRefs={depotRefs}
                hasForecast={hasForecast}
                estimatedTax={Number(estimatedTax)}
                currency={currency}
                money={money}
                t={t}
              />
            </div>
          </>
        }
        side={
          <>
            {accountHolderId && (
              <LossCarryforwardEditor
                tone="side"
                holderId={accountHolderId}
                currentYear={entry.year}
              />
            )}
            <TaxBox title={t("about.title")} tone="side">
              <p className="text-body-sm text-muted-foreground">
                {t("footnote", { rate: ratePct, allowance: money(u.allowanceAnnual) })}
              </p>
              <RegimeLink t={t} />
            </TaxBox>
          </>
        }
      />
      <TaxTierHeading title={t("tiers.evidence.title")} description={t("tiers.evidence.desc")} />
      <ReportBreakdowns>
        {failure && (
          <div className="min-w-0 tab:col-span-2">
            <DataState status={failure.status} retryAfter={retryAfterOf(failure)} />
          </div>
        )}
        {detail && (
          <>
            <DisposalTable
              tone="side"
              className="tab:col-span-2"
              rows={detail.disposals}
              totalProceeds={detail.totalProceeds}
              totalGain={detail.totalGain}
              currency={currency}
              locale={locale}
              year={entry.year}
              holderKey={holderKey}
              holderName={holderName}
            />
            <DividendsTable
              tone="side"
              rows={detail.dividendRows}
              totalsByCurrency={detail.dividendTotalsByCurrency}
              depotRefs={depotRefs}
              locale={locale}
              year={entry.year}
            />
          </>
        )}
        <VorabBox
          tone="side"
          className={cn(!detail && "tab:col-span-2")}
          allowanceUsage={u}
          money={moneyCents}
          t={t}
        />
        {sum && summary && (
          <>
            <WithheldByKind
              withheld={sum.withheld}
              currency={summary.currency}
              year={entry.year}
              holderKey={holderKey}
              holderName={holderName}
            />
            <ForeignTaxByCountry
              foreignTax={sum.foreignTax}
              currency={summary.currency}
              year={entry.year}
              holderKey={holderKey}
              holderName={holderName}
            />
          </>
        )}
        {ledger && (
          <TaxByYear
            className="tab:col-span-2"
            ledger={ledger}
            holderName={holderName}
            returnFor={accountHolderId ? { holderId: accountHolderId, currentYear } : undefined}
          />
        )}
      </ReportBreakdowns>
    </>
  );
}

/**
 * One holder's Tax report under the Indonesian final-tax regime, in the same three tiers: the
 * final tax and how it is covered; the tax you pay yourself; then share sales (lots in the
 * overlay), income by type, foreign income and "By year". Side column: how final tax works and
 * foreign income.
 */
export function TaxHolderId({
  detail,
  failure,
  money,
  currency,
  locale,
  year,
  holderKey,
  holderName,
  depotRefs,
  t,
}: {
  detail: TaxYearDetail | null;
  /** Set when this holder's detail failed to load: the report is built from it. */
  failure?: DataFailure | null;
  money: (n: string | number) => string;
  currency: string;
  locale: string;
  year: number;
  holderKey: string;
  holderName?: string;
  depotRefs?: Readonly<Record<string, TaxDepotRef>>;
  t: TaxTranslator;
}) {
  // Indonesian final-tax breakdown, computed server-side by /portfolios/:id/tax and
  // /networth/tax; consumed as-is (no client-side recompute), so the API stays the single
  // source of truth.
  const idTax = detail?.indonesianFinalTax;
  if (failure) {
    return <DataState status={failure.status} retryAfter={retryAfterOf(failure)} />;
  }
  if (!idTax) {
    return (
      <p className="text-body-sm text-muted-foreground">
        {t("id.unavailable", { defaultValue: "Indonesian tax breakdown is unavailable." })}
      </p>
    );
  }

  const domesticIncome = idTax.income.filter((r) => r.category !== "foreign");
  const foreignIncome = idTax.income.filter((r) => r.category === "foreign");
  // Tax the payer does not withhold (domestic dividends): one row per payment, with its
  // due date, as the API lists them.
  const selfPayRows = idTax.selfPay ?? [];

  const expected = idTax.expected ?? [];

  return (
    <>
      <SettingsColumns
        sideTwoUp
        main={
          <>
            <TaxLeadId
              year={year}
              estimatedTax={idTax.estimatedTax}
              withheld={idTax.taxWithheldAtSource}
              selfPay={idTax.taxToSelfPay}
              salesTax={idTax.totalSalesTax}
              proceeds={idTax.totalProceeds}
              incomeTax={idTax.totalIncomeTax}
              foreignIncome={idTax.foreignIncomeGross}
              money={money}
              locale={locale}
              t={t}
            >
              {(idTax.cryptoDisposals?.length ?? 0) > 0 && (
                <TaxNote>
                  {t("id.crypto.line", {
                    tax: money(idTax.totalCryptoTax ?? "0"),
                    proceeds: money(idTax.totalCryptoProceeds ?? "0"),
                  })}
                </TaxNote>
              )}
              {(idTax.goldDisposals?.length ?? 0) > 0 && (
                <TaxNote>
                  {t("id.gold.line", {
                    tax: money(idTax.totalGoldTax ?? "0"),
                    proceeds: money(idTax.totalGoldProceeds ?? "0"),
                  })}
                </TaxNote>
              )}
            </TaxLeadId>
            <TaxTierHeading title={t("tiers.act.title")} description={t("id.tiers.actDesc")} />
            <TaxBox title={t("id.selfPay.title")}>
              {selfPayRows.length === 0 ? (
                <TaxEmpty>{t("id.selfPay.none", { year })}</TaxEmpty>
              ) : (
                <ul className="grid">
                  {selfPayRows.map((r) => (
                    <li
                      key={r.transactionId}
                      className="flex min-w-0 items-baseline justify-between gap-3 border-t border-line py-2"
                    >
                      <span className="grid min-w-0">
                        <span className="font-medium">{r.symbol}</span>
                        <span className="text-body-sm text-muted-foreground">
                          {t("id.selfPay.paid", { date: formatDate(r.paidOn, locale) })}
                        </span>
                      </span>
                      <span className="grid justify-items-end">
                        <span className="tabular whitespace-nowrap font-medium">
                          {formatMoney(Number(r.tax), r.currency, locale)}
                        </span>
                        <span className="text-body-sm text-muted-foreground">
                          {t("id.selfPay.due", { date: formatDate(r.dueDate, locale) })}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <TaxNote>{t("id.notes.domestic_dividend")}</TaxNote>
            </TaxBox>
            {expected.length > 0 && (
              <TaxBox title={t("id.expected.title")}>
                <ul className="grid">
                  {expected.map((r) => (
                    <li
                      key={`${r.instrumentId}:${r.date}:${r.kind}`}
                      className="flex min-w-0 items-baseline justify-between gap-3 border-t border-line py-2"
                    >
                      <span className="grid min-w-0">
                        <span className="font-medium">{r.symbol}</span>
                        <span className="text-body-sm text-muted-foreground">
                          {r.kind === "coupon"
                            ? t("id.expected.kind.coupon")
                            : t("id.expected.kind.dividend")}{" "}
                          · {formatDate(r.date, locale)}
                        </span>
                      </span>
                      <span className="grid justify-items-end">
                        <span className="tabular whitespace-nowrap font-medium">
                          {formatMoney(Number(r.gross), r.currency, locale)}
                        </span>
                        <span className="text-body-sm text-muted-foreground">
                          {r.tax === null
                            ? t("id.expected.marginal")
                            : r.rate === "0"
                              ? t("id.expected.notTaxed")
                              : t(
                                  r.withheldAtSource
                                    ? "id.expected.taxWithheld"
                                    : "id.expected.tax",
                                  { tax: formatMoney(Number(r.tax), r.currency, locale) },
                                )}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                <TaxNote>{t("id.expected.note")}</TaxNote>
              </TaxBox>
            )}
          </>
        }
        side={
          <>
            <TaxBox title={t("id.about.title")} tone="side">
              <p className="text-body-sm text-muted-foreground">{t("id.footnote")}</p>
              <RegimeLink t={t} />
            </TaxBox>
            <TaxBox title={t("id.about.foreignTitle")} tone="side">
              <p className="text-body-sm text-muted-foreground">{t("id.about.foreign")}</p>
            </TaxBox>
          </>
        }
      />
      <TaxTierHeading title={t("tiers.evidence.title")} description={t("tiers.evidence.desc")} />
      <ReportBreakdowns>
        <IdSalesTable
          tone="side"
          className="tab:col-span-2"
          rows={idTax.disposals}
          totalProceeds={idTax.totalProceeds}
          totalSalesTax={idTax.totalSalesTax}
          currency={currency}
          locale={locale}
          year={year}
          holderKey={holderKey}
          holderName={holderName}
        />
        <IdIncomeTable
          tone="side"
          className="tab:col-span-2"
          rows={domesticIncome}
          totalIncomeGross={idTax.totalIncomeGross}
          totalIncomeTax={idTax.totalIncomeTax}
          totalIncomeNet={idTax.totalIncomeNet}
          depotRefs={depotRefs}
          currency={currency}
          locale={locale}
          year={year}
        />
        <IdForeignIncomeTable
          tone="side"
          className="tab:col-span-2"
          rows={foreignIncome}
          foreignIncomeGross={idTax.foreignIncomeGross}
          foreignTaxWithheld={idTax.foreignTaxWithheld}
          depotRefs={depotRefs}
          currency={currency}
          locale={locale}
        />
        <IdByYearTable
          tone="side"
          className="tab:col-span-2"
          rows={idTax.byYear}
          currency={currency}
          locale={locale}
        />
      </ReportBreakdowns>
    </>
  );
}
