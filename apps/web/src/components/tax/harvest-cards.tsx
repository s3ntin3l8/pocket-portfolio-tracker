import { PositionLogo } from "@/components/position-logo";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { HarvestSuggestion } from "@portfolio/api-client";
import type { HarvestSummary } from "@portfolio/core";
import { signToneClass } from "@/lib/tone";
import { cn } from "@/lib/utils";
import { AllowanceBar, signedMoney, type TaxTranslator } from "./tax-cards";
import { TaxBox, TaxEmpty } from "./tax-table";

type Money = (n: string | number) => string;

/** Footer sentence aggregating every harvestable position currently shown. */
export function HarvestSummaryNote({
  suggestions,
  combined,
  depotRefs,
  money,
  t,
}: {
  suggestions: HarvestSuggestion[];
  /** Combined "harvest all of these together" totals from core's `harvestSummary` —
   *  sequentially allocates the SHARED remaining allowance across `suggestions`, unlike
   *  each row's own `harvestableGross`/`taxSaving`, which are independently capped
   *  against the FULL remaining allowance (correct in isolation, wrong summed — see
   *  `harvestSummary`'s doc comment in packages/core/src/tax.ts). `combined.plan` names
   *  the SPECIFIC position(s) actually needed — usually far fewer than `suggestions`,
   *  since one large-enough gain can exhaust the whole remaining allowance on its own. */
  combined: HarvestSummary;
  depotRefs?: Readonly<Record<string, { name: string }>>;
  money: Money;
  t: TaxTranslator;
}) {
  const totalHarvestable = Number(combined.combinedHarvestableGross);
  const totalSaving = Number(combined.combinedTaxSaving);
  if (totalHarvestable <= 0) return null;

  // Name the plan's position(s) by symbol — same fallback HarvestRow uses, so a
  // suggestion referenced here reads identically to its row. When the same instrument
  // appears more than once in the plan (multiple depots), append the depot name so the
  // sentence doesn't repeat the bare symbol. Joined with a plain comma (no locale-specific "and").
  const nameById = new Map(
    suggestions.map((s) => [s.instrumentId, s.instrument?.symbol ?? s.instrumentId.slice(0, 8)]),
  );
  const planCounts = new Map<string, number>();
  for (const step of combined.plan) {
    planCounts.set(step.instrumentId, (planCounts.get(step.instrumentId) ?? 0) + 1);
  }
  const positionNames = combined.plan
    .map((step) => {
      const sym = nameById.get(step.instrumentId) ?? step.instrumentId.slice(0, 8);
      if ((planCounts.get(step.instrumentId) ?? 0) > 1 && step.portfolioId) {
        const depot = depotRefs?.[step.portfolioId]?.name;
        if (depot) return `${sym} (${depot})`;
      }
      return sym;
    })
    .join(", ");
  const remainingCount = suggestions.length - combined.plan.length;

  // Partial: some suggestions weren't needed at all — the common case, since the first
  // (best) position(s) usually exhaust the remaining allowance alone. Full: every listed
  // suggestion is part of the plan. Two partial variants (not an ICU plural): `t` here may be
  // a plain-substitution translator (unit tests).
  const summaryText =
    remainingCount > 0
      ? t(remainingCount === 1 ? "harvest.summary.partialOne" : "harvest.summary.partialMany", {
          positions: positionNames,
          offset: money(totalHarvestable),
          saving: money(totalSaving),
          remainingCount,
        })
      : t("harvest.summary.full", {
          count: combined.plan.length,
          positions: positionNames,
          offset: money(totalHarvestable),
          saving: money(totalSaving),
        });

  return (
    <p className="rounded-strip bg-muted px-3.5 py-3 text-body-sm" data-testid="harvest-summary">
      {summaryText}
    </p>
  );
}

export function HarvestRow({
  s,
  depotName,
  money,
  t,
}: {
  s: HarvestSuggestion;
  depotName?: string;
  money: Money;
  t: TaxTranslator;
}) {
  const tfPct = Math.round(parseFloat(s.tfRate) * 100);
  const label = s.instrument?.symbol ?? s.instrumentId.slice(0, 8);
  const name = s.instrument?.name;

  // Logo | ticker · name + one meta line | gain + its basis | Harvest. On a phone the button
  // takes its own line.
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-t border-line py-2.5 tab:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
      <PositionLogo
        label={label}
        symbol={s.instrument?.symbol}
        market={s.instrument?.market}
        assetClass={s.instrument?.assetClass}
        className="size-[38px]"
      />
      <span className="grid min-w-0">
        <span className="truncate">
          <span className="font-semibold">{label}</span>
          {name && name !== label && <span className="text-muted-foreground"> · {name}</span>}
        </span>
        <span className="text-body-sm text-muted-foreground tab:truncate">
          {depotName && <>{depotName} · </>}
          {t("harvest.metaLine", { offset: money(s.harvestableGross), saving: money(s.taxSaving) })}
          {tfPct > 0 && <> · {t("harvest.tfApplied", { pct: tfPct })}</>}
        </span>
      </span>
      <span className="grid text-right">
        {/* Our German model harvests unrealized GAINS within the allowance; the sign tones it. */}
        <span
          className={cn(
            "tabular whitespace-nowrap font-medium",
            signToneClass(Number(s.unrealizedGross)),
          )}
        >
          {signedMoney(s.unrealizedGross, money)}
        </span>
        <span className="text-body-sm text-muted-foreground">{t("harvest.unrealized")}</span>
      </span>
      {/* Stays on /tax: the shell's `AddTransactionMenu` picks up `?harvestInstrument=`
          reactively and opens the Add sheet on a prefilled Sell draft. */}
      <Link
        href={`/tax?harvestInstrument=${s.instrumentId}`}
        className={cn(buttonVariants({ variant: "outline", size: "sm" }), "max-tab:col-span-3")}
      >
        {t("harvest.button")}
      </Link>
    </li>
  );
}

/**
 * Harvest suggestions: what is left of the allowance and the taxable gains so far, beside the
 * open positions that could use it up tax-free.
 */
export function HarvestBox({
  allowanceUsage: u,
  suggestions,
  combined,
  depotRefs,
  hasForecast,
  estimatedTax,
  currency,
  money,
  t,
  className,
}: {
  allowanceUsage: {
    allowanceAnnual: string;
    usedYtd: string;
    remaining: string;
    taxSavingAvailable: string;
    taxableExcess: string;
  };
  suggestions: HarvestSuggestion[];
  combined: HarvestSummary;
  depotRefs?: Readonly<Record<string, { name: string }>>;
  hasForecast: boolean;
  estimatedTax: number;
  currency: string;
  money: Money;
  t: TaxTranslator;
  className?: string;
}) {
  const allowance = Number(u.allowanceAnnual);
  // No allowance (e.g. it could not be converted without an EUR rate): an empty bar, not a full one.
  const usedPct = allowance > 0 ? (Number(u.usedYtd) / allowance) * 100 : 0;
  const instrumentCounts = new Map<string, number>();
  for (const s of suggestions) {
    instrumentCounts.set(s.instrumentId, (instrumentCounts.get(s.instrumentId) ?? 0) + 1);
  }
  return (
    <TaxBox
      title={t("harvest.title")}
      aside={
        <span className="shrink-0 rounded-pill px-2 text-body-sm font-medium shadow-[inset_0_0_0_1px_var(--line-strong)]">
          {currency}
        </span>
      }
      className={className}
    >
      <p className="-mt-1.5 text-body-sm text-muted-foreground">
        {hasForecast ? t("harvest.subtitle") : t("harvest.subtitleNoForecast")}
      </p>
      <div className="grid gap-4 desk:grid-cols-[minmax(0,5fr)_minmax(0,9fr)] desk:gap-8">
        <div className="grid content-start gap-3 tab:grid-cols-2">
          <div className="grid content-start gap-1.5 rounded-strip bg-muted p-3.5">
            <span className="text-body-sm text-muted-foreground">{t("allowanceBoxes.left")}</span>
            <span className="tabular break-words text-display font-light">
              {money(u.remaining)}
            </span>
            <AllowanceBar pct={usedPct} className="bg-card" />
            <span className="text-body-sm text-muted-foreground">
              {t("allowanceBoxes.leftDesc", {
                used: money(u.usedYtd),
                annual: money(u.allowanceAnnual),
              })}
            </span>
            <span className="text-body-sm">
              {t("allowance.taxSaving")}: {money(u.taxSavingAvailable)}
            </span>
          </div>
          <div className="grid content-start gap-1.5 rounded-strip bg-muted p-3.5">
            <span className="text-body-sm text-muted-foreground">
              {t("allowanceBoxes.taxableGains")}
            </span>
            <span className="tabular break-words text-display font-light">
              {money(u.taxableExcess)}
            </span>
            <span className="text-body-sm text-muted-foreground">
              {t("allowanceBoxes.taxableGainsDesc", { tax: money(estimatedTax) })}
            </span>
          </div>
        </div>
        <div className="grid content-start gap-2">
          <h3 className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
            {t("harvest.positionsEyebrow")}
          </h3>
          {suggestions.length > 0 ? (
            <>
              <ul className="grid">
                {suggestions.map((s) => (
                  <HarvestRow
                    key={`${s.portfolioId}:${s.instrumentId}`}
                    s={s}
                    depotName={
                      (instrumentCounts.get(s.instrumentId) ?? 0) > 1
                        ? depotRefs?.[s.portfolioId]?.name
                        : undefined
                    }
                    money={money}
                    t={t}
                  />
                ))}
              </ul>
              <HarvestSummaryNote
                suggestions={suggestions}
                combined={combined}
                depotRefs={depotRefs}
                money={money}
                t={t}
              />
            </>
          ) : (
            <TaxEmpty>{t("harvest.none")}</TaxEmpty>
          )}
        </div>
      </div>
    </TaxBox>
  );
}
