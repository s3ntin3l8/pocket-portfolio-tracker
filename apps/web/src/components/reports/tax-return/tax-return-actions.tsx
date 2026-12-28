"use client";

import { ArrowLeft, Printer } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { TaxYearSummaryEntry } from "@portfolio/api-client";
import { ExportCsvButton } from "@/components/export-csv-button";
import { hrefWithParam } from "@/components/reports/frame/report-detail";
import { buttonVariants } from "@/components/ui/button";
import { Link, usePathname } from "@/i18n/navigation";
import { PRINT_PARAM, taxReturnCsv, type TaxReturnCsvPerson } from "@/lib/reports/tax-return";
import { cn, formatMoney } from "@/lib/utils";
import { useLineLabels } from "./kap-lead";
import { PrintButton } from "./print-button";

type Entry = TaxYearSummaryEntry & { regime: "DE" };

/** The print and save links keep the page's params (holder, year, scope): `?print=1` added. */
export function usePrintHref(on: boolean): string {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  return hrefWithParam(pathname, searchParams?.toString() ?? "", PRINT_PARAM, on ? "1" : null);
}

/**
 * The header actions: "Print / save as PDF" (opens the print layout, `?print=1`) and Export CSV
 * of the lines, built in the browser from the summaries already on the page.
 */
export function TaxReturnActions({
  people,
  year,
}: {
  people: readonly { entry: Entry; name: string }[];
  year: number;
}) {
  const t = useTranslations("TaxReturn");
  const tc = useTranslations("TaxReturn.csv");
  const td = useTranslations("Tax.drill");
  const locale = useLocale();
  const lines = useLineLabels();
  const printHref = usePrintHref(true);

  const csvPeople: TaxReturnCsvPerson[] = people.map(({ entry, name }) => ({
    name: name || t("person"),
    year: entry.year,
    currency: entry.currency,
    summary: entry.summary,
    fxMissingCurrencies: entry.fxMissingCurrencies,
  }));
  const csv = taxReturnCsv(csvPeople, {
    headers: [tc("person"), tc("year"), tc("line"), tc("form"), tc("amount"), tc("currency")],
    line: (l) => lines[l],
    bankCredited: td("bankCredited"),
    notKnown: tc("notKnown"),
    notes: (p) => {
      const money = (n: string) => formatMoney(Number(n), p.currency, locale);
      const { itemised, notItemised } = p.summary.withheld.transactions;
      return [
        tc(p.summary.basis.holderSettings === "year" ? "basisYear" : "basis", {
          name: p.name,
          year: p.year,
        }),
        tc("coverage", { name: p.name, year: p.year, itemised, total: itemised + notItemised }),
        ...(Number(p.summary.vorabpauschale.estimated) > 0
          ? [tc("vorab", { name: p.name, amount: money(p.summary.vorabpauschale.estimated) })]
          : []),
        ...(p.fxMissingCurrencies.length > 0
          ? [tc("leftOut", { name: p.name, currencies: p.fxMissingCurrencies.join(" ") })]
          : []),
      ];
    },
  });

  const exportProps = {
    filename: `anlage-kap-${year}.csv`,
    headers: csv.headers,
    rows: csv.rows,
    trailer: csv.trailer,
    label: t("export"),
  };
  // Phones: both as icons (STRUCTURE-reports round 6, "Phones"), with their names kept.
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Link
        href={printHref}
        aria-label={t("printAction")}
        className={cn(buttonVariants({ variant: "outline", size: "icon" }), "tab:hidden")}
      >
        <Printer aria-hidden className="size-4" />
      </Link>
      <Link
        href={printHref}
        className={cn(buttonVariants({ variant: "outline" }), "hidden min-w-0 tab:inline-flex")}
      >
        <Printer aria-hidden className="size-4" />
        {t("printAction")}
      </Link>
      <ExportCsvButton {...exportProps} iconOnly className="tab:hidden" />
      <ExportCsvButton {...exportProps} className="hidden tab:inline-flex" />
    </div>
  );
}

/**
 * The bar above the print preview (`?print=1`): back to the figures (the same holder, year and
 * scope), the print button and how to get a PDF. Hidden in print.
 */
export function PrintPreviewBar() {
  const t = useTranslations("TaxReturn.print");
  const backHref = usePrintHref(false);
  return (
    <div className="flex w-full max-w-[210mm] flex-wrap items-center gap-x-3 gap-y-2">
      <Link href={backHref} className={buttonVariants({ variant: "outline" })}>
        <ArrowLeft aria-hidden className="size-4" />
        {t("back")}
      </Link>
      <PrintButton label={t("button")} />
      <span className="text-body-sm text-muted-foreground">{t("hint")}</span>
    </div>
  );
}
