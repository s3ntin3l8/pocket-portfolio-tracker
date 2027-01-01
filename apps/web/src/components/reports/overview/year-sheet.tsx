"use client";

import * as React from "react";
import { ChevronRight, Download } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { YearLedger, YearLedgerRow } from "@portfolio/api-client";
import { DataState } from "@/components/data-state";
import { ExportCsvButton } from "@/components/export-csv-button";
import { ScopeLink } from "@/components/scope-link";
import { Button } from "@/components/ui/button";
import { ReportDetailOverlay, useReportDetail } from "@/components/reports/frame/report-detail";
import {
  byStoredAtDesc,
  documentsCoverage,
  uploadParam,
  type CoverageDepot,
} from "@/lib/reports/documents-coverage";
import { retryAfterOf } from "@/lib/data-status";
import { taxReturnHref } from "@/lib/reports/tax-return";
import type { DocumentsResult } from "@/lib/server-api/documents";
import { gainLossBarClass, gainLossTextClass, neutralStepStyle } from "@/lib/reports/report-colour";
import { paidKinds, rowForParam, yearCsv, type SheetLine } from "@/lib/reports/overview";
import { cn, formatMoney, formatPercent, formatSignedMoney } from "@/lib/utils";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

interface Line {
  key: string;
  label: string;
  sub?: string;
  value: React.ReactNode;
  href: string;
  /** For the year's CSV: the API's decimal string ("" when not measured), its currency and
   *  the basis note. */
  csv: Omit<SheetLine, "figure">;
}

/** Start value, net contributed and gain side by side, each as wide as its size (a withdrawal
 *  or a loss too); a year measured at zero throughout is the bare track. Decorative: the sheet
 *  writes all three amounts. */
function GainBar({ start, contributed, gain }: Record<"start" | "contributed" | "gain", number>) {
  const total = Math.abs(start) + Math.abs(contributed) + Math.abs(gain);
  const width = (v: number) => ({ width: `${total === 0 ? 0 : (Math.abs(v) / total) * 100}%` });
  return (
    <div aria-hidden data-gain-bar className="flex h-2 overflow-hidden rounded-full bg-muted">
      <span data-segment="start" style={{ ...width(start), ...neutralStepStyle(3) }} />
      <span data-segment="contributed" style={{ ...width(contributed), ...neutralStepStyle(1) }} />
      <span data-segment="gain" style={width(gain)} className={gainLossBarClass(gain)} />
    </div>
  );
}

/**
 * The year sheet (`?year=2025`): one year read across every report (STRUCTURE-reports round 7
 * §3), in the report details overlay. Each line links into its report, filtered to that year
 * where the report has a year (`?year=` on Income, Realized P&L, Costs and Tax).
 *
 * Every figure is that year's row of `/networth/years`, the start value (`netWorthYearStart`)
 * and the gain on the year (`gain`) included; the bar only scales them.
 * The tax reports are the year's documents and the depots expected to have one (the Documents
 * report's own coverage rule). A finished year with a German tax estimate also links to the
 * figures for the tax return (`/tax/return?year=`, Anlage KAP).
 */
export function YearSheet({
  ledger,
  documents,
  depots,
  currentYear,
}: {
  ledger: YearLedger;
  documents: DocumentsResult;
  depots: CoverageDepot[];
  currentYear: number;
}) {
  const t = useTranslations("Reports.sheet");
  const tk = useTranslations("CostsReport.kinds");
  const tg = useTranslations("Gain");
  const locale = useLocale();
  const { close } = useReportDetail("year");
  const currency = ledger.currency;
  const m = (v: string | number) => formatMoney(Number(v), currency, locale);
  const pct = (v: string) => formatPercent(Number(v), locale);
  const day = (date: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
      new Date(`${date}T00:00:00Z`),
    );
  const coverage = React.useMemo(
    () => documentsCoverage(depots, documents.status === "ok" ? documents.data : [], currentYear),
    [depots, documents, currentYear],
  );
  const kindName: Record<string, string> = {
    order: tk("order"),
    savingsPlan: tk("savingsPlan"),
    account: tk("account"),
    financing: tk("financing"),
    other: tk("other"),
  };

  const lines = (row: YearLedgerRow): Line[] => {
    const y = row.year;
    const tax = row.tax;
    const kinds = paidKinds(row.fees);
    const realized = Number(row.realizedGains);
    const taxSub =
      tax.estimated === null
        ? tax.unavailable === "holder_level"
          ? t("holderLevelSub")
          : t("noAllowanceSub")
        : [
            t("estTaxSub"),
            tax.allowanceUsed !== null ? t("allowanceSub", { amount: m(tax.allowanceUsed) }) : null,
            tax.partial ? t("partialSub") : null,
          ]
            .filter(Boolean)
            .join(" · ");
    const cash = Number(row.income.cashInterest);
    const incomeSub = [
      t("incomeSub", { gross: m(row.income.gross), withheld: m(row.income.taxWithheld) }),
      cash !== 0 ? t("cashInterestSub", { amount: m(row.income.cashInterest) }) : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const costsSub =
      kinds.length === 0
        ? t("costsNone")
        : kinds.map((k) => `${kindName[k.kind]} ${m(k.amount)}`).join(" · ");
    return [
      {
        key: "contributed",
        label: t("netContributed"),
        sub: t("netContributedSub"),
        value: m(row.netContributed),
        href: "/savings",
        csv: { amount: row.netContributed, currency, note: "" },
      },
      {
        key: "income",
        label: t("income"),
        sub: incomeSub,
        value: m(row.income.net),
        href: `/income?year=${y}`,
        csv: { amount: row.income.net, currency, note: incomeSub },
      },
      {
        key: "realized",
        label: t("realized"),
        sub: t("realizedSub"),
        value:
          realized === 0 ? (
            m(0)
          ) : (
            <span className={gainLossTextClass(realized)}>
              {formatSignedMoney(realized, currency, locale)}
            </span>
          ),
        href: `/trades?year=${y}`,
        csv: { amount: row.realizedGains, currency, note: t("realizedSub") },
      },
      {
        key: "costs",
        label: t("costs"),
        sub: costsSub,
        value: m(row.fees.total),
        href: `/reports/costs?year=${y}`,
        csv: { amount: row.fees.total, currency, note: costsSub },
      },
      {
        key: "tax",
        label: t("estTax"),
        sub: taxSub,
        value: tax.estimated === null ? "—" : m(tax.estimated),
        href: `/tax?year=${y}`,
        csv: { amount: tax.estimated ?? "", currency, note: taxSub },
      },
      ...(ledger.regime === "DE" && !row.ytd && tax.estimated !== null
        ? [
            {
              key: "taxReturn",
              label: t("taxReturn"),
              sub: t("taxReturnSub"),
              value: t("taxReturnForm"),
              // Per person: no holder here, so the page opens on its first person with tabs.
              href: taxReturnHref(null, y, currentYear),
              csv: {
                amount: "",
                currency: "",
                note: `${t("taxReturnForm")} · ${t("taxReturnSub")}`,
              },
            },
          ]
        : []),
      {
        key: "twr",
        label: t("twr"),
        sub: t("twrSub"),
        value:
          row.twr === null ? (
            "—"
          ) : (
            <span className={gainLossTextClass(Number(row.twr))}>{pct(row.twr)}</span>
          ),
        href: "/insights",
        csv: { amount: row.twr ?? "", currency: "", note: t("twr") },
      },
      {
        key: "xirr",
        label: t("xirr"),
        sub: t("xirrSub"),
        value:
          row.xirr === null ? (
            "—"
          ) : (
            <span className={gainLossTextClass(Number(row.xirr))}>{pct(row.xirr)}</span>
          ),
        href: "/insights",
        csv: { amount: row.xirr ?? "", currency: "", note: t("xirr") },
      },
    ];
  };

  const title = (value: string) => {
    const row = rowForParam(ledger.years, value);
    if (!row) return value;
    return row.ytd ? t("titleYtd", { year: row.year }) : t("yearTitle", { year: row.year });
  };

  return (
    <ReportDetailOverlay
      param="year"
      title={title}
      description={() => t("description")}
      footer={(value) => {
        const row = rowForParam(ledger.years, value);
        if (!row) return null;
        const valueLine: SheetLine = {
          figure: row.ytd ? t("valueToday") : t("valueEnd"),
          amount: row.netWorthYearEnd?.value ?? "",
          currency,
          note: row.netWorthYearEnd ? row.netWorthYearEnd.date : "",
        };
        const startLine: SheetLine = {
          figure: t("valueStart"),
          amount: row.netWorthYearStart?.value ?? "",
          currency,
          note: row.netWorthYearStart?.date ?? "",
        };
        const gainLine: SheetLine = {
          figure: t("gain"),
          amount: row.gain ?? "",
          currency,
          note: row.gain === null ? t("gainNone") : tg("basisContributed"),
        };
        const figures = lines(row).map((l) => ({ figure: l.label, ...l.csv }));
        const csv = yearCsv(
          [startLine, valueLine, gainLine, ...figures],
          t.raw("csvHeaders") as [string, string, string, string],
        );
        return (
          <>
            <ExportCsvButton
              filename={`year-${row.year}.csv`}
              headers={csv.headers}
              rows={csv.rows}
              label={t("export", { year: row.year })}
            />
            <Button type="button" onClick={close}>
              {t("done")}
            </Button>
          </>
        );
      }}
    >
      {(value) => {
        const row = rowForParam(ledger.years, value);
        if (!row) return null;
        const start = row.netWorthYearStart;
        const end = row.netWorthYearEnd;
        const gain = row.gain === null ? null : Number(row.gain);
        // One annual report per depot (its newest upload), as the coverage counts depots; other
        // documents and a document without a depot keep their own row.
        const seen = new Set<string>();
        const docs =
          documents.status === "ok"
            ? documents.data
                .filter((d) => d.taxYear === row.year)
                .sort(byStoredAtDesc)
                .filter((d) => {
                  if (!d.portfolioId || d.kind !== "annual_tax_report") return true;
                  if (seen.has(d.portfolioId)) return false;
                  seen.add(d.portfolioId);
                  return true;
                })
            : [];
        const yearIndex = coverage.years.indexOf(row.year);
        const expected =
          yearIndex < 0
            ? []
            : coverage.rows.filter((r) => r.cells[yearIndex]?.kind !== "none").map((r) => r);
        const missing =
          yearIndex < 0 ? [] : expected.filter((r) => r.cells[yearIndex]?.kind === "missing");
        return (
          <div data-year-sheet={row.year} className="grid gap-5">
            <div className="grid gap-0.5">
              <span className="text-body-sm text-muted-foreground">
                {row.ytd ? t("valueToday") : t("valueEnd")}
              </span>
              <span className="tabular text-hero font-light">{end ? m(end.value) : "—"}</span>
              <span className="text-body-sm text-muted-foreground">
                {end
                  ? [
                      start ? t("fromStart", { amount: m(start.value), year: row.year }) : null,
                      row.ytd ? t("asOf", { date: day(end.date) }) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : t("valueNone")}
              </span>
            </div>

            {gain !== null && start ? (
              <div className="grid gap-2">
                <GainBar
                  start={Number(start.value)}
                  contributed={Number(row.netContributed)}
                  gain={gain}
                />
                <div data-year-gain className="flex items-baseline justify-between gap-3">
                  <span className="grid min-w-0">
                    <span className="text-body">{t("gain")}</span>
                    <span className="text-body-sm text-muted-foreground">
                      {tg("basisContributed")}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "tabular whitespace-nowrap text-body font-medium",
                      gainLossTextClass(gain),
                    )}
                  >
                    {gain === 0 ? m(0) : formatSignedMoney(gain, currency, locale)}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-body-sm text-muted-foreground">{t("gainNone")}</p>
            )}

            <ul className="grid">
              {lines(row).map((l) => (
                <li key={l.key} className="border-t border-line first:border-t-0">
                  <ScopeLink
                    href={l.href}
                    data-sheet-line={l.key}
                    className={cn(
                      "group grid min-h-hit grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-3 rounded-sm py-2.5 hover:bg-muted/50",
                      FOCUS,
                    )}
                  >
                    <span className="grid min-w-0">
                      <span className="text-body">{l.label}</span>
                      {l.sub && <span className="text-body-sm text-muted-foreground">{l.sub}</span>}
                    </span>
                    <span className="tabular whitespace-nowrap text-body font-medium">
                      {l.value}
                    </span>
                    <ChevronRight
                      aria-hidden
                      className="size-4 text-muted-foreground group-hover:text-foreground"
                    />
                  </ScopeLink>
                </li>
              ))}
            </ul>

            <section className="grid gap-2" aria-labelledby={`year-docs-${row.year}`}>
              <div className="flex items-baseline justify-between gap-3">
                <h3
                  id={`year-docs-${row.year}`}
                  className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground"
                >
                  {t("docs", { year: row.year })}
                </h3>
                {documents.status === "ok" && !row.ytd && expected.length > 0 && (
                  <span className="text-body-sm text-muted-foreground">
                    {t("docsCount", {
                      in: expected.length - missing.length,
                      total: expected.length,
                    })}
                  </span>
                )}
              </div>
              {documents.status !== "ok" ? (
                <DataState compact status={documents.status} retryAfter={retryAfterOf(documents)} />
              ) : row.ytd ? (
                <p className="text-body-sm text-muted-foreground">
                  {t("docsArrive", { year: row.year })}
                </p>
              ) : docs.length === 0 && missing.length === 0 ? (
                <p className="text-body-sm text-muted-foreground">
                  {t("docsNone", { year: row.year })}
                </p>
              ) : (
                <ul className="grid">
                  {docs.map((d) => (
                    <li key={d.id} className="border-t border-line first:border-t-0">
                      <ScopeLink
                        href={`/reports/documents?doc=${encodeURIComponent(d.id)}`}
                        className={cn(
                          "flex min-h-hit items-center gap-3 rounded-sm py-2 hover:bg-muted/50",
                          FOCUS,
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate text-body">
                          {depots.find((p) => p.id === d.portfolioId)?.name ??
                            d.originalFilename ??
                            d.id}
                        </span>
                        <span className="text-body-sm text-muted-foreground">
                          {d.source === "pytr" ? t("fromTr") : t("uploaded")}
                          {d.kind !== "annual_tax_report" && ` · ${t("otherDoc")}`}
                        </span>
                        <Download aria-hidden className="size-4 text-muted-foreground" />
                      </ScopeLink>
                    </li>
                  ))}
                  {missing.map((r) => (
                    <li key={r.depot.id} className="border-t border-line first:border-t-0">
                      <ScopeLink
                        href={`/reports/documents?upload=${encodeURIComponent(uploadParam(r.depot.id, row.year))}`}
                        className={cn(
                          "flex min-h-hit items-center gap-3 rounded-sm py-2 hover:bg-muted/50",
                          FOCUS,
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate text-body">{r.depot.name}</span>
                        <span className="text-body-sm text-muted-foreground">
                          {t("docMissing")}
                        </span>
                        <span className="text-body-sm font-semibold uppercase tracking-label">
                          {t("upload")}
                        </span>
                      </ScopeLink>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        );
      }}
    </ReportDetailOverlay>
  );
}
