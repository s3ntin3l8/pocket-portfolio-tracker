"use client";

import { useTranslations } from "next-intl";
import type { YearLedger } from "@portfolio/api-client";
import { ExportCsvButton } from "@/components/export-csv-button";
import { ledgerCsv } from "@/lib/reports/overview";

/** Overview › Export CSV: the year ledger, one line per year, the API's decimal strings
 *  (STRUCTURE-reports "Exports"), built in the browser from what the page loaded. */
export function OverviewExport({
  ledger,
  iconOnly,
  className,
}: {
  ledger: YearLedger;
  /** The pill row's form, as on Holdings and Activity: an icon with its label as name and tip. */
  iconOnly?: boolean;
  className?: string;
}) {
  const t = useTranslations("Reports");
  const csv = ledgerCsv(ledger, {
    headers: t.raw("csv.headers") as string[],
    reason: (r) => (r === "holder_level" ? t("csv.holderLevel") : t("csv.noAllowance")),
  });
  return (
    <ExportCsvButton
      filename="money-by-year.csv"
      headers={csv.headers}
      rows={csv.rows}
      label={t("export")}
      iconOnly={iconOnly}
      className={className}
    />
  );
}
