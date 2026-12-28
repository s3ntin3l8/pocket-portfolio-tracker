import type { AllowanceUsage } from "@portfolio/api-client";
import { ReportStrip } from "@/components/reports/frame/report-slots";
import { KvRows, signedMoney, type TaxTranslator } from "@/components/tax/tax-cards";
import { gainLossTextClass, neutralStepStyle } from "@/lib/reports/report-colour";
import { cn } from "@/lib/utils";

type Money = (n: string | number) => string;

/** The strip inside the lead box: no fill or padding of its own (the box has them). */
const STRIP_IN_BOX = "rounded-none bg-transparent p-0 tab:p-0 desk:gap-x-4";

/** The lead box's surface (the main box style, as `BentoBox`). */
const LEAD_BOX =
  "flex min-w-0 flex-col gap-4 rounded-box bg-card p-3.5 text-card-foreground tab:p-[1.125rem]";

/** A label-style sub-heading inside the lead box ("How it is covered"). */
function SubHeading({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
      {children}
    </h2>
  );
}

/**
 * The allowance bar: solid up to what the allowance covers, hatched for the taxable part above
 * it (both neutral ink: tax and allowances are never green or red). Decorative; the line beside
 * it says the figures.
 */
export function AllowanceCoverBar({
  used,
  allowance,
  taxable,
}: {
  used: number;
  allowance: number;
  taxable: number;
}) {
  const over = Math.max(0, taxable);
  const scale = Math.max(allowance, used + over, 1);
  return (
    <span
      aria-hidden
      data-testid="allowance-cover-bar"
      className="flex h-2 overflow-hidden rounded-pill bg-muted"
    >
      <i
        className="block h-full"
        style={{ ...neutralStepStyle(0), width: `${(Math.max(0, used) / scale) * 100}%` }}
      />
      {over > 0 && (
        <i
          data-testid="allowance-cover-excess"
          className="block h-full bg-[repeating-linear-gradient(135deg,var(--foreground)_0_1px,transparent_1px_5px)]"
          style={{ width: `${(over / scale) * 100}%` }}
        />
      )}
    </span>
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
  const carry = Number(pot.carryForwardApplied);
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
            valueClassName: gainLossTextClass(Number(pot.netGainLoss)),
          },
          { label: t("coverage.pots.used"), value: money(pot.used) },
          ...(carry > 0
            ? [{ label: t("coverage.pots.carryForward"), value: money(pot.carryForwardApplied) }]
            : []),
        ]}
      />
    </div>
  );
}

/**
 * Tier 1 of the German Tax report: the estimated tax as the lead figure with five supporting
 * figures, then "How it is covered" in the same box (the allowance bar, the stock and general
 * pots, the taxable amount). Every figure is the API's `allowanceUsage`; nothing is derived here
 * but the bar's widths.
 */
export function TaxLeadDe({
  allowanceUsage: u,
  estimatedTax,
  disposalCount,
  money,
  locale,
  t,
  children,
}: {
  allowanceUsage: AllowanceUsage;
  /** `allowanceUsage.estimatedTax` (the API's figure, foreign credit applied). */
  estimatedTax: string;
  /** `null` when the sales could not be loaded: no count is stated. */
  disposalCount: number | null;
  money: Money;
  locale: string;
  t: TaxTranslator;
  /** A button row under the coverage (the tax-return link, once that page exists). */
  children?: React.ReactNode;
}) {
  const ratePct = (Number(u.taxRate) * 100).toLocaleString(locale, { maximumFractionDigits: 3 });
  const taxable = Number(u.taxableExcess);
  const credit = Number(u.foreignTaxCredit ?? 0);
  const allowance = Number(u.allowanceAnnual);
  const hasFsa = allowance > 0;
  const isTaxable = taxable > 0;
  const hasLoss = !isTaxable && Number(u.realizedGainsAdjusted) < 0;
  const hasCf =
    Number(u.stockPot.carryForwardApplied) > 0 || Number(u.generalPot.carryForwardApplied) > 0;

  return (
    <section aria-label={t("lead.label", { year: u.year })} className={LEAD_BOX}>
      <ReportStrip
        label={t("lead.figures")}
        className={STRIP_IN_BOX}
        lead={{
          key: "tax",
          label: t("hero.estimatedTax", { year: u.year }),
          value: money(estimatedTax),
          sub:
            credit > 0
              ? t("hero.estimatedTaxDescCredit", {
                  rate: ratePct,
                  taxable: money(taxable),
                  credit: money(credit),
                })
              : t("hero.estimatedTaxDesc", { rate: ratePct, taxable: money(taxable) }),
        }}
        figures={[
          {
            key: "allowance",
            label: t("lead.allowanceUsed"),
            value: money(u.usedYtd),
            sub: t("hero.fsaUsedDesc", { allowance: money(u.allowanceAnnual) }),
          },
          {
            key: "realized",
            label: t("lead.realizedGains"),
            value: (
              <span className={gainLossTextClass(Number(u.realizedGainsAdjusted))}>
                {signedMoney(u.realizedGainsAdjusted, money)}
              </span>
            ),
            sub:
              disposalCount === null
                ? undefined
                : t("hero.realizedGainsDesc", { count: disposalCount }),
          },
          {
            key: "income",
            label: t("lead.income"),
            value: money(u.incomeYtd),
            sub: t("hero.dividendsYtdDesc"),
          },
          { key: "taxable", label: t("lead.taxable"), value: money(u.taxableExcess) },
          {
            key: "saving",
            label: t("lead.saving"),
            value: money(u.taxSavingAvailable),
            sub: t("taxSavingAvailableDesc", { remaining: money(u.remaining) }),
          },
        ]}
      />

      <div className="@container grid min-w-0 gap-3 border-t border-line pt-3">
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <SubHeading>{t("lead.coverage")}</SubHeading>
          {hasFsa && (
            <span className="tabular font-medium">
              {t("lead.ofAllowance", {
                used: money(u.usedYtd),
                annual: money(u.allowanceAnnual),
              })}
            </span>
          )}
        </div>
        {hasFsa ? (
          <div className="grid gap-1.5">
            <AllowanceCoverBar used={Number(u.usedYtd)} allowance={allowance} taxable={taxable} />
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

        <div className="grid gap-0.5 border-t border-line-strong pt-2.5">
          {isTaxable ? (
            <>
              <p className="font-medium">
                {t("coverage.summary.taxable")}: {money(u.taxableExcess)}
              </p>
              <p className="text-body-sm text-muted-foreground">
                {t("coverage.summary.abgeltungsteuer", { rate: ratePct })} · {money(estimatedTax)} ·{" "}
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
            <p className="font-medium">{t("coverage.summary.nothingTaxable")}</p>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

/**
 * Tier 1 of the Indonesian Tax report: the final tax as the lead figure with five supporting
 * figures, then how it is covered: withheld at source against what you pay yourself (one neutral
 * bar), and the note that there is no allowance or loss offset.
 */
export function TaxLeadId({
  year,
  estimatedTax,
  withheld,
  selfPay,
  salesTax,
  proceeds,
  incomeTax,
  foreignIncome,
  money,
  locale,
  t,
  children,
}: {
  year: number;
  estimatedTax: string;
  withheld: string;
  selfPay: string;
  salesTax: string;
  proceeds: string;
  incomeTax: string;
  foreignIncome: string;
  money: Money;
  locale: string;
  t: TaxTranslator;
  /** Notes under the coverage (crypto, gold). */
  children?: React.ReactNode;
}) {
  const w = Math.max(0, Number(withheld));
  const s = Math.max(0, Number(selfPay));
  const total = w + s;
  const withheldPct =
    total > 0
      ? (w / total).toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 })
      : null;
  return (
    <section aria-label={t("lead.label", { year })} className={LEAD_BOX}>
      <ReportStrip
        label={t("lead.figures")}
        className={STRIP_IN_BOX}
        stacked
        lead={{
          key: "tax",
          label: t("id.hero.estimatedTax", { year }),
          value: money(estimatedTax),
          sub: t("id.lead.desc"),
        }}
        figures={[
          {
            key: "withheld",
            label: t("id.lead.withheld"),
            value: money(withheld),
            sub: t("id.lead.withheldSub"),
          },
          {
            key: "self",
            label: t("id.lead.selfPay"),
            value: money(selfPay),
            sub: t("id.lead.selfPaySub"),
          },
          {
            key: "sales",
            label: t("id.hero.salesTax"),
            value: money(salesTax),
            sub: t("id.hero.salesTaxDesc", { amount: money(proceeds) }),
          },
          {
            key: "income",
            label: t("id.lead.incomeTax"),
            value: money(incomeTax),
            sub: t("id.lead.incomeTaxSub"),
          },
          {
            key: "foreign",
            label: t("id.lead.foreign"),
            value: money(foreignIncome),
            sub: t("id.lead.foreignSub"),
          },
        ]}
      />
      <div className="grid min-w-0 gap-3 border-t border-line pt-3">
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <SubHeading>{t("lead.coverage")}</SubHeading>
          <span className="tabular font-medium">
            {withheldPct === null ? "—" : t("id.lead.withheldShare", { pct: withheldPct })}
          </span>
        </div>
        {total > 0 && (
          <span
            aria-hidden
            data-testid="id-cover-bar"
            className="flex h-2 gap-0.5 overflow-hidden rounded-pill bg-muted"
          >
            <i
              className="block h-full"
              style={{ ...neutralStepStyle(0), width: `${(w / total) * 100}%` }}
            />
            <i
              className="block h-full"
              style={{ ...neutralStepStyle(2), width: `${(s / total) * 100}%` }}
            />
          </span>
        )}
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-body-sm">
          <div className="flex items-center gap-1.5">
            <i aria-hidden className="block size-2.5 rounded-xs" style={neutralStepStyle(0)} />
            <dt className="text-muted-foreground">{t("id.lead.withheld")}</dt>
            <dd className="tabular font-medium">{money(withheld)}</dd>
          </div>
          <div className="flex items-center gap-1.5">
            <i aria-hidden className="block size-2.5 rounded-xs" style={neutralStepStyle(2)} />
            <dt className="text-muted-foreground">{t("id.lead.selfPay")}</dt>
            <dd className="tabular font-medium">{money(selfPay)}</dd>
          </div>
        </dl>
        <div className={cn("grid gap-0.5 border-t border-line-strong pt-2.5")}>
          <p className="font-medium">
            {s > 0
              ? t("id.lead.yoursToPay", { amount: money(selfPay) })
              : total > 0
                ? t("id.lead.allWithheld")
                : t("id.lead.noTax")}
          </p>
          <p className="text-body-sm text-muted-foreground">{t("id.lead.noOffset")}</p>
        </div>
        {children}
      </div>
    </section>
  );
}
