import { harvestSummary } from "@portfolio/core";
import {
  CoverageBox,
  DistributionBox,
  EstimatedTaxBox,
  ForecastBox,
  IdEstimatedTaxBox,
  VorabBox,
  type FsaDepot,
  type TaxTranslator,
} from "@/components/tax/tax-cards";
import { HarvestBox } from "@/components/tax/harvest-cards";
import { LossCarryforwardEditor } from "@/components/tax/loss-carryforward-editor";
import {
  DividendsTable,
  ByYearTable,
  IdIncomeTable,
  IdForeignIncomeTable,
  IdByYearTable,
} from "@/components/tax/tax-tables";
import { DisposalTable, IdSalesTable } from "@/components/tax/disposal-table";
import { TaxNote } from "@/components/tax/tax-table";
import type { TaxYearDetail } from "@/lib/server-api";
import type { TaxSummaryHolderWithCarryForward } from "@/lib/server-api/_shared";
import { taxDePlacement, taxIdPlacement } from "@/lib/tax-bento-layout";
import { formatMoneyWhole } from "@/lib/utils";
import type { TaxDepotRef } from "@/lib/tax-depot-refs";

/**
 * One holder's boxes under the German regime, in the order a phone stacks them (see
 * `taxDePlacement` for the grid). Renders nothing without allowance data (`allowanceUsage`
 * is absent): the detail tables are suppressed with it, as before.
 */
export function TaxHolderDe({
  entry,
  detail,
  depots,
  depotRefs,
  locale,
  t,
}: {
  entry: TaxSummaryHolderWithCarryForward;
  detail: TaxYearDetail | null;
  depots: readonly FsaDepot[];
  /** Portfolio id → name and code, for the paying depot of a cash income row. */
  depotRefs?: Readonly<Record<string, TaxDepotRef>>;
  locale: string;
  t: TaxTranslator;
}) {
  const u = entry.allowanceUsage;
  if (!u) return null;
  const currency = entry.currency;
  // Whole amounts drop their ".00" in these summary figures (the FSA tiles do the same), so the
  // allowance never shows as "€1,000" in one box and "€1,000.00" in the next.
  const money = (n: string | number) => formatMoneyWhole(Number(n), currency, locale);
  const { harvestSuggestions, distribution, accountHolderId } = entry;

  const taxable = Number(u.taxableExcess);
  const estimatedTax =
    u.estimatedTax != null && u.estimatedTax !== ""
      ? Number(u.estimatedTax)
      : taxable * Number(u.taxRate);
  const ratePct = (Number(u.taxRate) * 100).toLocaleString(locale, { maximumFractionDigits: 3 });
  const hasForecast = Number(u.forecastIncomeRestOfYear) > 0;
  const combinedHarvest = harvestSummary(
    harvestSuggestions,
    u.projectedRemaining ?? u.remaining,
    u.taxRate,
  );
  const place = taxDePlacement({
    distribution: Boolean(distribution),
    forecast: hasForecast,
    carryForward: Boolean(accountHolderId),
  });

  return (
    <>
      <EstimatedTaxBox
        className={place.hero}
        allowanceUsage={u}
        estimatedTax={estimatedTax}
        disposalCount={detail?.disposals.length ?? 0}
        money={money}
        locale={locale}
        t={t}
      />
      <CoverageBox
        className={place.coverage}
        allowanceUsage={u}
        money={money}
        locale={locale}
        t={t}
      />
      {distribution && (
        <DistributionBox
          className={place.distribution}
          distribution={distribution}
          depots={depots}
          locale={locale}
          t={t}
        />
      )}
      <VorabBox className={place.vorab} allowanceUsage={u} money={money} t={t} />
      {hasForecast && (
        <ForecastBox className={place.forecast} allowanceUsage={u} money={money} t={t} />
      )}
      {accountHolderId && (
        <LossCarryforwardEditor
          className={place.carryForward}
          holderId={accountHolderId}
          currentYear={entry.year}
        />
      )}
      <HarvestBox
        className={place.harvest}
        allowanceUsage={u}
        suggestions={harvestSuggestions}
        combined={combinedHarvest}
        hasForecast={hasForecast}
        estimatedTax={estimatedTax}
        currency={currency}
        money={money}
        t={t}
      />
      {detail && (
        <>
          <DisposalTable
            className={place.disposals}
            rows={detail.disposals}
            totalProceeds={detail.totalProceeds}
            totalGain={detail.totalGain}
            currency={currency}
            locale={locale}
            year={entry.year}
          />
          <DividendsTable
            className={place.income}
            rows={detail.dividendRows}
            totalsByCurrency={detail.dividendTotalsByCurrency}
            depotRefs={depotRefs}
            locale={locale}
            year={entry.year}
          />
          <ByYearTable
            className={place.byYear}
            rows={detail.byYear}
            currency={currency}
            locale={locale}
          />
        </>
      )}
      <TaxNote className={`${place.footnote} border-t-0 px-1 pt-1`}>
        {t("footnote", { rate: ratePct, allowance: money(u.allowanceAnnual) })}
      </TaxNote>
    </>
  );
}

/** One holder's boxes under the Indonesian final-tax regime (see `taxIdPlacement`). */
export function TaxHolderId({
  detail,
  money,
  currency,
  locale,
  year,
  depotRefs,
  t,
}: {
  detail: TaxYearDetail | null;
  money: (n: string | number) => string;
  currency: string;
  locale: string;
  year: number;
  depotRefs?: Readonly<Record<string, TaxDepotRef>>;
  t: TaxTranslator;
}) {
  // Indonesian final-tax breakdown, computed server-side by /portfolios/:id/tax and
  // /networth/tax; consumed as-is (no client-side recompute), so the API stays the single
  // source of truth.
  const idTax = detail?.indonesianFinalTax;
  if (!idTax) {
    return (
      <p className="col-span-full text-body-sm text-muted-foreground">
        {t("id.unavailable", { defaultValue: "Indonesian tax breakdown is unavailable." })}
      </p>
    );
  }

  const domesticIncome = idTax.income.filter((r) => r.category !== "foreign");
  const foreignIncome = idTax.income.filter((r) => r.category === "foreign");
  const place = taxIdPlacement({
    foreign: foreignIncome.length > 0,
    byYear: idTax.byYear.length > 0,
  });

  return (
    <>
      <IdEstimatedTaxBox
        className={place.hero}
        year={year}
        estimatedTax={idTax.estimatedTax}
        withheld={idTax.taxWithheldAtSource}
        selfPay={idTax.taxToSelfPay}
        salesTax={idTax.totalSalesTax}
        proceeds={idTax.totalProceeds}
        incomeTax={idTax.totalIncomeTax}
        incomeGross={idTax.totalIncomeGross}
        money={money}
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
        <TaxNote className="mt-auto">{t("id.footnote")}</TaxNote>
      </IdEstimatedTaxBox>
      <IdSalesTable
        className={place.sales}
        rows={idTax.disposals}
        totalProceeds={idTax.totalProceeds}
        totalSalesTax={idTax.totalSalesTax}
        currency={currency}
        locale={locale}
        year={year}
      />
      <IdIncomeTable
        className={place.income}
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
        className={place.foreign}
        rows={foreignIncome}
        foreignIncomeGross={idTax.foreignIncomeGross}
        foreignTaxWithheld={idTax.foreignTaxWithheld}
        depotRefs={depotRefs}
        currency={currency}
        locale={locale}
      />
      <IdByYearTable
        className={place.byYear}
        rows={idTax.byYear}
        currency={currency}
        locale={locale}
      />
    </>
  );
}
