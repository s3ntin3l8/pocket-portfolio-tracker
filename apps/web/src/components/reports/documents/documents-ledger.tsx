"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Download, FileText, Search, Trash2, X } from "lucide-react";
import type { InboxDocument } from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { DepotOwnerLine } from "@/components/depot-code";
import { DepotName } from "@/components/transactions-table/row-parts";
import { ReportDetailLink } from "@/components/reports/frame/report-detail";
import { filterDocuments, groupByYear } from "@/lib/reports/documents-coverage";
import { replaceUrlParam } from "@/lib/url-state";
import { cn, formatBytes } from "@/lib/utils";
import type { DocumentsDepot } from "./depots";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const OUTLINE = "shadow-[inset_0_0_0_1px_var(--line-strong)]";
const FILTER_SELECT = "h-hit w-auto min-w-0 max-w-full pr-9 tab:max-w-[16rem]";

/** A depot in a native picker: its name, with the owner when known, so two holders' depots
 *  of the same name stay apart (a native option cannot draw the depot code). */
export function depotOptionLabel(d: DocumentsDepot): string {
  return d.accountHolder ? `${d.name} · ${d.accountHolder}` : d.name;
}

/** "Uploaded" / "Trade Republic": where a document came from, as plain neutral text. */
export function sourceLabel(
  source: string | null,
  t: (k: "sourcePytr" | "sourceUpload") => string,
) {
  return source === "pytr" ? t("sourcePytr") : t("sourceUpload");
}

/**
 * All documents, the full-width list at the end of the page: grouped by tax year (newest first),
 * filtered by depot and year (`?depot=`, `?dyear=`, shallow URL state) and a search over file
 * name, depot and year. A file name opens the document's details (`?doc=`); the row's own
 * buttons download it or open the delete confirm (`?delete=`).
 */
export function DocumentsLedgerList({
  documents,
  depots,
  depotOrder,
  onDownload,
}: {
  documents: InboxDocument[];
  depots: Map<string, DocumentsDepot>;
  /** The depots the depot filter offers, in list order. */
  depotOrder: DocumentsDepot[];
  onDownload: (doc: InboxDocument) => void;
}) {
  const t = useTranslations("TaxReports");
  const locale = useLocale();
  const searchParams = useSearchParams();
  // The filters live in state and the URL mirrors them (`replaceUrlParam`): a shallow write
  // does not reach `useSearchParams`, so reading them back from the router would never filter.
  // Back/forward changes the URL without a remount, so follow it when it changes.
  const urlDepot = searchParams.get("depot");
  const urlYear = searchParams.get("dyear");
  const [depot, setDepotState] = useState(urlDepot);
  const [year, setYearState] = useState(urlYear);
  const [seen, setSeen] = useState({ depot: urlDepot, year: urlYear });
  if (seen.depot !== urlDepot || seen.year !== urlYear) {
    setSeen({ depot: urlDepot, year: urlYear });
    setDepotState(urlDepot);
    setYearState(urlYear);
  }
  const setDepot = (v: string | null) => {
    setDepotState(v);
    replaceUrlParam("depot", v);
  };
  const setYear = (v: string | null) => {
    setYearState(v);
    replaceUrlParam("dyear", v);
  };
  const [query, setQuery] = useState("");
  const df = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }), [locale]);

  const years = useMemo(() => {
    const set = new Set(documents.map((d) => d.taxYear));
    return [...set].sort((a, b) => (a === null ? 1 : b === null ? -1 : b - a));
  }, [documents]);
  // A filter value the list no longer has (a deleted depot's last document) shows everything.
  const depotFilter = depot && depotOrder.some((d) => d.id === depot) ? depot : null;
  const yearFilter = year && years.some((y) => String(y ?? "none") === year) ? year : null;
  // A stale filter in the URL (a deleted depot's last document, a shared link) shows everything,
  // so drop it from the address bar too: the URL never claims a filter the list does not apply.
  useEffect(() => {
    if (depot && !depotFilter) replaceUrlParam("depot", null);
    if (year && !yearFilter) replaceUrlParam("dyear", null);
  }, [depot, depotFilter, year, yearFilter]);
  const shown = filterDocuments(documents, { depot: depotFilter, year: yearFilter, query });
  const groups = groupByYear(shown);
  const size = (n: number | null) => (n == null ? "—" : formatBytes(n, locale));

  const depotOf = (doc: InboxDocument) =>
    doc.portfolioId ? depots.get(doc.portfolioId) : undefined;
  const depotCell = (doc: InboxDocument) => {
    const d = depotOf(doc);
    const name = d?.name ?? doc.portfolioLabel;
    if (!name) return "—";
    return (
      <span className="grid min-w-0">
        <DepotName name={name} code={d?.code} />
        {d?.code && (
          <span className="truncate text-body-sm text-muted-foreground">
            <DepotOwnerLine depot={d} />
          </span>
        )}
      </span>
    );
  };

  const actions = (doc: InboxDocument) => {
    const name = doc.originalFilename ?? t("untitled");
    return (
      <span className="flex shrink-0 justify-end gap-1">
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("downloadNamed", { name })}
          onClick={() => onDownload(doc)}
        >
          <Download />
        </Button>
        <Button asChild variant="ghost" size="icon">
          <ReportDetailLink param="delete" value={doc.id} aria-label={t("deleteNamed", { name })}>
            <Trash2 aria-hidden />
          </ReportDetailLink>
        </Button>
      </span>
    );
  };

  const fileLink = (doc: InboxDocument) => (
    <ReportDetailLink
      param="doc"
      value={doc.id}
      className={cn(
        "flex min-h-hit min-w-0 items-center gap-2 rounded-sm font-medium underline-offset-4 hover:underline",
        FOCUS,
      )}
    >
      <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate">{doc.originalFilename ?? t("untitled")}</span>
    </ReportDetailLink>
  );

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2" data-testid="documents-filters">
        <Select
          aria-label={t("filterDepot")}
          value={depotFilter ?? ""}
          onChange={(e) => setDepot(e.target.value || null)}
          className={FILTER_SELECT}
        >
          <option value="">{t("allDepots")}</option>
          {depotOrder.map((d) => (
            <option key={d.id} value={d.id}>
              {depotOptionLabel(d)}
            </option>
          ))}
        </Select>
        <Select
          aria-label={t("filterYear")}
          value={yearFilter ?? ""}
          onChange={(e) => setYear(e.target.value || null)}
          className={FILTER_SELECT}
        >
          <option value="">{t("allYears")}</option>
          {years.map((y) => (
            <option key={y ?? "none"} value={String(y ?? "none")}>
              {y ?? t("noYear")}
            </option>
          ))}
        </Select>
        <span className="relative flex min-w-0 flex-1 items-center tab:max-w-72">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-4 size-4 text-muted-foreground"
          />
          <input
            type="search"
            aria-label={t("searchLabel")}
            placeholder={t("searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={cn(
              "h-hit w-full min-w-0 rounded-pill bg-card pl-10 text-base font-medium text-foreground placeholder:text-muted-foreground sm:text-body-sm [&::-webkit-search-cancel-button]:hidden",
              query ? "pr-11" : "pr-4",
              OUTLINE,
              FOCUS,
            )}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("searchClear")}
              className={cn(
                "absolute right-0 inline-flex size-hit items-center justify-center rounded-pill text-muted-foreground hover:text-foreground",
                FOCUS,
              )}
            >
              <X aria-hidden className="size-4" />
            </button>
          )}
        </span>
      </div>

      {groups.length === 0 ? (
        <p className="py-6 text-center text-body-sm text-muted-foreground">{t("noMatch")}</p>
      ) : (
        <div className="grid min-w-0" data-testid="documents-ledger">
          {/* Desktop: one table, a group heading row per year. */}
          <table className="hidden w-full table-fixed text-body lg:table">
            <caption className="sr-only">{t("ledgerTitle")}</caption>
            <thead>
              <tr className="text-left text-body-sm uppercase tracking-label text-muted-foreground">
                <th scope="col" className="w-[31%] pb-2 font-medium">
                  {t("colDocument")}
                </th>
                <th scope="col" className="w-[8%] pb-2 text-right font-medium">
                  {t("colYear")}
                </th>
                <th scope="col" className="w-[16%] pb-2 pl-4 font-medium">
                  {t("colSource")}
                </th>
                <th scope="col" className="w-[21%] pb-2 font-medium">
                  {t("colAccount")}
                </th>
                <th scope="col" className="w-[8%] pb-2 text-right font-medium">
                  {t("colSize")}
                </th>
                <th scope="col" className="w-[16%] pb-2 pl-4 font-medium">
                  {t("colDate")}
                </th>
                <th scope="col" className="w-28 pb-2">
                  <span className="sr-only">{t("colActions")}</span>
                </th>
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.year ?? "none"}>
                <tr>
                  <th
                    scope="colgroup"
                    colSpan={7}
                    className="border-t border-line pb-1 pt-3 text-left font-medium"
                  >
                    <span className="tabular">{g.year ?? t("noYear")}</span>{" "}
                    <span className="text-body-sm font-normal text-muted-foreground">
                      {t("groupCount", { count: g.docs.length })}
                    </span>
                  </th>
                </tr>
                {g.docs.map((doc) => (
                  <tr key={doc.id} className="border-t border-line" data-doc-row={doc.id}>
                    <td className="min-w-0 py-1 pr-3">{fileLink(doc)}</td>
                    <td className="tabular text-right">{doc.taxYear ?? "—"}</td>
                    <td className="truncate pl-4 text-muted-foreground">
                      {sourceLabel(doc.source, t)}
                    </td>
                    <td className="min-w-0 pr-3">{depotCell(doc)}</td>
                    <td className="tabular text-right text-muted-foreground">
                      {size(doc.sizeBytes)}
                    </td>
                    <td className="pl-4 text-muted-foreground">
                      {df.format(new Date(doc.storedAt))}
                    </td>
                    <td>{actions(doc)}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>

          {/* Below lg: cards grouped by year. */}
          <div className="grid min-w-0 lg:hidden">
            {groups.map((g) => (
              <section
                key={g.year ?? "none"}
                className="grid min-w-0"
                aria-label={String(g.year ?? t("noYear"))}
              >
                <h3 className="flex items-baseline gap-2 border-t border-line pb-1 pt-3 font-medium first:border-t-0">
                  <span className="tabular">{g.year ?? t("noYear")}</span>
                  <span className="text-body-sm font-normal text-muted-foreground">
                    {t("groupCount", { count: g.docs.length })}
                  </span>
                </h3>
                <ul className="grid min-w-0">
                  {g.docs.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex min-w-0 items-center gap-2 border-t border-line py-1"
                      data-doc-row={doc.id}
                    >
                      <div className="grid min-w-0 flex-1">
                        {fileLink(doc)}
                        <span className="truncate text-body-sm text-muted-foreground">
                          {sourceLabel(doc.source, t)} · {size(doc.sizeBytes)} ·{" "}
                          {df.format(new Date(doc.storedAt))}
                        </span>
                        <span className="min-w-0 text-body-sm">{depotCell(doc)}</span>
                      </div>
                      {actions(doc)}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
