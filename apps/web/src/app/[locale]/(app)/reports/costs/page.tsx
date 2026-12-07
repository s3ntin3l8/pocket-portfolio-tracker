import { Receipt } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DataState } from "@/components/data-state";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import { CostsExport, CostsYearSelect } from "@/components/reports/costs/costs-controls";
import { CostsReport, type CostsDepot } from "@/components/reports/costs/costs-report";
import { retryAfterOf } from "@/lib/data-status";
import { amount, parseCostsYear } from "@/lib/reports/costs";
import { loadCostsReport } from "@/lib/server-api/costs";

export default async function CostsReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<{ year?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("CostsReport");
  // Today's year, read once on the server so the client renders the same strip and picker.
  const currentYear = new Date().getUTCFullYear();
  const year = parseCostsYear((await searchParams)?.year, currentYear);

  const result = await loadCostsReport(year);

  if (result.status !== "ok") {
    return (
      <ReportFrame title={t("title")} subtitle={t("subtitle")}>
        <DataState
          status={result.status}
          retryAfter={retryAfterOf(result)}
          icon={Receipt}
          empty={{ title: t("emptyTitle"), description: t("emptyBody") }}
        />
      </ReportFrame>
    );
  }

  const { report, rows, rowsTotal, scopePortfolios, allPortfolios, instruments } = result;
  const toDepot = (p: {
    id: string;
    name: string;
    accountHolderId?: string | null;
    country?: string | null;
  }): CostsDepot => ({
    id: p.id,
    name: p.name,
    accountHolderId: p.accountHolderId ?? null,
    country: p.country ?? null,
  });
  const nothing =
    amount(report.total.total) === 0 &&
    report.byYear.every((y) => amount(y.total) === 0) &&
    report.byCurrency.length === 0 &&
    // Costs left out for lack of an exchange rate are not "nothing": the banner must show.
    report.fxMissingCurrencies.length === 0;
  const years = report.byYear.map((y) => y.year);
  const depotNames = Object.fromEntries(allPortfolios.map((p) => [p.id, p.name]));

  return (
    <ReportFrame
      title={t("title")}
      subtitle={t("subtitle")}
      controls={
        nothing ? undefined : (
          <CostsYearSelect value={year} years={years} currentYear={currentYear} />
        )
      }
      actions={
        nothing ? undefined : (
          <CostsExport
            report={report}
            rows={rows ?? []}
            rowsTotal={rows ? rowsTotal : 0}
            depotNames={depotNames}
            year={year}
          />
        )
      }
    >
      {nothing ? (
        <DataState
          status="empty"
          icon={Receipt}
          empty={{ title: t("emptyTitle"), description: t("emptyBody") }}
        />
      ) : (
        <CostsReport
          report={report}
          rows={rows}
          rowsTotal={rowsTotal}
          scopeDepots={scopePortfolios.map(toDepot)}
          depots={allPortfolios.map(toDepot)}
          instruments={instruments}
          year={year}
          currentYear={currentYear}
        />
      )}
    </ReportFrame>
  );
}
