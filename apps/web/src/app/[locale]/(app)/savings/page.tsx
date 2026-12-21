import { getTranslations, setRequestLocale } from "next-intl/server";
import { PiggyBank } from "lucide-react";
import { DataState } from "@/components/data-state";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { SavingsReport } from "@/components/reports/savings/savings-report";
import { retryAfterOf } from "@/lib/data-status";
import { loadContributions, loadNetWorth } from "@/lib/server-api";
import { loadSavingsDepots } from "@/lib/server-api/savings";
import { loadYearLedger } from "@/lib/server-api/years";

/**
 * Reports › Savings (`/savings`) on the report frame (STRUCTURE-reports rounds 7 and 8). The
 * page reads the scope's contributions (strip, chart, projection seed), the one GainSummary
 * (`/networth`), the year ledger (contributed per year), cash on hand, and each depot's own plans
 * and contributions. Projection view state (`?projection=1&years=`) and the overlays (`?plan=`,
 * `?targets=`, `?explain=1`) are client state on top of this.
 */
export default async function SavingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Savings");

  const [result, depots, netWorthResult, yearsResult] = await Promise.all([
    loadContributions(),
    loadSavingsDepots(),
    loadNetWorth(),
    loadYearLedger(),
  ]);

  const frame = (children: React.ReactNode) => (
    <ReportFrame title={t("title")} subtitle={t("subtitle")}>
      {children}
    </ReportFrame>
  );

  if (result.status !== "ok" || Number(result.data.totalContributed) === 0) {
    return frame(
      <DataState
        status={result.status === "ok" ? "empty" : result.status}
        retryAfter={retryAfterOf(result)}
        icon={PiggyBank}
        empty={{ title: t("emptyTitle"), description: t("emptyBody") }}
      />,
    );
  }

  const currentYear = new Date().getUTCFullYear();

  return frame(
    <SavingsReport
      contributions={result.data}
      valueHistory={result.valueHistory}
      gain={netWorthResult.status === "ok" ? (netWorthResult.data.gain ?? null) : null}
      perYear={
        yearsResult.status === "ok"
          ? yearsResult.data.years.map((y) => ({
              year: y.year,
              ytd: y.ytd,
              netContributed: Number(y.netContributed),
            }))
          : null
      }
      depots={(depots?.contributions ?? []).map((d) => ({
        id: d.portfolio.id,
        name: d.portfolio.name,
        netContributed: d.netContributed === null ? null : Number(d.netContributed),
        currency: d.currency,
        fxMissingCurrencies: d.fxMissingCurrencies,
      }))}
      planGroups={(depots?.plans ?? []).map((g) => ({
        depotId: g.portfolio.id,
        name: g.portfolio.name,
        data: g.data,
      }))}
      allDepots={(depots?.allPortfolios ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        accountHolderId: p.accountHolderId ?? null,
        country: p.country ?? null,
      }))}
      singleDepot={depots?.single ?? false}
      scopeMonthly={depots?.scopeMonthly ?? null}
      cash={
        netWorthResult.status === "ok" && netWorthResult.data.byPortfolio
          ? {
              displayCurrency: netWorthResult.data.displayCurrency,
              rows: netWorthResult.data.byPortfolio.flatMap((p) =>
                Object.entries(p.cashDisplay).map(([currency, amount]) => ({
                  depotId: p.portfolioId,
                  name: p.name,
                  currency,
                  amount,
                  cashCounted: p.cashCounted,
                })),
              ),
            }
          : null
      }
      currentYear={currentYear}
    />,
  );
}
