"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { usePathname } from "@/i18n/navigation";
import { PageHeader } from "@/components/page-header";
import { ScopeLink } from "@/components/scope-link";
import { SettingsFrame } from "@/components/settings-frame/settings-frame";
import { RoutePills } from "@/components/settings-frame/jump-pills";
import {
  REPORT_PAGES,
  isReportSubPage,
  reportKeyFor,
  reportPills,
  type ReportKey,
  type ReportPage,
} from "@/lib/reports/report-nav";
import { cn } from "@/lib/utils";

/**
 * The frame of every report page (STRUCTURE-reports rounds 6/7): the header, the Reports pill
 * row from 760px, then the page's own sections on the shared grid (`SettingsColumns` /
 * `SettingsSection` from `components/settings-frame`, with `sideTwoUp` for the report rule:
 * side boxes two across between 760 and 1199px; Documents was checked at 768 and 1024).
 *
 * - **Header**: title, an optional subtitle (a tagline: hidden on phones unless
 *   `subtitleOnPhones`, for a line that carries state, such as Tax's regime), then the `controls` slot (scope
 *   or period pickers, cost method) and the `actions` slot (Export, Upload) on the right; on
 *   phones they take their own row under the title.
 * - **Hub** (`/reports`): the top bar already names it, so the title is for screen readers only
 *   and there is no title row (a `subtitle` is not drawn): `controls`/`actions` sit at the right
 *   end of the pill row. Phones have no pill row, so the hub page places its own phone copy
 *   (after the report tiles).
 * - **Pills** (760px up): Overview, Income, Realized P&L, Costs, Savings, Tax, Gold, Documents,
 *   links to the sibling reports. The current one follows the URL (`reportKeyFor`): Tax stays
 *   marked on `/tax/return`, Overview only on `/reports` itself.
 * - **Phones**: no pill row. `/reports` is the menu; every other report gets a back link to it
 *   and the eyebrow "Reports" ("Reports · Tax" on a sub-page such as `/tax/return`, whose back
 *   button goes to its report: "Back to Tax").
 *
 * Render it in every state of a page (data, empty, error) and in its `loading.tsx`, so the pill
 * row never blinks out while a sibling report loads.
 */
export function ReportFrame({
  title,
  subtitle,
  subtitleOnPhones = false,
  controls,
  actions,
  pages = REPORT_PAGES,
  className,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  /** Keep the subtitle on phones (it states something, not just what the page is). */
  subtitleOnPhones?: boolean;
  /** Scope / period / method pickers: view state, they never save. */
  controls?: React.ReactNode;
  /** Page actions (Export, Upload). */
  actions?: React.ReactNode;
  /** The report list (tests and the kit); defaults to `REPORT_PAGES`. */
  pages?: readonly ReportPage[];
  className?: string;
  children?: React.ReactNode;
}) {
  const t = useTranslations("ReportFrame");
  const pathname = usePathname();
  const current = reportKeyFor(pathname, pages);
  const isHub = current === "overview";
  // A closed map, not a template-literal key (every label is checked at build time).
  const labels: Record<ReportKey, string> = {
    overview: t("pills.overview"),
    income: t("pills.income"),
    trades: t("pills.trades"),
    costs: t("pills.costs"),
    savings: t("pills.savings"),
    tax: t("pills.tax"),
    gold: t("pills.gold"),
    documents: t("pills.documents"),
  };
  const parent = current && pages.find((p) => p.key === current);

  const sub = Boolean(parent && isReportSubPage(pathname, pages));
  const eyebrow = sub && parent ? t("eyebrowSub", { parent: labels[parent.key] }) : t("eyebrow");
  // A sub-page (`/tax/return`) goes back to its report, every other report to the menu.
  const back =
    sub && parent
      ? { href: parent.href, label: t("backTo", { parent: labels[parent.key] }) }
      : { href: "/reports", label: t("back") };

  const action =
    controls || actions ? (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {controls}
        {actions}
      </div>
    ) : undefined;

  const routePills = (
    <RoutePills
      label={t("navLabel")}
      currentId={current}
      className={isHub ? "flex-1" : undefined}
      items={reportPills(pages).map((p) => ({
        id: p.key,
        href: p.href,
        label: labels[p.key],
      }))}
      renderLink={({ children: label, className: linkClass, ...rest }) => (
        <ScopeLink {...rest} className={cn(linkClass)}>
          {label}
        </ScopeLink>
      )}
    />
  );

  if (isHub) {
    return (
      <SettingsFrame
        className={className}
        header={<PageHeader title={title} titleHidden />}
        pills={
          // The actions sit beside the <nav>, not in it: they are not navigation, and the pills
          // scroll sideways when they overflow.
          <div className="hidden min-w-0 items-center gap-3 tab:flex">
            {routePills}
            {action && <div className="ml-auto shrink-0">{action}</div>}
          </div>
        }
      >
        {children}
      </SettingsFrame>
    );
  }

  return (
    <SettingsFrame
      className={className}
      header={
        <PageHeader
          title={title}
          subtitle={
            subtitle && !subtitleOnPhones ? (
              <span className="hidden truncate tab:block">{subtitle}</span>
            ) : (
              subtitle
            )
          }
          eyebrow={eyebrow}
          backHref={back.href}
          backLabel={back.label}
          desktopBack={false}
          backFrom="tab"
          action={action}
          className="mb-0"
        />
      }
      pills={routePills}
    >
      {children}
    </SettingsFrame>
  );
}
