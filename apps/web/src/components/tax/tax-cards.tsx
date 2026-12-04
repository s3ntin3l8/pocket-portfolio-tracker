import { TriangleAlert } from "lucide-react";
import { DepotCode } from "@/components/depot-code";
import type { TaxDistribution, AllowanceUsage } from "@portfolio/api-client";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import { signToneClass } from "@/lib/tone";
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

/**
 * Estimated tax (German regime): the year's figure with its basis, then the allowance, the
 * realized gains, the income and the tax saving as rows (each keeps its basis label).
 */
export function EstimatedTaxBox({
  allowanceUsage: u,
  estimatedTax,
  disposalCount,
  money,
  locale,
  t,
  className,
}: {
  allowanceUsage: AllowanceUsage;
  estimatedTax: number;
  disposalCount: number;
  money: Money;
  locale: string;
  t: TaxTranslator;
  className?: string;
}) {
  const ratePct = (Number(u.taxRate) * 100).toLocaleString(locale, { maximumFractionDigits: 3 });
  const taxable = Number(u.taxableExcess);
  const credit = Number(u.foreignTaxCredit ?? 0);
  return (
    <TaxBox title={t("hero.estimatedTax", { year: u.year })} className={className}>
      <Lead value={money(estimatedTax)}>
        <p className="text-body-sm text-muted-foreground">
          {credit > 0
            ? t("hero.estimatedTaxDescCredit", {
                rate: ratePct,
                taxable: money(taxable),
                credit: money(credit),
              })
            : t("hero.estimatedTaxDesc", { rate: ratePct, taxable: money(taxable) })}
        </p>
      </Lead>
      <KvRows
        rows={[
          {
            label: t("hero.fsaUsed"),
            value: money(u.usedYtd),
            sub: t("hero.fsaUsedDesc", { allowance: money(u.allowanceAnnual) }),
          },
          {
            label: t("hero.realizedGains"),
            value: signedMoney(u.realizedGainsAdjusted, money),
            valueClassName: signToneClass(Number(u.realizedGainsAdjusted)),
            sub: t("hero.realizedGainsDesc", { count: disposalCount }),
          },
          {
            label: t("hero.dividendsYtd"),
            value: money(u.incomeYtd),
            sub: t("hero.dividendsYtdDesc"),
          },
          {
            label: t("taxSavingAvailable"),
            value: money(u.taxSavingAvailable),
            sub: t("taxSavingAvailableDesc", { remaining: money(u.remaining) }),
          },
        ]}
      />
    </TaxBox>
  );
}

function PotPanel({
  title,
  desc,
  pot,
  money,
  t,
}: {
  title: string;
  desc: string;
  pot: AllowanceUsage["stockPot"];
  money: Money;
  t: TaxTranslator;
}) {
  const carry = pot.carryForwardApplied;
  return (
    <div className="grid min-w-0 content-start gap-0.5 rounded-strip bg-muted px-3.5 py-3">
      <h3 className="font-medium">{title}</h3>
      <p className="text-body-sm text-muted-foreground">{desc}</p>
      <KvRows
        className="mt-1"
        rows={[
          {
            label: t("coverage.pots.net"),
            value: signedMoney(pot.netGainLoss, money),
            valueClassName: signToneClass(Number(pot.netGainLoss)),
          },
          { label: t("coverage.pots.used"), value: money(pot.used) },
          ...(Number(carry) > 0
            ? [{ label: t("coverage.pots.carryForward"), value: money(carry) }]
            : []),
        ]}
      />
    </div>
  );
}

/**
 * How the year's tax is covered: the allowance used (with a bar), the two loss pots, and the
 * outcome (taxable excess, losses carried forward, or covered by the allowance).
 */
export function CoverageBox({
  allowanceUsage: u,
  money,
  locale,
  t,
  className,
}: {
  allowanceUsage: AllowanceUsage;
  money: Money;
  locale: string;
  t: TaxTranslator;
  className?: string;
}) {
  const hasFsa = Number(u.allowanceAnnual) > 0;
  const usedPct = hasFsa ? (Number(u.usedYtd) / Number(u.allowanceAnnual)) * 100 : 0;
  // Read what the backend actually applied (stockPot/generalPot.carryForwardApplied is
  // "0.00" whenever the multi-depot rule declines to apply it — see tax.test.ts), not
  // the raw configured row, so this can't overstate coverage the numbers below don't
  // reflect.
  const hasCf =
    Number(u.stockPot.carryForwardApplied) > 0 || Number(u.generalPot.carryForwardApplied) > 0;
  const isTaxable = Number(u.taxableExcess) > 0;
  const hasLoss = !isTaxable && Number(u.realizedGainsAdjusted) < 0;
  const ratePct = (Number(u.taxRate) * 100).toLocaleString(locale, { maximumFractionDigits: 3 });

  return (
    <TaxBox title={t("coverage.title", { year: u.year })} className={cn("@container", className)}>
      {hasFsa ? (
        <div className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <span>{t("coverage.fsa.title")}</span>
            <span className="tabular whitespace-nowrap font-medium">
              {t("coverage.fsa.usedDesc", {
                used: money(u.usedYtd),
                annual: money(u.allowanceAnnual),
              })}
            </span>
          </div>
          <AllowanceBar pct={usedPct} />
          <p className="text-body-sm text-muted-foreground">
            {isTaxable ? t("coverage.fsa.exceeded") : t("coverage.fsa.allUsed")}
          </p>
        </div>
      ) : (
        <p className="text-body-sm text-muted-foreground">{t("coverage.fsa.noFsa")}</p>
      )}

      <div className="grid grid-cols-1 gap-3 @min-[30rem]:grid-cols-2">
        <PotPanel
          title={t("coverage.pots.stock")}
          desc={t("coverage.pots.stockDesc")}
          pot={u.stockPot}
          money={money}
          t={t}
        />
        <PotPanel
          title={t("coverage.pots.general")}
          desc={t("coverage.pots.generalDesc")}
          pot={u.generalPot}
          money={money}
          t={t}
        />
      </div>

      {hasCf && (
        <p className="text-body-sm text-muted-foreground">{t("coverage.pots.editorHint")}</p>
      )}

      <div className="mt-auto grid gap-0.5 border-t border-line-strong pt-2.5">
        {isTaxable ? (
          <>
            <p className="font-medium">
              {t("coverage.summary.taxable")}: {money(u.taxableExcess)}
            </p>
            <p className="text-body-sm text-muted-foreground">
              {t("coverage.summary.abgeltungsteuer", { rate: ratePct })} ·{" "}
              {money(u.estimatedTax ?? Number(u.taxableExcess) * Number(u.taxRate))} ·{" "}
              {t("coverage.summary.withheld")}
            </p>
          </>
        ) : hasLoss ? (
          <p className="font-medium">
            {t("coverage.summary.noTax")} · {money(Math.abs(Number(u.realizedGainsAdjusted)))}
          </p>
        ) : hasFsa ? (
          <p className="font-medium">{t("coverage.summary.coveredByFsa")}</p>
        ) : (
          // Without an allowance nothing can be "covered by" it (the line above says so).
          <p className="font-medium">{t("coverage.summary.nothingTaxable")}</p>
        )}
      </div>
    </TaxBox>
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
  className,
}: {
  allowanceUsage: AllowanceUsage;
  money: Money;
  t: TaxTranslator;
  className?: string;
}) {
  return (
    <TaxBox title={t("vorabpauschale.title")} className={className}>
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

/** Estimated tax (Indonesian regime): the total, then sales tax and income tax as rows. */
export function IdEstimatedTaxBox({
  year,
  estimatedTax,
  withheld,
  selfPay,
  salesTax,
  proceeds,
  incomeTax,
  incomeGross,
  money,
  t,
  children,
  className,
}: {
  year: number;
  estimatedTax: string;
  withheld: string;
  selfPay: string;
  salesTax: string;
  proceeds: string;
  incomeTax: string;
  incomeGross: string;
  money: Money;
  t: TaxTranslator;
  /** Notes under the rows (crypto, gold, the regime footnote). */
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <TaxBox title={t("id.hero.estimatedTax", { year })} className={className}>
      <Lead value={money(estimatedTax)}>
        <p className="text-body-sm text-muted-foreground">
          {t("id.hero.estimatedTaxDesc", { withheld: money(withheld), selfPay: money(selfPay) })}
        </p>
      </Lead>
      <KvRows
        rows={[
          {
            label: t("id.hero.salesTax"),
            value: money(salesTax),
            sub: t("id.hero.salesTaxDesc", { amount: money(proceeds) }),
          },
          {
            label: t("id.hero.dividendTax"),
            value: money(incomeTax),
            sub: t("id.hero.dividendTaxDesc", { amount: money(incomeGross) }),
          },
        ]}
      />
      {children}
    </TaxBox>
  );
}
