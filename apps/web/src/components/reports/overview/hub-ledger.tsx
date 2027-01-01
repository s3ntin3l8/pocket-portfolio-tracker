import { getTranslations } from "next-intl/server";
import { CalendarRange } from "lucide-react";
import { DataState } from "@/components/data-state";
import { toCoverageDepot } from "@/lib/reports/documents-coverage";
import {
  documentsScopeReport,
  taxDocumentsReport,
  yearsReport,
} from "@/components/reports/reports-data";
import { OverviewExport } from "./overview-export";
import { YearLedgerSection } from "./year-ledger";

/** The overview's "Money by year" ledger and its year sheet, streamed behind its own
 *  <Suspense>. A failed ledger load is said once, by <ReportsStatus>; no years is the empty
 *  state. A failed documents read stays with the year sheet's tax-reports part, so the ledger
 *  itself still shows. */
export async function HubLedger({ currentYear }: { currentYear: number }) {
  const [t, years, documents, scope] = await Promise.all([
    getTranslations("Reports.ledger"),
    yearsReport(),
    taxDocumentsReport(),
    documentsScopeReport(),
  ]);
  if (years.status !== "ok") return null;
  if (years.data.years.length === 0) {
    return (
      <DataState
        status="empty"
        icon={CalendarRange}
        empty={{ title: t("heading"), description: t("empty") }}
      />
    );
  }
  return (
    <YearLedgerSection
      ledger={years.data}
      documents={documents}
      depots={scope.portfolios.map(toCoverageDepot)}
      currentYear={currentYear}
    />
  );
}

/** Export CSV (the year ledger), once it has loaded. */
export async function HubExport({
  iconOnly,
  className,
}: { iconOnly?: boolean; className?: string } = {}) {
  const years = await yearsReport();
  if (years.status !== "ok" || years.data.years.length === 0) return null;
  return <OverviewExport ledger={years.data} iconOnly={iconOnly} className={className} />;
}
