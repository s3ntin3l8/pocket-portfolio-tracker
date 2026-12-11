"use client";

import { useLocale, useTranslations } from "next-intl";
import { BentoBox } from "@/components/holdings/bento-box";
import { Link } from "@/i18n/navigation";
import { ReportFrame } from "@/components/reports/frame/report-frame";
import {
  ReportBreakdown,
  ReportBreakdowns,
  ReportLeadBox,
  ReportLedger,
  ReportStrip,
} from "@/components/reports/frame/report-slots";
import { ReportDetailLink, ReportDetailOverlay } from "@/components/reports/frame/report-detail";
import { SettingsColumns, SettingsSection } from "@/components/settings-frame/settings-frame";
import { REPORT_PAGES } from "@/lib/reports/report-nav";
import {
  INCOME_BAR_CLASS,
  NEUTRAL_STEPS,
  gainLossBarClass,
  gainLossTextClass,
  neutralStepStyle,
} from "@/lib/reports/report-colour";
import { cn, formatMoney, formatSignedMoney } from "@/lib/utils";

/** Every report, Costs included: the kit shows the pill the flag still hides on real pages. */
const KIT_PAGES = REPORT_PAGES.map((p) => ({ ...p, enabled: true }));

/** Demo rows: generic instruments, synthetic amounts. Kit labels are fixed English demo copy
 *  (development only, like the settings kit's demo strings); the frame's own words are i18n. */
const ROWS = [
  { id: "a", name: "World equity ETF", kind: 0, amount: 412.5 },
  { id: "b", name: "Bond fund", kind: 1, amount: -86.2 },
  { id: "c", name: "Dividend stock", kind: 2, amount: 129.9 },
  { id: "d", name: "Gold plan", kind: 3, amount: 0 },
];

const KINDS = ["Order", "Savings plan", "Account", "Financing", "Other"];
const KIND_SHARES = [38, 26, 18, 12, 6];

export function ReportsKit() {
  const t = useTranslations("ReportFrame");
  const locale = useLocale();
  const eur = (n: number) => formatMoney(n, "EUR", locale);
  const signed = (n: number) => formatSignedMoney(n, "EUR", locale);
  const max = Math.max(...ROWS.map((r) => Math.abs(r.amount)));

  return (
    <ReportFrame
      title="Reports kit"
      subtitle="The shared report frame, slots and details overlay"
      pages={KIT_PAGES}
    >
      <ReportStrip
        label="At a glance"
        lead={{
          key: "total",
          label: "Total return · closed trades",
          value: <span className={gainLossTextClass(3626)}>{signed(3626)}</span>,
          sub: "+36.0% on €10,073.00 invested",
        }}
        figures={[
          { key: "realized", label: "Realized", value: signed(3247), sub: "all time" },
          { key: "income", label: "Income while held", value: eur(379) },
          { key: "year", label: "This year", value: signed(1495.7), sub: "2026" },
          { key: "win", label: "Win / loss", value: "77.8%", sub: "7 of 9 closed" },
        ]}
      />

      <SettingsColumns
        sideTwoUp
        main={
          <>
            <ReportLeadBox
              title="Costs by kind"
              description="Five kinds, five neutral steps: costs are never red."
            >
              <div className="flex h-3 gap-0.5 overflow-hidden rounded-pill" aria-hidden>
                {KIND_SHARES.map((share, i) => (
                  <span
                    key={KINDS[i]}
                    data-step={NEUTRAL_STEPS[i]}
                    style={{ ...neutralStepStyle(i), width: `${share}%` }}
                  />
                ))}
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
                {KINDS.map((kind, i) => (
                  <li key={kind} className="flex items-center gap-1.5">
                    <span aria-hidden className="size-2.5 rounded-xs" style={neutralStepStyle(i)} />
                    {kind} · {KIND_SHARES[i]}%
                  </li>
                ))}
              </ul>
            </ReportLeadBox>
            <ReportBreakdowns>
              <ReportBreakdown title="Gains and losses">
                <ul className="grid gap-2">
                  {ROWS.map((r) => (
                    <li key={r.id} className="grid gap-1">
                      <span className="flex justify-between gap-3 text-body-sm">
                        <span className="truncate">{r.name}</span>
                        <span className={cn("tabular", gainLossTextClass(r.amount))}>
                          {r.amount === 0 ? "—" : signed(r.amount)}
                        </span>
                      </span>
                      <span className="h-1.5 overflow-hidden rounded-pill bg-muted" aria-hidden>
                        <span
                          className={cn("block h-full", gainLossBarClass(r.amount))}
                          style={{ width: `${(Math.abs(r.amount) / max) * 100}%` }}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              </ReportBreakdown>
              <ReportBreakdown title="Income received">
                <p className="tabular text-xl font-medium">{eur(379)}</p>
                <span className="h-1.5 overflow-hidden rounded-pill bg-muted" aria-hidden>
                  <span className={cn("block h-full w-3/4", INCOME_BAR_CLASS)} />
                </span>
              </ReportBreakdown>
            </ReportBreakdowns>
          </>
        }
        side={
          <>
            <BentoBox title="About these figures" tone="side">
              <p className="text-body-sm text-muted-foreground">
                Context and small forms go in the side column; pure data spans the full width.
              </p>
            </BentoBox>
            <BentoBox title="What counts here" tone="side">
              <p className="text-body-sm text-muted-foreground">
                Green and red only for money earned or lost; depot colours only name a depot.
              </p>
            </BentoBox>
          </>
        }
      />

      <SettingsSection id="ledger">
        <ReportLedger title="Ledger" aside={<span className="text-body-sm">{ROWS.length}</span>}>
          <ul className="grid">
            {ROWS.map((r) => (
              <li key={r.id} className="border-t border-line first:border-t-0">
                <ReportDetailLink
                  param="row"
                  value={r.id}
                  className="flex min-h-hit items-center justify-between gap-3 rounded-sm px-1 text-body hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="truncate">{r.name}</span>
                  <span className={cn("tabular", gainLossTextClass(r.amount))}>
                    {r.amount === 0 ? "—" : signed(r.amount)}
                  </span>
                </ReportDetailLink>
              </li>
            ))}
          </ul>
        </ReportLedger>
      </SettingsSection>

      <ReportDetailOverlay
        param="row"
        title={(id) => ROWS.find((r) => r.id === id)?.name ?? ""}
        description={() => t("pills.trades")}
        footer={() => (
          <Link
            href="/transactions"
            className="inline-flex min-h-hit items-center rounded-pill px-4 text-body-sm font-semibold uppercase tracking-label shadow-[inset_0_0_0_1px_var(--line-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Open in Activity
          </Link>
        )}
      >
        {(id) => {
          const row = ROWS.find((r) => r.id === id);
          if (!row) return null;
          return (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-body">
              <dt className="text-muted-foreground">Kind</dt>
              <dd className="text-right">{KINDS[row.kind]}</dd>
              <dt className="text-muted-foreground">Result</dt>
              <dd className={cn("tabular text-right", gainLossTextClass(row.amount))}>
                {row.amount === 0 ? "—" : signed(row.amount)}
              </dd>
            </dl>
          );
        }}
      </ReportDetailOverlay>
    </ReportFrame>
  );
}
