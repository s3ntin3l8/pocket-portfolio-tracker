import { Gem } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DataState } from "@/components/data-state";
import { FxMissingBanner } from "@/components/fx-missing-banner";
import { GainFigure } from "@/components/gain-figure";
import { toneOf } from "@/lib/tone";
import { PageHeader } from "@/components/page-header";
import { GoldHoldingsTable } from "@/components/reports/gold/gold-holdings-table";
import { GoldPlanCard } from "@/components/reports/gold/gold-plan-card";
import { BentoBox } from "@/components/holdings/bento-box";
import { KvRows } from "@/components/insights/kv-rows";
import { retryAfterOf } from "@/lib/data-status";
import { collectFxMissing } from "@/lib/fx-missing";
import { loadGoldReport } from "@/lib/server-api";
import { formatMoney, formatPercent, formatQuantity, formatSignedMoney } from "@/lib/utils";

export default async function GoldReportPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("GoldReport");

  const result = await loadGoldReport();

  const heading = (
    <>
      <PageHeader backHref="/reports" title={t("title")} subtitle={t("subtitle")} />
    </>
  );

  if (result.status !== "ok") {
    return (
      <div className="space-y-5">
        {heading}
        <DataState
          status={result.status}
          retryAfter={retryAfterOf(result)}
          icon={Gem}
          empty={{ title: t("emptyTitle"), description: t("emptyBody") }}
        />
      </div>
    );
  }

  if (result.data.holdings.length === 0 && result.data.plans.length === 0) {
    return (
      <div className="space-y-5">
        {heading}
        <DataState
          status="empty"
          icon={Gem}
          empty={{ title: t("emptyTitle"), description: t("emptyBody") }}
        />
      </div>
    );
  }

  const { data } = result;
  const currency = data.displayCurrency;
  const m = (n: number | string) => formatMoney(Number(n), currency, locale);
  const unrealized = Number(data.totals.unrealized);
  const measuredCost = Number(data.totals.measuredCost);
  const gainPct = measuredCost > 0 ? unrealized / measuredCost : null;
  const openPlans = data.plans.filter((p) => !p.completed);
  const outstanding = Object.entries(data.totals.outstandingByCurrency)
    .filter(([, v]) => Number(v) !== 0)
    .map(([c, v]) => formatMoney(Number(v), c, locale))
    .join(" · ");
  const nameByInstrument = new Map(data.holdings.map((h) => [h.instrumentId, h.name]));

  return (
    <div className="space-y-3">
      {heading}
      <FxMissingBanner currencies={collectFxMissing(data)} />

      <div className="grid gap-3 @3xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] @3xl:items-start">
        {/* The one total box (the sketch's "Depot total"): the buyback value as the page's figure,
            the gain vs cost under it, then the other totals as rows. */}
        <BentoBox title={t("statValue")}>
          <div className="grid gap-1">
            <p className="tabular text-hero font-light">{m(data.totals.value)}</p>
            <p className="text-body-sm text-muted-foreground">{t("statValueBasis")}</p>
          </div>
          <div className="grid gap-0.5">
            <p className="text-body-sm text-muted-foreground">{t("statGain")}</p>
            {measuredCost > 0 ? (
              <GainFigure
                amount={formatSignedMoney(unrealized, currency, locale)}
                pct={gainPct !== null ? formatPercent(gainPct, locale) : null}
                tone={toneOf(unrealized)}
                basis="cost"
                amountClassName="text-body font-medium"
                pctClassName="font-medium"
              />
            ) : (
              <p className="tabular text-body font-medium text-muted-foreground">—</p>
            )}
          </div>
          <KvRows
            rows={[
              {
                key: "grams",
                label: t("statGrams"),
                value: formatQuantity(Number(data.totals.grams), "grams", locale),
              },
              {
                key: "outstanding",
                label: t("statOutstanding"),
                value: outstanding || "—",
                sub: t("statOutstandingCaption", { count: openPlans.length }),
              },
            ]}
          />
        </BentoBox>

        {data.holdings.length > 0 && (
          <BentoBox title={t("holdingsTitle")}>
            <p className="text-body-sm text-muted-foreground">{t("holdingsSubtitle")}</p>
            <GoldHoldingsTable
              holdings={data.holdings}
              displayCurrency={currency}
              locale={locale}
            />
          </BentoBox>
        )}
      </div>

      {data.plans.length > 0 && (
        <section className="space-y-3" aria-labelledby="gold-plans">
          <div className="px-1">
            <h2
              id="gold-plans"
              className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground"
            >
              {t("plansTitle")}
            </h2>
            <p className="text-body-sm text-muted-foreground">{t("plansSubtitle")}</p>
          </div>
          <div className="grid gap-3 @3xl:grid-cols-2">
            {data.plans.map((p) => (
              <GoldPlanCard
                key={p.loanId}
                plan={p}
                title={nameByInstrument.get(p.instrumentId) ?? null}
                displayCurrency={currency}
                locale={locale}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
