"use client";

import { useLocale, useTranslations } from "next-intl";
import type { TaxYearSummaryEntry } from "@portfolio/api-client";
import { countryName } from "@/components/reports/tax/tax-withheld";
import { KAP_FORM_LABEL, KAP_LINES } from "@/lib/reports/tax-return";
import { cn, formatDate, formatMoney } from "@/lib/utils";
import { useLineLabels } from "./kap-lead";
import { signedTaxMoney } from "./tax-return-boxes";

type Entry = TaxYearSummaryEntry & { regime: "DE" };

/**
 * The print rules of this page only, scoped by `:has([data-print-sheets])` so no other page
 * prints differently (the hoisted style outlives a client navigation away from here).
 *
 * In print: the shell (top bar, phone nav, toasts) and the screen view are hidden, the shell's
 * scroll container lets the page run over several sheets, and each person's sheet is one A4 page.
 * On screen, the `?print=1` preview hides the shell too, so it reads as paper.
 */
const PRINT_CSS = `
@media print {
  @page { size: A4; margin: 14mm; }
  html:has([data-print-sheets]), body:has([data-print-sheets]) { background: white !important; color: black !important; }
  body:has([data-print-sheets]) [data-shell="chrome"],
  body:has([data-print-sheets]) [data-sonner-toaster],
  body:has([data-print-sheets]) [data-print-screen] { display: none !important; }
  body:has([data-print-sheets]) [data-shell="viewport"],
  body:has([data-print-sheets]) [data-shell="scroll"] { display: block !important; height: auto !important; overflow: visible !important; }
  body:has([data-print-sheets]) #main { padding: 0 !important; margin: 0 !important; max-width: none !important; }
  [data-print-sheets] { display: block !important; }
  [data-print-sheet] { break-after: page; box-shadow: none !important; margin: 0 !important; padding: 0 !important; width: auto !important; min-height: 0 !important; font-size: 10pt !important; line-height: 14pt !important; }
  [data-print-sheet]:last-child { break-after: auto; }
  [data-print-sheet] .print-small { font-size: 8.5pt !important; line-height: 12pt !important; }
}
@media screen {
  body:has([data-print-preview]) [data-shell="chrome"] { display: none !important; }
}
`;

export function TaxReturnPrintStyles() {
  return (
    <style href="tax-return-print" precedence="default">
      {PRINT_CSS}
    </style>
  );
}

/**
 * One A4 sheet per person for the chosen year (STRUCTURE-reports round 7, "Print"): the lines of
 * Anlage KAP (form label, meaning, amount; the bank-credited foreign tax "not known"), the
 * estimate against tax withheld, foreign tax by country, and a footer with the caveat, the basis,
 * the coverage, the estimated Vorabpauschale and what is left out. Black on white in both themes:
 * no colour carries meaning, and signed amounts carry a minus sign.
 *
 * `preview` draws the sheets on screen as paper (`?print=1`); without it they exist for print only,
 * so the browser's own print from the page gives the same sheets.
 */
export function TaxReturnPrintSheets({
  people,
  year,
  printedOn,
  preview,
}: {
  people: readonly { entry: Entry; name: string }[];
  year: number;
  /** ISO date the sheets are printed on (the server's today). */
  printedOn: string;
  preview: boolean;
}) {
  const t = useTranslations("TaxReturn.print");
  const tr = useTranslations("TaxReturn");
  const locale = useLocale();
  const lines = useLineLabels();

  return (
    <div
      data-print-sheets
      {...(preview ? { "data-print-preview": "" } : {})}
      className={cn(preview ? "grid justify-items-center gap-6" : "hidden")}
    >
      {people.map(({ entry, name }) => {
        const { summary: s, currency } = entry;
        const money = (n: string) => formatMoney(Number(n), currency, locale);
        const w = s.withheldVsEstimated;
        const e = s.estimatedTax;
        const { itemised, notItemised } = s.withheld.transactions;
        const foot = [
          t(s.basis.holderSettings === "year" ? "basisYear" : "basis"),
          notItemised > 0 && t("coverage", { count: notItemised, total: itemised + notItemised }),
          Number(s.vorabpauschale.estimated) > 0 &&
            t("vorab", { amount: money(s.vorabpauschale.estimated) }),
          entry.fxMissingCurrencies.length > 0 &&
            t("leftOut", { currencies: entry.fxMissingCurrencies.join(", ") }),
        ].filter(Boolean);
        return (
          <article
            key={entry.holder.id}
            data-print-sheet
            aria-label={t("heading", { year })}
            className="grid w-full max-w-[210mm] content-start gap-5 bg-white p-6 text-sm leading-5 text-black shadow-[0_0_0_1px_var(--line-strong)] tab:min-h-[297mm] tab:p-[14mm]"
          >
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-b border-black pb-3">
              <div className="grid">
                <h2 className="text-lg font-semibold leading-7">{t("heading", { year })}</h2>
                <span>{t("who", { name: name || tr("person"), currency })}</span>
              </div>
              <span className="print-small text-xs leading-5">
                {t("printed", { date: formatDate(printedOn, locale) })}
              </span>
            </div>

            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-black text-left">
                  <th className="py-1 pr-3 font-semibold">{t("colForm")}</th>
                  <th className="py-1 pr-3 font-semibold">{t("colMeaning")}</th>
                  <th className="py-1 text-right font-semibold">{t("colAmount")}</th>
                </tr>
              </thead>
              <tbody>
                {KAP_LINES.map((line) => (
                  <tr key={line} className="border-b border-black/30 align-top">
                    <td className="py-1 pr-3" lang="de">
                      {KAP_FORM_LABEL[line]}
                    </td>
                    <td className="py-1 pr-3">{lines[line]}</td>
                    <td className="tabular whitespace-nowrap py-1 text-right">
                      {money(s.filing[line])}
                    </td>
                  </tr>
                ))}
                <tr className="border-b border-black/30 align-top">
                  <td className="py-1 pr-3">—</td>
                  <td className="py-1 pr-3">{t("bankCredited")}</td>
                  <td className="whitespace-nowrap py-1 text-right">{t("notKnown")}</td>
                </tr>
              </tbody>
            </table>

            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-black text-left">
                  <th className="py-1 pr-3 font-semibold" colSpan={2}>
                    {t("estTitle")}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-black/30">
                  <td className="py-1 pr-3">
                    {e.split && e.abgeltungsteuer != null
                      ? t("estSplit", {
                          a: money(e.abgeltungsteuer),
                          s: money(e.solidaritaetszuschlag ?? "0"),
                          k: money(e.kirchensteuer ?? "0"),
                        })
                      : t("estUnsplit")}
                  </td>
                  <td className="tabular whitespace-nowrap py-1 text-right">
                    {money(w.estimatedTax)}
                  </td>
                </tr>
                <tr className="border-b border-black/30">
                  <td className="py-1 pr-3">
                    {w.includesNotItemised ? t("withheldIncludes") : t("withheld")}
                  </td>
                  <td className="tabular whitespace-nowrap py-1 text-right">
                    {money(w.germanTaxWithheld)}
                  </td>
                </tr>
                <tr>
                  <td className="py-1 pr-3 font-semibold">{t("difference")}</td>
                  <td className="tabular whitespace-nowrap py-1 text-right font-semibold">
                    {signedTaxMoney(w.difference, money)}
                  </td>
                </tr>
              </tbody>
            </table>

            {s.foreignTax.byCountry.length > 0 && (
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-black text-left">
                    <th className="py-1 pr-3 font-semibold">{t("foreignTitle")}</th>
                    <th className="py-1 pr-3 text-right font-semibold">{t("colWithheld")}</th>
                    <th className="py-1 pr-3 text-right font-semibold">{t("colCreditable")}</th>
                    <th className="py-1 text-right font-semibold">{t("colCredited")}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.foreignTax.byCountry.map((c) => (
                    <tr key={c.country ?? "unknown"} className="border-b border-black/30">
                      <td className="py-1 pr-3">
                        {c.country ? countryName(c.country, locale) : t("countryUnknown")}
                      </td>
                      <td className="tabular whitespace-nowrap py-1 pr-3 text-right">
                        {money(c.withheld)}
                      </td>
                      <td className="tabular whitespace-nowrap py-1 pr-3 text-right">
                        {money(c.creditableBeforeCap)}
                      </td>
                      <td className="tabular whitespace-nowrap py-1 text-right">
                        {money(c.credited)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <footer className="print-small grid gap-1 border-t border-black pt-3 text-xs leading-5">
              <p>{t("caveat")}</p>
              <p>{foot.join(" ")}</p>
            </footer>
          </article>
        );
      })}
    </div>
  );
}
