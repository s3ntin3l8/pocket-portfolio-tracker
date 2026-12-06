/**
 * The Reports sub-navigation (STRUCTURE-reports round 7): one list drives the pill row, the
 * active pill and the phone eyebrow (labels: `ReportFrame.pills.<key>`), so a new report is one entry here.
 *
 * Order: Overview, Income, Realized P&L, Costs, Savings, Tax, Gold, Documents. Costs is listed
 * but stays hidden (`enabled: false`) until its route exists; the tax-return figures live under
 * Tax (`/tax/return`), so Tax stays marked there.
 */
export type ReportKey =
  "overview" | "income" | "trades" | "costs" | "savings" | "tax" | "gold" | "documents";

export interface ReportPage {
  key: ReportKey;
  href: string;
  /** False while the page has no route yet: the pill is not drawn and nothing marks it. */
  enabled: boolean;
}

export const REPORT_PAGES: readonly ReportPage[] = [
  { key: "overview", href: "/reports", enabled: true },
  { key: "income", href: "/income", enabled: true },
  { key: "trades", href: "/trades", enabled: true },
  { key: "costs", href: "/reports/costs", enabled: false },
  { key: "savings", href: "/savings", enabled: true },
  { key: "tax", href: "/tax", enabled: true },
  { key: "gold", href: "/reports/gold", enabled: true },
  { key: "documents", href: "/reports/documents", enabled: true },
];

/** The pills drawn: every enabled page, in order. */
export function reportPills(pages: readonly ReportPage[] = REPORT_PAGES): ReportPage[] {
  return pages.filter((p) => p.enabled);
}

const under = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

/**
 * The report a pathname (locale already stripped) belongs to, or null outside Reports.
 * Overview matches `/reports` exactly, because Gold, Documents and Costs live below it; every
 * other report matches its own path and everything below it (`/tax/return` is Tax). The most
 * specific (longest) match wins.
 */
export function reportKeyFor(
  pathname: string,
  pages: readonly ReportPage[] = REPORT_PAGES,
): ReportKey | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  let best: ReportPage | null = null;
  for (const page of pages) {
    if (!page.enabled) continue;
    const hit = page.key === "overview" ? path === page.href : under(path, page.href);
    if (hit && (!best || page.href.length > best.href.length)) best = page;
  }
  return best?.key ?? null;
}

/**
 * Whether a pathname is a sub-page of a report (deeper than the report's own path, e.g.
 * `/tax/return`): its phone eyebrow names the parent ("Reports · Tax").
 */
export function isReportSubPage(
  pathname: string,
  pages: readonly ReportPage[] = REPORT_PAGES,
): boolean {
  const key = reportKeyFor(pathname, pages);
  if (!key || key === "overview") return false;
  const page = pages.find((p) => p.key === key)!;
  const path = pathname.replace(/\/+$/, "");
  return path !== page.href;
}
