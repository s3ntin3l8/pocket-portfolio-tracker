import { TriangleAlert } from "lucide-react";
import { DepotCode } from "@/components/depot-code";
import type { TaxDistribution, AllowanceUsage } from "@portfolio/api-client";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { cn, formatMoney, formatMoneyWhole } from "@/lib/utils";
import { TaxBox, TaxNote } from "./tax-table";

/** The currency German tax amounts (Sparerpauschbetrag, FSA slices) are denominated in. */
const DE_TAX_AMOUNT_CURRENCY = "EUR";

/** Loosely-typed next-intl translator scoped to the `Tax` namespace — the same shape as
 *  `getTranslations("Tax")` (server) or `useTranslations("Tax")` (client), threaded down
 *  as a prop rather than re-derived in each subcomponent. */
export type TaxTranslator = (key: string, values?: Record<string, string | number>) => string;

type Money = (n: string | number) => string;

/** A signed amount ("+€1,051.09", "−€22.78"); zero has no sign. */
export function signedMoney(n: string | number, money: Money): string {
  const v = Number(n);
  return v > 0 ? `+${money(v)}` : money(v);
}

export interface KvRow {
  label: string;
  value: React.ReactNode;
  /** Under the value: its basis or what it is measured against. */
  sub?: React.ReactNode;
  valueClassName?: string;
}

/** Label left, value right with its sub-label under it; rows divided by a 1px line. */
export function KvRows({ rows, className }: { rows: readonly KvRow[]; className?: string }) {
  return (
    <dl className={cn("grid", className)}>
      {rows.map((r) => (
        <div
          key={r.label}
          className="flex min-h-hit items-baseline justify-between gap-3 border-t border-line py-2"
        >
          <dt className="min-w-0 text-body-sm text-muted-foreground">{r.label}</dt>
          <dd className="grid min-w-0 text-right">
            <span className={cn("tabular whitespace-nowrap font-medium", r.valueClassName)}>
              {r.value}
            </span>
            {r.sub && <span className="text-body-sm text-muted-foreground">{r.sub}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A box's lead figure: optional label above, the figure, and its description. */
function Lead({
  label,
  value,
  size = "hero",
  children,
}: {
  label?: string;
  value: string;
  size?: "hero" | "display";
  children?: React.ReactNode;
}) {
  return (
    <div className="grid min-w-0 gap-0.5">
      {label && <span className="text-body-sm text-muted-foreground">{label}</span>}
      <p
        className={cn(
          // Money never ends in an ellipsis: a long amount wraps at its space instead.
          "tabular break-words font-light",
          size === "hero" ? "text-hero" : "text-display",
        )}
      >
        {value}
      </p>
      {children}
    </div>
  );
}

/** An ink bar on the raised surface (decorative: the figure beside it carries the number). */
export function AllowanceBar({ pct, className }: { pct: number; className?: string }) {
  const w = Math.min(100, Math.max(0, pct));
  return (
    <span
      aria-hidden
      data-testid="allowance-bar"
      className={cn("block h-2 overflow-hidden rounded-pill bg-muted", className)}
    >
      <i className="block h-full rounded-pill bg-foreground" style={{ width: `${w}%` }} />
    </span>
  );
}

/** One depot's FSA allocation, as the distribution box lists it. */
export interface FsaDepot {
  id: string;
  name: string;
  code: DepotCodeValue;
  /** The depot's allocation (decimal string, EUR). */
  allocated: string;
  /** How much of it the depot's own bookings have used (EUR, from the API's
   *  `distribution.depots`); null when unknown — shown as "—", never as 0. */
  used: string | null;
  /** What the depot's bookings count beyond its allocation (EUR); above zero = over it. */
  taxableExcess: string | null;
}

/**
 * The holder's allowance cap, how much of it the depots' FSAs allocate and what is left; then
 * each depot with "used of allocated" (the API's per-depot figure, docs/tax.md "Per-depot FSA
 * usage"), the bar filled by usage. A depot over its allocation says so in words, not colour.
 */
export function DistributionBox({
  distribution: d,
  depots,
  locale,
  t,
  className,
}: {
  distribution: TaxDistribution;
  depots: readonly FsaDepot[];
  locale: string;
  t: TaxTranslator;
  className?: string;
}) {
  // The cap and the per-depot FSA slices are euro amounts (the Sparerpauschbetrag is set in
  // law in EUR), so they are shown in their own currency — not the page's display currency,
  // which would label €1,000 as e.g. "IDR 1,000". Whole euros drop the ".00".
  const euro = d.currency ?? DE_TAX_AMOUNT_CURRENCY;
  const money = (n: string | number) => formatMoneyWhole(Number(n), euro, locale);
  // A depot's usage keeps its cents ("€214.60 of €300"), as the bank statement shows it.
  const moneyCents = (n: string | number) => formatMoney(Number(n), euro, locale);
  const cap = Number(d.holderAllowanceCap);
  const allocPct = cap > 0 ? Math.round((Number(d.totalAllocated) / cap) * 100) : 0;
  const figures = [
    {
      key: "cap",
      label: t("distribution.cap"),
      value: money(d.holderAllowanceCap),
      sub: t("distribution.capDesc"),
    },
    {
      key: "allocated",
      label: t("distribution.allocated"),
      value: money(d.totalAllocated),
      sub: `${allocPct}%`,
    },
    {
      key: "remaining",
      label: t("distribution.remaining"),
      value: money(d.remainingToDistribute),
      sub: t("distribution.remainingDesc"),
    },
  ];

  return (
    <TaxBox title={t("distribution.title")} className={cn("@container", className)}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 @min-[24rem]:grid-cols-3">
        {figures.map((f, i) => (
          <div
            key={f.key}
            className={cn("grid min-w-0 content-start", i === 0 && "@max-[24rem]:col-span-2")}
          >
            <dt className="text-body-sm text-muted-foreground">{f.label}</dt>
            <dd className="tabular whitespace-nowrap text-heading font-normal">{f.value}</dd>
            <dd className="hyphens-manual text-body-sm text-muted-foreground">{f.sub}</dd>
          </div>
        ))}
      </dl>
      {depots.length > 0 && (
        <ul className="grid">
          {depots.map((p) => (
            <li
              key={p.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-t border-line py-2.5"
            >
              <span className="flex min-w-0 items-center gap-2">
                <DepotCode code={p.code} />
                <span className="truncate">{p.name}</span>
              </span>
              {Number(p.allocated) > 0 ? (
                <span className="tabular whitespace-nowrap font-medium">
                  {p.used == null ? "—" : moneyCents(p.used)}{" "}
                  <span className="font-normal text-muted-foreground">
                    {t("distribution.ofAllocated", { allocated: money(p.allocated) })}
                  </span>
                </span>
              ) : (
                <span className="whitespace-nowrap text-muted-foreground">
                  {t("distribution.noAllocation")}
                </span>
              )}
              {/* Filled by usage; with no figure (or no allocation) there is nothing to fill:
                  an empty bar would read as "nothing used". */}
              {p.used != null && Number(p.allocated) > 0 && (
                <AllowanceBar
                  className="col-span-2 h-1.5"
                  pct={(Number(p.used) / Number(p.allocated)) * 100}
                />
              )}
              {p.taxableExcess != null && Number(p.taxableExcess) > 0 && (
                <span className="col-span-2 text-body-sm text-muted-foreground">
                  {Number(p.allocated) > 0
                    ? t("distribution.overDepot", { excess: moneyCents(p.taxableExcess) })
                    : t("distribution.noAllocationExcess", {
                        excess: moneyCents(p.taxableExcess),
                      })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {depots.some((p) => Number(p.taxableExcess ?? 0) > 0) && (
        <TaxNote>{t("distribution.depotExcessNote")}</TaxNote>
      )}
      {d.overAllocated && (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-strip px-3.5 py-3 text-body-sm shadow-[inset_0_0_0_1px_var(--line-strong)]"
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{t("distribution.overAllocated")}</span>
        </div>
      )}
    </TaxBox>
  );
}

/** Vorabpauschale: accrued this year (flagged when estimated) and credited on disposals. */
export function VorabBox({
  allowanceUsage: u,
  money,
  t,
  tone,
  className,
}: {
  allowanceUsage: AllowanceUsage;
  money: Money;
  t: TaxTranslator;
  /** `side`: the quiet secondary box (the Evidence tier). */
  tone?: "main" | "side";
  className?: string;
}) {
  return (
    <TaxBox title={t("vorabpauschale.title")} className={className} tone={tone}>
      <Lead
        label={t("vorabpauschale.accrued")}
        value={money(u.vorabpauschaleAccrued)}
        size="display"
      >
        <p className="text-body-sm text-muted-foreground">{t("vorabpauschale.accruedDesc")}</p>
        {u.vorabpauschaleEstimated && (
          <p className="text-body-sm text-muted-foreground">
            <span className="mr-1.5 inline-block rounded-pill px-2 text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
              {t("vorabpauschale.estimatedTag")}
            </span>
            {t("vorabpauschale.estimatedBasis")}
          </p>
        )}
      </Lead>
      <KvRows
        className="mt-auto"
        rows={[
          {
            label: t("vorabpauschale.credited"),
            value: money(u.vorabpauschaleCredited),
            sub: t("vorabpauschale.creditedDesc"),
          },
        ]}
      />
    </TaxBox>
  );
}

/** Expected dividends and coupons for the rest of the year, and what they leave of the allowance. */
export function ForecastBox({
  allowanceUsage: u,
  money,
  t,
  className,
}: {
  allowanceUsage: AllowanceUsage;
  money: Money;
  t: TaxTranslator;
  className?: string;
}) {
  return (
    <TaxBox title={t("forecast.label")} className={className}>
      <Lead value={money(u.forecastIncomeRestOfYear)} size="display">
        <p className="text-body-sm text-muted-foreground">{t("forecast.labelDesc")}</p>
      </Lead>
      <KvRows
        rows={[
          {
            label: t("forecast.projectedUsed"),
            value: money(u.projectedUsedFullYear),
            sub: t("forecast.projectedUsedDesc"),
          },
          {
            label: t("forecast.projectedRemaining"),
            value: money(u.projectedRemaining),
            sub: `${t("forecast.projectedTaxSaving")}: ${money(u.projectedTaxSavingAvailable)}`,
          },
        ]}
      />
      <TaxNote className="mt-auto">{t("forecast.disclaimer")}</TaxNote>
    </TaxBox>
  );
}
