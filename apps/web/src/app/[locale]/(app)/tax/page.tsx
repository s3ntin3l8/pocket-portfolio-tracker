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
import { loadNetworthTaxResult, loadPreferences, loadTaxYearDetail } from "@/lib/server-api";
import { listPortfoliosCached } from "@/lib/server-api/_shared";
import { formatMoney } from "@/lib/utils";
import { TAX_CONTAINER, TAX_GRID } from "@/lib/tax-bento-layout";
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
  const detailByHolder = await loadTaxYearDetail(holders, year);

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
  for (const d of detailByHolder.values()) for (const y of d.byYear) yearOptions.add(y.year);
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
          <FxMissingBanner currencies={collectFxMissing(...holders, ...detailByHolder.values())} />
          <TaxPageCommands
            years={years}
            selected={String(shownYear)}
            currentYear={String(currentYear)}
          />
          <div className={TAX_CONTAINER}>
            {holders.map((entry) => {
              const detail = detailByHolder.get(entry.holder.id) ?? null;
              const currency =
                regime === "ID" ? (detail?.currency ?? entry.currency) : entry.currency;
              const money = (n: string | number) => formatMoney(Number(n), currency, locale);
              return (
                <TaxHolderPane
                  key={entry.holder.id}
                  holderId={entry.holder.id}
                  className={TAX_GRID}
                >
                  {regime === "DE" ? (
                    <TaxHolderDe
                      entry={entry}
                      detail={detail}
                      depots={fsaDepots(
                        { accountHolderId: entry.accountHolderId, entryId: entry.holder.id },
                        portfolios,
                        entry.distribution?.depots,
                      )}
                      depotRefs={depotRefs}
                      locale={locale}
                      t={t}
                    />
                  ) : (
                    <TaxHolderId
                      detail={detail}
                      money={money}
                      currency={currency}
                      locale={locale}
                      year={entry.year}
                      depotRefs={depotRefs}
                      t={t}
                    />
                  )}
                </TaxHolderPane>
              );
            })}
          </div>
        </>,
      )}
    </TaxHolderTabs>
  );
}
