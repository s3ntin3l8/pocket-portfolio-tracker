import { DataState } from "@/components/data-state";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { collectFxMissing } from "@/lib/fx-missing";
import { retryAfterOf } from "@/lib/data-status";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Receipt } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { PeriodSelect } from "@/components/period-select";
import { TaxPageCommands } from "@/components/tax/tax-page-commands";
import { RegimeIndicator } from "@/components/tax/regime-indicator";
import { TaxHolderPane, TaxHolderSwitch, TaxHolderTabs } from "@/components/tax/tax-holder-tabs";
import {
  loadNetworthTaxResult,
  loadPreferences,
  loadTaxYearDetail,
  loadTaxYearLedgers,
  loadTaxYearSummaries,
} from "@/lib/server-api";
import { listPortfoliosCached } from "@/lib/server-api/_shared";
import { formatMoney } from "@/lib/utils";
import { fsaDepots } from "@/lib/tax-fsa-depots";
import { taxDepotRefs } from "@/lib/tax-depot-refs";
import { TaxHolderDe, TaxHolderId } from "./tax-detail-section";

const TIMING = typeof process !== "undefined" && process.env?.TIMING_ENABLED === "true";

export default async function TaxPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  // eslint-disable-next-line react-hooks/purity
  const t0 = TIMING ? performance.now() : 0;
  const { locale } = await params;
  const { year: yearParam } = await searchParams;
  // `?year=` is URL state; anything but a 4-digit year is ignored (current year).
  const year = yearParam && /^\d{4}$/.test(yearParam) ? parseInt(yearParam, 10) : undefined;
  setRequestLocale(locale);
  const t = await getTranslations("Tax");
  const tp = await getTranslations("Period");

  const prefs = await loadPreferences();
  const regime = prefs?.taxRegime ?? "DE";

  const taxResult = await loadNetworthTaxResult(year, regime);
  const holders = taxResult.status === "ok" ? taxResult.holders : [];
  const [taxDetail, summaryByHolder, ledgerByHolder] = await Promise.all([
    loadTaxYearDetail(holders, year),
    regime === "DE" ? loadTaxYearSummaries(holders, year) : Promise.resolve(new Map()),
    regime === "DE" ? loadTaxYearLedgers(holders) : Promise.resolve(new Map()),
  ]);

  const { details: detailByHolder, failed: failedByHolder } = taxDetail;

  if (TIMING) {
    // eslint-disable-next-line react-hooks/purity
    const durationMs = performance.now() - t0;
    console.log(
      JSON.stringify({
        level: "info",
        msg: `[timing] TaxPage data fetch`,
        durationMs: Math.round(durationMs * 100) / 100,
      }),
    );
  }

  const currentYear = new Date().getUTCFullYear();
  const shownYear = year ?? currentYear;
  const holderOptions = holders.map((h) => ({
    id: h.holder.id,
    name: h.holder.name || t("defaultHolderName"),
  }));

  // Selectable tax years: every year with activity across holders, plus the current year
  // and whichever year is selected (so a deep link to an empty year stays selectable).
  const yearOptions = new Set<number>([currentYear, shownYear]);
  // German regime: the year ledger is the one per-year source (the rough estimate it replaced
  // is gone). Without it (a failed best-effort load) the picker keeps the current and selected
  // year, and every other year stays reachable by `?year=`.
  for (const l of ledgerByHolder.values()) for (const y of l.years) yearOptions.add(y.year);
  for (const d of detailByHolder.values())
    for (const y of d.indonesianFinalTax?.byYear ?? []) yearOptions.add(y.year);
  const years = [...yearOptions].sort((a, b) => b - a).map(String);

  const frame = (children: React.ReactNode) => (
    <ReportFrame
      title={t("titleYear", { year: shownYear })}
      subtitleOnPhones
      subtitle={
        <>
          {/* With one holder there is no switch, so the page says whose tax this is here. */}
          {holderOptions.length === 1 && <>{holderOptions[0]!.name} · </>}
          <RegimeIndicator regime={regime} t={t} />
        </>
      }
      controls={
        holders.length > 0 ? (
          <div className="flex min-w-0 items-center gap-2">
            <TaxHolderSwitch holders={holderOptions} label={t("holderSwitch")} />
            <PeriodSelect
              label={tp("taxYear")}
              value={String(shownYear)}
              defaultValue={String(currentYear)}
              options={years}
              className="shrink-0"
            />
          </div>
        ) : undefined
      }
    >
      {children}
    </ReportFrame>
  );

  if (taxResult.status !== "ok") {
    return frame(<DataState status={taxResult.status} retryAfter={retryAfterOf(taxResult)} />);
  }

  if (holders.length === 0) {
    const te = await getTranslations("Empty");
    return frame(
      <EmptyState
        headingLevel={2}
        icon={Receipt}
        title={regime === "ID" ? te("noPortfolioTitle") : t("empty.title")}
        description={regime === "ID" ? te("noPortfolioBody") : t("empty.description")}
      />,
    );
  }

  // The full portfolio list, so a depot's code is the same here as on every other page (the FSA
  // rows under DE, and the paying depot before a cash income row under both regimes).
  const portfolios = await listPortfoliosCached();
  const depotRefs = taxDepotRefs(portfolios);

  return (
    <TaxHolderTabs holders={holderOptions}>
      {frame(
        <>
          {/* DE: e.g. "EUR" when the euro allowance had no rate into the display currency (on the
          holder entries); ID: misses from the payloads the final-tax detail is built from. */}
          <FxMissingBanner
            currencies={collectFxMissing(
              ...holders,
              ...detailByHolder.values(),
              ...summaryByHolder.values(),
              ...ledgerByHolder.values(),
            )}
          />
          <TaxPageCommands
            years={years}
            selected={String(shownYear)}
            currentYear={String(currentYear)}
          />
          {holders.map((entry) => {
            const detail = detailByHolder.get(entry.holder.id) ?? null;
            const failure = failedByHolder.get(entry.holder.id) ?? null;
            const currency =
              regime === "ID" ? (detail?.currency ?? entry.currency) : entry.currency;
            const money = (n: string | number) => formatMoney(Number(n), currency, locale);
            // Overlays say whose sale or payment it is only when there is a choice of holders.
            const holderName =
              holderOptions.length > 1
                ? holderOptions.find((h) => h.id === entry.holder.id)?.name
                : undefined;
            return (
              <TaxHolderPane
                key={entry.holder.id}
                holderId={entry.holder.id}
                className="grid min-w-0 gap-3"
              >
                {regime === "DE" ? (
                  <TaxHolderDe
                    entry={entry}
                    detail={detail}
                    failure={failure}
                    summary={summaryByHolder.get(entry.holder.id) ?? null}
                    ledger={ledgerByHolder.get(entry.holder.id) ?? null}
                    depots={fsaDepots(
                      { accountHolderId: entry.accountHolderId, entryId: entry.holder.id },
                      portfolios,
                      entry.distribution?.depots,
                    )}
                    depotRefs={depotRefs}
                    holderName={holderName}
                    locale={locale}
                    t={t}
                  />
                ) : (
                  <TaxHolderId
                    detail={detail}
                    failure={failure}
                    money={money}
                    currency={currency}
                    locale={locale}
                    year={entry.year}
                    holderKey={entry.holder.id}
                    holderName={holderName}
                    depotRefs={depotRefs}
                    t={t}
                  />
                )}
              </TaxHolderPane>
            );
          })}
        </>,
      )}
    </TaxHolderTabs>
  );
}
