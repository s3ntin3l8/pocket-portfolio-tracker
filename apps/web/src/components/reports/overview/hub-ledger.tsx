import { getTranslations } from "next-intl/server";
import { CalendarRange } from "lucide-react";
import { DataState } from "@/components/data-state";
import {
  documentsScopeReport,
  taxDocumentsReport,
  yearsReport,
} from "@/components/reports/reports-data";
import { OverviewExport } from "./overview-export";
import { YearLedgerSection } from "./year-ledger";

/** The overview's "Money by year" ledger and its year sheet, streamed behind its own
 *  <Suspense>. A failed load is said once, by <ReportsStatus>; no years is the empty state. */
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
      depots={scope.portfolios.map((p) => ({ id: p.id, name: p.name }))}
      currentYear={currentYear}
    />
  );
}

/** The header's subtitle: the years and currency the ledger covers (no scope claim: the scope
 *  picker states the scope). */
export async function HubSubtitle() {
  const [t, years] = await Promise.all([getTranslations("Reports"), yearsReport()]);
  if (years.status !== "ok" || years.data.years.length === 0) return null;
  const ys = years.data.years;
  const from = ys[0]!.year;
  const to = ys[ys.length - 1]!.year;
  return from === to
    ? t("subtitleOneYear", { year: from, currency: years.data.currency })
    : t("subtitle", { from, to, currency: years.data.currency });
}

/** The header's Export CSV (the year ledger), once it has loaded. */
export async function HubExport() {
  const years = await yearsReport();
  if (years.status !== "ok" || years.data.years.length === 0) return null;
  return <OverviewExport ledger={years.data} />;
}
