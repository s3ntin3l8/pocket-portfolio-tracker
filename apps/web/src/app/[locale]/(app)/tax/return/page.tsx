import { getTranslations, setRequestLocale } from "next-intl/server";
import { FileText } from "lucide-react";
import { DataState } from "@/components/data-state";
import { EmptyState } from "@/components/empty-state";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { PeriodSelect } from "@/components/period-select";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { ReportBreakdowns } from "@/components/reports/frame/report-slots";
import { TaxTierHeading } from "@/components/reports/tax/tax-tier";
import { ForeignTaxByCountry, WithheldByKind } from "@/components/reports/tax/tax-withheld";
import { KapLead } from "@/components/reports/tax-return/kap-lead";
import {
  PrintPreviewBar,
  TaxReturnActions,
} from "@/components/reports/tax-return/tax-return-actions";
import {
  EstimateVsWithheld,
  IncomeByKind,
  TaxReturnSide,
} from "@/components/reports/tax-return/tax-return-boxes";
import {
  TaxReturnPrintSheets,
  TaxReturnPrintStyles,
} from "@/components/reports/tax-return/tax-return-print";
import { ScopeLink } from "@/components/scope-link";
import { SettingsColumns } from "@/components/settings-frame/settings-frame";
import { TaxHolderPane, TaxHolderSwitch, TaxHolderTabs } from "@/components/tax/tax-holder-tabs";
import { buttonVariants } from "@/components/ui/button";
import { retryAfterOf } from "@/lib/data-status";
import { collectFxMissing } from "@/lib/fx-missing";
import {
  HOLDER_PARAM,
  PRINT_PARAM,
  finishedYearParam,
  taxReturnYears,
} from "@/lib/reports/tax-return";
import { loadPreferences } from "@/lib/server-api";
import { loadTaxReturn } from "@/lib/server-api/tax-return";

/**
 * Figures for your tax return (STRUCTURE-reports round 7, section 1): per person and finished
 * year, the lines of Anlage KAP to copy or print, from `GET /networth/tax/summary`. Under Tax:
 * the Tax pill stays marked and phones read "Reports · Tax". German regime only.
 *
 * URL state: `?year=` (a finished year; last year when absent), `?holder=` (an id), `?how=`
 * (a line's parts in the overlay), `?wh=` / `?cty=` (the payments behind a withheld kind or a
 * country) and `?print=1` (the A4 print layout).
 */
export default async function TaxReturnPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ year?: string; print?: string }>;
}) {
  const { locale } = await params;
  const { year: yearParam, [PRINT_PARAM]: printParam } = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations("TaxReturn");
  const tTax = await getTranslations("Tax");
  const tp = await getTranslations("Period");

  const today = new Date().toISOString().slice(0, 10);
  const currentYear = Number(today.slice(0, 4));
  const lastYear = currentYear - 1;
  const asked = finishedYearParam(yearParam, currentYear);
  const year = asked ?? lastYear;
  // A deep link to this year (or a later one): the form is for a finished year, so the page says
  // which year it shows instead.
  const unfinished =
    asked === null && yearParam && /^\d{4}$/.test(yearParam) ? Number(yearParam) : null;

  const frame = (
    children: React.ReactNode,
    header?: { controls?: React.ReactNode; actions?: React.ReactNode },
  ) => (
    <ReportFrame
      title={t("title")}
      subtitle={t("subtitle")}
      controls={header?.controls}
      actions={header?.actions}
    >
      {children}
    </ReportFrame>
  );
  const backToTax = (
    <ScopeLink href="/tax" className={buttonVariants({ variant: "outline" })}>
      {t("backToTax")}
    </ScopeLink>
  );

  const prefs = await loadPreferences();
  if ((prefs?.taxRegime ?? "DE") === "ID") {
    return frame(
      <EmptyState
        icon={FileText}
        headingLevel={2}
        title={t("idRegime.title")}
        description={t("idRegime.body")}
        action={backToTax}
      />,
    );
  }

  const data = await loadTaxReturn(year);
  if (data.status !== "ok") {
    return frame(<DataState status={data.status} retryAfter={retryAfterOf(data)} />);
  }
  if (data.people.length === 0) {
    return frame(
      <EmptyState
        icon={FileText}
        headingLevel={2}
        title={t("empty.title")}
        description={data.depotWithoutHolder ? t("empty.depot") : t("empty.description")}
        action={backToTax}
      />,
    );
  }

  const { people, instruments } = data;
  const years = taxReturnYears(data.finishedYears, currentYear, year).map(String);
  const holderOptions = people.map((p) => ({
    id: p.entry.holder.id,
    name: p.name || t("person"),
  }));
  const fxMissing = collectFxMissing(...people.map((p) => p.entry));

  if (printParam === "1") {
    return (
      <>
        <TaxReturnPrintStyles />
        <div data-print-screen className="grid justify-items-center pb-4">
          <h1 className="sr-only">{t("title")}</h1>
          <PrintPreviewBar />
        </div>
        <TaxReturnPrintSheets people={people} year={year} printedOn={today} preview />
      </>
    );
  }

  return (
    <TaxHolderTabs holders={holderOptions} param={HOLDER_PARAM}>
      <TaxReturnPrintStyles />
      <div data-print-screen className="grid min-w-0">
        {frame(
          <>
            <FxMissingBanner currencies={fxMissing} />
            {unfinished !== null && (
              <p
                role="note"
                className="rounded-strip px-3.5 py-3 text-body-sm shadow-[inset_0_0_0_1px_var(--line-strong)]"
              >
                {t("notFinished", { asked: unfinished, year })}
              </p>
            )}
            {people.map(({ entry, name }) => {
              const holderKey = entry.holder.id;
              const holderName = people.length > 1 ? name || t("person") : undefined;
              const credited = Number(entry.summary.foreignTax.credited) > 0;
              return (
                <TaxHolderPane key={holderKey} holderId={holderKey} className="grid min-w-0 gap-3">
                  <SettingsColumns
                    sideTwoUp
                    main={
                      <>
                        <KapLead
                          entry={entry}
                          name={name}
                          holderKey={holderKey}
                          showName={people.length > 1}
                          instruments={instruments}
                        />
                        <TaxTierHeading
                          title={t("tiers.owed.title")}
                          description={t("tiers.owed.desc")}
                        />
                        <EstimateVsWithheld entry={entry} />
                        <TaxTierHeading
                          title={t("tiers.withheld.title")}
                          description={t("tiers.withheld.desc")}
                        />
                        <ReportBreakdowns>
                          <WithheldByKind
                            withheld={entry.summary.withheld}
                            currency={entry.currency}
                            year={entry.year}
                            holderKey={holderKey}
                            holderName={holderName}
                          />
                          <IncomeByKind entry={entry} />
                          <ForeignTaxByCountry
                            className="tab:col-span-2"
                            foreignTax={entry.summary.foreignTax}
                            currency={entry.currency}
                            year={entry.year}
                            holderKey={holderKey}
                            holderName={holderName}
                            showBankCredited={false}
                            note={credited ? t("foreignShared") : t("foreignNoneCredited")}
                          />
                        </ReportBreakdowns>
                      </>
                    }
                    side={<TaxReturnSide entry={entry} />}
                  />
                </TaxHolderPane>
              );
            })}
          </>,
          {
            controls: (
              <div className="flex min-w-0 items-center gap-2">
                <TaxHolderSwitch holders={holderOptions} label={tTax("holderSwitch")} />
                <PeriodSelect
                  label={tp("taxYear")}
                  value={String(year)}
                  defaultValue={String(lastYear)}
                  options={years}
                  className="shrink-0"
                />
              </div>
            ),
            actions: <TaxReturnActions people={people} year={year} />,
          },
        )}
      </div>
      <TaxReturnPrintSheets people={people} year={year} printedOn={today} preview={false} />
    </TaxHolderTabs>
  );
}
