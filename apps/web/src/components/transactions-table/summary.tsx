"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { BasisLabel } from "@/components/basis-label";
import { Collapsible } from "@/components/ui/collapsible";
import { cn, formatPercentUnsigned } from "@/lib/utils";
import type {
  AllBannerData,
  FlowMixRow,
  IncomeBannerData,
  TradeBannerData,
} from "@/lib/transaction-banners";

/** One headline figure of the Activity summary: a label, an exact amount and an optional note. */
export interface SummaryFigure {
  label: string;
  value: string;
  sub?: string;
  tone?: "up" | "down" | "neutral";
  /** What the figure counts, when the label alone does not say (see `BasisLabel`). */
  basis?: string;
}

/** One row of the summary's breakdown box. */
export interface SummaryBreakdownRow {
  label: string;
  value: string;
  /** The row's amount in the scope currency: the mix bar's segment size. */
  amount: number;
  /** Bar width, 0 to 100, against the largest row (the "list" breakdowns). */
  pct: number;
}

/**
 * The fourth box. `mix` is the cash-flow mix: one stacked bar plus each row's share of the
 * total. `list` is a ranked breakdown (income by source, most bought or sold): a bar per row.
 */
export interface SummaryBreakdown {
  kind: "mix" | "list";
  label: string;
  rows: SummaryBreakdownRow[];
}

const TONE_CLASS: Record<NonNullable<SummaryFigure["tone"]>, string> = {
  up: "text-success",
  down: "text-destructive",
  neutral: "text-muted-foreground",
};

/** Ink steps for the mix bar and its keys: colour is only for gains and depot codes. */
const MIX_OPACITY = ["opacity-100", "opacity-60", "opacity-35"] as const;

/** Each row's share of the positive total, 0 to 1. A negative amount (net tax refunds can make
 *  income negative) has no share of the mix. */
export function mixShares(rows: readonly { amount: number }[]): number[] {
  const parts = rows.map((r) => (Number.isFinite(r.amount) && r.amount > 0 ? r.amount : 0));
  const sum = parts.reduce((s, v) => s + v, 0);
  return parts.map((v) => (sum > 0 ? v / sum : 0));
}

/** Box label: uppercase, letter-spaced, muted (DESIGN.md Boxes). */
const LABEL = "text-body-sm font-semibold uppercase tracking-label text-muted-foreground";

function MixBar({ rows, className }: { rows: SummaryBreakdownRow[]; className?: string }) {
  const shares = mixShares(rows);
  if (shares.every((s) => s === 0)) return null;
  return (
    <span className={cn("flex h-1.5 w-full gap-0.5 overflow-hidden rounded-pill", className)}>
      {shares.map((s, i) =>
        s > 0 ? (
          <span
            key={i}
            className={cn("h-full bg-foreground", MIX_OPACITY[i % MIX_OPACITY.length])}
            style={{ flexGrow: s, flexBasis: 0 }}
          />
        ) : null,
      )}
    </span>
  );
}

function BreakdownRows({ breakdown, locale }: { breakdown: SummaryBreakdown; locale: string }) {
  const shares = mixShares(breakdown.rows);
  return (
    <ul className="flex flex-col gap-1.5">
      {breakdown.rows.map((r, i) => (
        <li key={i} className="flex min-w-0 items-center gap-2.5 text-body-sm">
          {breakdown.kind === "mix" ? (
            <span
              aria-hidden
              className={cn(
                "size-2 shrink-0 rounded-cell bg-foreground",
                MIX_OPACITY[i % MIX_OPACITY.length],
              )}
            />
          ) : null}
          <span className="min-w-0 flex-1 truncate">{r.label}</span>
          <span className="tabular shrink-0 font-medium">{r.value}</span>
          {breakdown.kind === "mix" ? (
            <span className="tabular w-14 shrink-0 text-right text-muted-foreground">
              {formatPercentUnsigned(shares[i] ?? 0, locale)}
            </span>
          ) : (
            <span aria-hidden className="h-1.5 w-12 shrink-0 overflow-hidden rounded-pill bg-line">
              <span
                className="block h-full rounded-pill bg-foreground"
                style={{ width: `${Math.max(0, Math.min(100, r.pct))}%` }}
              />
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * The Activity summary (DESIGN.md Boxes, issue #1323): the headline figures for the filtered
 * period and their breakdown. From a 672px content width it is one box: the figures side by
 * side, the breakdown below them (beside them from 1152px). Narrower, it is one compact
 * strip, collapsed by default, so the first transactions stay on the first screen: the figures
 * as label and exact amount lines plus the mix bar; expanding adds the notes and the
 * breakdown. Amounts are exact (the Compact Money Rule keeps compact amounts to the map), so
 * the strip stacks its figures instead of putting them side by side.
 */
export function ActivitySummary({
  figures,
  breakdown,
  locale,
  toggleLabel,
}: {
  figures: SummaryFigure[];
  breakdown: SummaryBreakdown | null;
  locale: string;
  /** Accessible name of the phone strip's expand button, e.g. "Summary". */
  toggleLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const regionId = useId();
  if (figures.length === 0 && !breakdown) return null;
  const showBreakdown = breakdown && breakdown.rows.length > 0;

  return (
    <section aria-label={toggleLabel} data-testid="activity-summary">
      {/* One box, from a 672px content width (a 760px window): the figures side by side, the
          breakdown below them, and beside them from 1152px (a 1200px window). One box, not a
          row of identical stat cards (DESIGN.md Don'ts). */}
      <div
        data-testid="activity-summary-box"
        className="hidden flex-col gap-4 rounded-box bg-card p-[1.15rem] @2xl:flex @6xl:flex-row @6xl:gap-6"
      >
        <div
          className={cn(
            "grid min-w-0 flex-1 gap-4",
            figures.length === 3 && "grid-cols-3",
            figures.length === 2 && "grid-cols-2",
            figures.length === 1 && "grid-cols-1",
          )}
        >
          {figures.map((f, i) => (
            <div key={i} className="min-w-0">
              <h2 className={LABEL}>{f.label}</h2>
              <p className="tabular mt-2 whitespace-nowrap text-heading font-light @min-[84rem]:text-display">
                {f.value}
              </p>
              {f.sub ? (
                <p className={cn("tabular mt-1 text-body-sm", TONE_CLASS[f.tone ?? "neutral"])}>
                  {f.sub}
                </p>
              ) : null}
              {f.basis ? <BasisLabel>{f.basis}</BasisLabel> : null}
            </div>
          ))}
        </div>
        {showBreakdown ? (
          <div
            data-testid="activity-summary-breakdown"
            className="min-w-0 border-t border-line pt-4 @6xl:w-[22rem] @6xl:shrink-0 @6xl:border-t-0 @6xl:border-l @6xl:pt-0 @6xl:pl-6"
          >
            <h2 className={LABEL}>{breakdown.label}</h2>
            {breakdown.kind === "mix" ? <MixBar rows={breakdown.rows} className="mt-3" /> : null}
            <div className="mt-3">
              <BreakdownRows breakdown={breakdown} locale={locale} />
            </div>
          </div>
        ) : null}
      </div>

      {/* The phone strip, below a 672px content width. */}
      <div className="rounded-box bg-card @2xl:hidden">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={regionId}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-hit w-full cursor-pointer flex-col gap-2 rounded-box px-3.5 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="flex w-full items-start gap-3">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              {figures.map((f, i) => (
                <span key={i} className="flex min-w-0 items-baseline gap-3 text-body-sm">
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{f.label}</span>
                  <span className="tabular shrink-0 whitespace-nowrap text-body font-medium">
                    {f.value}
                  </span>
                </span>
              ))}
            </span>
            <span className="flex size-5 shrink-0 items-center justify-center self-center">
              <ChevronDown
                aria-hidden
                className={cn("size-4 text-muted-foreground", open && "rotate-180")}
              />
            </span>
          </span>
          {breakdown?.kind === "mix" ? <MixBar rows={breakdown.rows} /> : null}
          <span className="sr-only">{toggleLabel}</span>
        </button>
        <Collapsible open={open} id={regionId}>
          <div className="border-t border-line px-3.5 py-3">
            <dl className="flex flex-col gap-2">
              {figures.map((f, i) => (
                <div key={i} className="min-w-0">
                  <dt className={LABEL}>{f.label}</dt>
                  <dd className="tabular text-body font-medium">{f.value}</dd>
                  {f.sub ? (
                    <dd className={cn("tabular text-body-sm", TONE_CLASS[f.tone ?? "neutral"])}>
                      {f.sub}
                    </dd>
                  ) : null}
                  {f.basis ? (
                    <dd>
                      <BasisLabel>{f.basis}</BasisLabel>
                    </dd>
                  ) : null}
                </div>
              ))}
            </dl>
            {showBreakdown ? (
              <div className="mt-3 border-t border-line pt-3">
                <h2 className={cn(LABEL, "mb-2")}>{breakdown.label}</h2>
                <BreakdownRows breakdown={breakdown} locale={locale} />
              </div>
            ) : null}
          </div>
        </Collapsible>
      </div>
    </section>
  );
}

/** The banner data `useTransactionBanners` derives, one of which is set per type filter. */
export interface SummarySources {
  allBanner: AllBannerData | null;
  incomeBanner: IncomeBannerData | null;
  tradeBanner: TradeBannerData | null;
}

/**
 * The summary's figures and breakdown for the active type filter. The server totals respect
 * every filter, so under `?type=buy` the Proceeds and Income totals would read 0 as fact: each
 * filtered mode shows only its own figures (the total and its average or run-rate) and its own
 * breakdown, as the filter banners did before.
 */
export function activitySummaryModel(
  mode: "all" | "income" | "buy" | "sell",
  { allBanner, incomeBanner, tradeBanner }: SummarySources,
  t: (key: string) => string,
): { figures: SummaryFigure[]; breakdown: SummaryBreakdown | null } {
  const rowsOf = (rows: FlowMixRow[]): SummaryBreakdownRow[] =>
    rows.map(({ label, value, amount, pct }) => ({ label, value, amount, pct }));
  if (mode === "all") {
    if (!allBanner) return { figures: [], breakdown: null };
    return {
      figures: allBanner.tiles.map((tile) => ({
        label: tile.label,
        value: tile.value,
        sub: tile.sub || undefined,
        tone: tile.tone,
        basis: tile.basis,
      })),
      breakdown:
        allBanner.mix.length > 0
          ? { kind: "mix", label: t("cashFlowMix"), rows: rowsOf(allBanner.mix) }
          : null,
    };
  }
  if (mode === "income") {
    if (!incomeBanner) return { figures: [], breakdown: null };
    return {
      figures: [
        incomeBanner.headline
          ? {
              label: t("income"),
              value: incomeBanner.headline.value,
              sub: incomeBanner.headline.label,
              basis: incomeBanner.headline.basis,
            }
          : {
              label: t("incomeYtd"),
              value: incomeBanner.ytd,
              sub: incomeBanner.trendLabel,
              tone: incomeBanner.trendTone,
            },
        {
          label: t("projected12mo"),
          value: incomeBanner.projected,
          sub: incomeBanner.projectedNote,
        },
      ],
      breakdown:
        incomeBanner.bySource.length > 0
          ? { kind: "list", label: t("bySource"), rows: rowsOf(incomeBanner.bySource) }
          : null,
    };
  }
  if (!tradeBanner) return { figures: [], breakdown: null };
  const buy = mode === "buy";
  return {
    figures: [
      { label: t(buy ? "invested" : "proceeds"), value: tradeBanner.total },
      {
        label: t("averageOrder"),
        value: tradeBanner.avg,
        sub: t(buy ? "capitalDeployed" : "capitalReturned"),
      },
    ],
    breakdown:
      tradeBanner.bySymbol.length > 0
        ? {
            kind: "list",
            label: t(buy ? "mostBought" : "mostSold"),
            rows: rowsOf(tradeBanner.bySymbol),
          }
        : null,
  };
}
