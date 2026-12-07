"use client";

import { useMemo } from "react";
import { ChevronDown } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import type { FeeKind, FeesReport, Transaction } from "@portfolio/api-client";
import { ExportCsvButton } from "@/components/export-csv-button";
import { buildPeriodHref } from "@/components/period-select";
import { usePathname, useRouter } from "@/i18n/navigation";
import { ALL_YEARS, costsCsv } from "@/lib/reports/costs";
import { useCostsLabels } from "./use-costs-labels";

/**
 * The Costs page's year picker (`?year=`, view state: it never saves). This year is the absent
 * param; "All years" is `?year=all`. The breakdowns and the ledger follow it; the strip and the
 * per-year chart do not (they are this year and every year already). A change re-renders the
 * page on the server (`router.replace`, no history entry), as the Tax year does.
 */
export function CostsYearSelect({
  value,
  years,
  currentYear,
}: {
  /** The year shown, or null for every year. */
  value: number | null;
  /** The years with costs or trades (`byYear`), any order. */
  years: number[];
  currentYear: number;
}) {
  const t = useTranslations("CostsReport");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const options = useMemo(() => {
    const set = new Set([...years, currentYear]);
    if (value != null) set.add(value);
    return [...set].sort((a, b) => b - a);
  }, [years, currentYear, value]);

  return (
    <label className="relative inline-flex min-w-0">
      <span className="sr-only">{t("yearLabel")}</span>
      <select
        value={value == null ? ALL_YEARS : String(value)}
        onChange={(e) =>
          router.replace(
            buildPeriodHref(
              pathname,
              searchParams?.toString() ?? "",
              "year",
              e.target.value,
              String(currentYear),
            ),
            { scroll: false },
          )
        }
        className="h-hit w-full min-w-0 cursor-pointer appearance-none rounded-pill bg-card pl-4 pr-9 text-body-sm font-semibold text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {options.map((y) => (
          <option key={y} value={String(y)}>
            {y}
          </option>
        ))}
        <option value={ALL_YEARS}>{t("allYears")}</option>
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </label>
  );
}

/** Export CSV: the cost rows of the chosen year, then the per-year section, built from what
 *  the page loaded (STRUCTURE-reports "Exports"). */
export function CostsExport({
  report,
  rows,
  rowsTotal,
  depotNames,
  year,
}: {
  report: FeesReport;
  rows: Transaction[];
  /** How many cost rows match in all (`rows` may be capped). */
  rowsTotal: number;
  depotNames: Record<string, string>;
  year: number | null;
}) {
  const t = useTranslations("CostsReport");
  const tt = useTranslations("TxType");
  const labels = useCostsLabels();
  const csv = costsCsv(
    rows,
    report,
    {
      depot: (id) => depotNames[id] ?? "",
      kind: (kind: FeeKind | null | undefined) => (kind ? labels.kind[kind] : ""),
      type: (type) => (tt.has(type) ? tt(type) : type),
      truncated: (loaded, total) => t("csvTruncated", { loaded, total }),
    },
    rowsTotal,
  );
  return (
    <ExportCsvButton
      filename={`costs-${year ?? "all"}.csv`}
      headers={csv.headers}
      rows={csv.rows}
      label={t("export")}
    />
  );
}
