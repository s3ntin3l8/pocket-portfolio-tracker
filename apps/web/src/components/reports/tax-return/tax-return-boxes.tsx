import { useLocale, useTranslations } from "next-intl";
import type { TaxYearSummaryEntry } from "@portfolio/api-client";
import { ReportBreakdown } from "@/components/reports/frame/report-slots";
import { KvRows } from "@/components/tax/tax-cards";
import { TaxBox } from "@/components/tax/tax-table";
import { formatMoney } from "@/lib/utils";

type Entry = TaxYearSummaryEntry & { regime: "DE" };

/** A signed amount with a real minus sign ("−€13.52", "+€46.04"); zero unsigned. Tax is never
 *  green or red, so the sign carries the direction. */
export function signedTaxMoney(value: string, money: (n: string) => string): string {
  const n = Number(value);
  if (n === 0) return money("0");
  return `${n < 0 ? "−" : "+"}${money(String(Math.abs(n)))}`;
}

/** The rate as a percent for prose ("27.82"). */
function pct(rate: string, locale: string) {
  return (Number(rate) * 100).toLocaleString(locale, { maximumFractionDigits: 3 });
}

/** A column's total under its rows ("Estimated tax", "Withheld"). */
function TotalRow({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="grid gap-0.5 border-t border-line-strong pt-2.5">
      <div className="flex items-baseline justify-between gap-3 font-medium">
        <span>{label}</span>
        <span className="tabular whitespace-nowrap">{value}</span>
      </div>
      {sub && <span className="text-body-sm text-muted-foreground">{sub}</span>}
    </div>
  );
}

function ColumnHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="pb-1.5 text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
      {children}
    </h3>
  );
}

/**
 * "Estimated tax against tax withheld" (tier "Owed or due back"): the estimate split into
 * Abgeltungsteuer, Soli and church tax beside the German tax withheld, then the difference in
 * words (`withheldVsEstimated.difference` = estimate − withheld). A custom tax rate has no
 * statutory split (`splitUnavailable: "custom_rate"`), so only the total shows, with why. When
 * amounts without a breakdown are counted as German tax (`includesNotItemised`), the note says
 * the difference is only as good as those transactions.
 */
export function EstimateVsWithheld({ entry }: { entry: Entry }) {
  const t = useTranslations("TaxReturn.est");
  const locale = useLocale();
  const { summary: s, currency, holder } = entry;
  const money = (n: string) => formatMoney(Number(n), currency, locale);
  const e = s.estimatedTax;
  const w = s.withheldVsEstimated;
  const d = Number(w.difference);
  const abs = money(String(Math.abs(d)));

  return (
    <TaxBox title={t("title")} className="min-w-0">
      <p className="-mt-2 text-body-sm text-muted-foreground">{t("desc")}</p>
      <div className="grid min-w-0 gap-4 tab:grid-cols-2 tab:gap-6">
        <section aria-label={t("estimated")} className="grid min-w-0 content-start">
          <ColumnHeading>{t("estimated")}</ColumnHeading>
          {e.split && e.abgeltungsteuer != null ? (
            <KvRows
              rows={[
                { label: t("abgeltungsteuer"), value: money(e.abgeltungsteuer) },
                { label: t("soli"), value: money(e.solidaritaetszuschlag ?? "0") },
                {
                  label: t("kirchensteuer"),
                  value: money(e.kirchensteuer ?? "0"),
                  sub: e.split === "statutory" ? t("noChurch") : undefined,
                },
              ]}
            />
          ) : (
            <p className="border-t border-line py-2 text-body-sm text-muted-foreground">
              {e.splitUnavailable === "custom_rate" && holder.capitalGainsTaxRate
                ? t("customRate", { rate: pct(holder.capitalGainsTaxRate, locale) })
                : t("customRateUnknown")}
            </p>
          )}
          <TotalRow label={t("total")} value={money(e.total)} />
        </section>
        <section aria-label={t("withheldIn")} className="grid min-w-0 content-start">
          <ColumnHeading>{t("withheldIn")}</ColumnHeading>
          <KvRows
            rows={[
              { label: t("kapitalertragsteuer"), value: money(s.withheld.kapitalertragsteuer) },
              { label: t("soli"), value: money(s.withheld.solidaritaetszuschlag) },
              { label: t("kirchensteuer"), value: money(s.withheld.kirchensteuer) },
            ]}
          />
          <TotalRow
            label={t("withheld")}
            value={money(w.germanTaxWithheld)}
            sub={w.includesNotItemised ? t("withheldIncludes") : undefined}
          />
        </section>
      </div>
      <div className="grid gap-1 rounded-strip bg-muted px-3.5 py-3" data-testid="tax-difference">
        <span className="font-medium">
          {t("difference", { amount: signedTaxMoney(w.difference, money) })}
        </span>
        <span className="text-body-sm text-muted-foreground">
          {d < 0 ? t("refund", { amount: abs }) : d > 0 ? t("owe", { amount: abs }) : t("match")}
          {w.includesNotItemised &&
            ` ${t("notItemised", { count: s.withheld.transactions.notItemised })}`}
        </span>
      </div>
    </TaxBox>
  );
}

/** "Income by kind": the year's gross income by kind and its total after Teilfreistellung. */
export function IncomeByKind({ entry }: { entry: Entry }) {
  const t = useTranslations("TaxReturn.income");
  const locale = useLocale();
  const { summary: s, currency, year } = entry;
  const money = (n: string) => formatMoney(Number(n), currency, locale);
  return (
    <ReportBreakdown title={t("title")}>
      <p className="-mt-1.5 text-body-sm text-muted-foreground">{t("desc", { year })}</p>
      <KvRows
        rows={[
          { label: t("dividends"), value: money(s.income.dividends) },
          { label: t("distributions"), value: money(s.income.distributions) },
          { label: t("interest"), value: money(s.income.interest) },
          { label: t("coupons"), value: money(s.income.coupons) },
        ]}
      />
      <TotalRow
        label={t("total")}
        value={money(s.income.totalGross)}
        sub={t("afterPe", { amount: money(s.income.totalAfterPartialExemption) })}
      />
    </ReportBreakdown>
  );
}

/**
 * The side column: the caveat (an aid, not tax advice), and what the figures are based on, each
 * `basis` flag, the tax-breakdown coverage and the estimated Vorabpauschale said in plain words.
 */
export function TaxReturnSide({ entry }: { entry: Entry }) {
  const t = useTranslations("TaxReturn.side");
  const locale = useLocale();
  const { summary: s, currency } = entry;
  const money = (n: string) => formatMoney(Number(n), currency, locale);
  const { itemised, notItemised } = s.withheld.transactions;
  const total = itemised + notItemised;
  // A value without its own label prints as is, rather than be mislabelled as today's.
  const basisValue = (flag: string, expected: string, label: string) =>
    flag === expected ? label : flag;

  return (
    <>
      <TaxBox title={t("aidTitle")} tone="side">
        <p className="text-body-sm text-muted-foreground">{t("aid")}</p>
        <p className="text-body-sm text-muted-foreground">{t("kapInv")}</p>
      </TaxBox>
      <TaxBox title={t("basisTitle")} tone="side">
        <KvRows
          rows={[
            {
              label: t("settings"),
              value:
                s.basis.holderSettings === "year"
                  ? t("settingsValueYear")
                  : basisValue(s.basis.holderSettings, "current", t("settingsValue")),
              sub: s.basis.holderSettings === "year" ? t("settingsSubYear") : t("settingsSub"),
            },
            {
              label: t("pe"),
              value: basisValue(s.basis.partialExemptionRates, "current", t("peValue")),
              sub: t("peSub"),
            },
            {
              label: t("fx"),
              value: basisValue(s.basis.fxRate, "today", t("fxValue")),
              sub: t("fxSub"),
            },
            {
              label: t("coverage"),
              value: total === 0 ? t("coverageNone") : t("coverageValue", { itemised, total }),
              sub:
                total === 0
                  ? undefined
                  : notItemised > 0
                    ? t("coverageSome", { count: notItemised })
                    : t("coverageAll"),
            },
            ...(Number(s.vorabpauschale.estimated) > 0
              ? [
                  {
                    label: t("vorab"),
                    value: t("vorabValue"),
                    sub: t("vorabSub", { amount: money(s.vorabpauschale.estimated) }),
                  },
                ]
              : []),
          ]}
        />
      </TaxBox>
    </>
  );
}
