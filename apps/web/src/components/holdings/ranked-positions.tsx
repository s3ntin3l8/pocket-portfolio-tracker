import { useLocale, useTranslations } from "next-intl";
import { BentoBox } from "@/components/holdings/bento-box";
import { ScopeLink } from "@/components/scope-link";
import { isUnmeasured, type PositionRowData } from "@/lib/holdings-bento";
import { costGainPct, SHADE_CLASS, shadeFor } from "@/lib/holdings-map/shade";
import { noDisplayFigures } from "@/lib/fx-missing";
import { signToneClass } from "@/lib/tone";
import { cn, formatMoney, formatPercent, formatPercentPoints } from "@/lib/utils";

const TAG =
  "inline-block rounded-pill px-1.5 text-xs font-medium text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)]";

/** The square swatch in a ranked row: the map cell's shade on the vs-cost basis, or cash. */
function RowSwatch({ row }: { row: PositionRowData }) {
  const shade = row.kind === "cash" ? "cash" : shadeFor(row.holding, "cost");
  return (
    <i
      aria-hidden
      className={cn("inline-block size-3 shrink-0 rounded-cell", SHADE_CLASS[shade])}
    />
  );
}

/**
 * A row's gain vs cost: a signed percentage, or "—" with the reason when nothing is measured
 * (valued at cost, no exchange rate; DESIGN.md: never a green zero). Cash has no gain.
 */
function RowGain({ row }: { row: PositionRowData }) {
  const t = useTranslations("Holdings");
  const tb = useTranslations("HoldingsBento");
  const locale = useLocale();
  if (row.kind === "cash")
    return <span className="text-muted-foreground">{tb("cashBalance")}</span>;
  const h = row.holding;
  if (isUnmeasured(row)) {
    const tag = noDisplayFigures(h) ? t("fxMissingBadge") : t("valuedAtCostBadge");
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <span className={TAG}>{tag}</span>
        <span aria-hidden>—</span>
      </span>
    );
  }
  const pct = costGainPct(h);
  if (pct === null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className={signToneClass(pct.toNumber())}>
      {formatPercent(pct.toNumber() / 100, locale)}
    </span>
  );
}

/** The ticker (or "Cash") and the name of a row. */
function rowLabel(row: PositionRowData, cash: string): { title: string; detail: string } {
  if (row.kind === "cash") return { title: cash, detail: row.currency };
  const inst = row.holding.instrument;
  return {
    title: inst?.symbol ?? row.holding.instrumentId,
    detail: inst?.displayName ?? inst?.name ?? "",
  };
}

function rowValue(row: PositionRowData): string | null {
  return row.kind === "cash" ? row.value : row.holding.marketValueDisplay;
}

/** A link to the position's instrument page; cash has none. */
function RowLink({
  row,
  className,
  children,
}: {
  row: PositionRowData;
  className: string;
  children: React.ReactNode;
}) {
  if (row.kind === "cash") return <div className={className}>{children}</div>;
  return (
    <ScopeLink href={`/instruments/${row.holding.instrumentId}`} className={className}>
      {children}
    </ScopeLink>
  );
}

const LINK =
  "rounded-tile outline-offset-2 hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-ring";

/**
 * The right panel on a one-depot scope (DESIGN.md "Layout"): its positions by value, largest
 * first, each with its rank, shade swatch, ticker, name, gain vs cost, value, share of the depot
 * and a bar relative to the largest. Like the ranked depots, the value and share go under the
 * name in a box narrower than 26rem.
 */
export function RankedPositionsBox({
  rows,
  currency,
  className,
}: {
  /** The depot's rows, largest first (`DepotGroup.rows`). */
  rows: readonly PositionRowData[];
  currency: string;
  className?: string;
}) {
  const t = useTranslations("HoldingsBento");
  const th = useTranslations("Holdings");
  const locale = useLocale();
  const values = rows.map((r) => Number(rowValue(r) ?? 0));
  const largest = Math.max(0, ...values);
  const positions = rows.filter((r) => r.kind === "holding").length;

  return (
    <BentoBox
      title={t("positionsByValue")}
      aside={
        <span className="whitespace-nowrap text-body-sm text-muted-foreground">
          {t("positionCount", { count: positions })}
        </span>
      }
      className={className}
    >
      <p className="-mt-2 text-body-sm text-muted-foreground">{t("gainBasisNote")}</p>
      <ol className="@container grid flex-1 auto-rows-max">
        {rows.map((r, i) => {
          const { title, detail } = rowLabel(r, th("cash"));
          const value = rowValue(r);
          const width = largest > 0 ? Math.max(0, (values[i]! / largest) * 100) : 0;
          return (
            <li key={r.key} className="border-t border-line first:border-t-0">
              <RowLink
                row={r}
                className={cn(
                  "grid min-h-hit grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1 py-2.5 @min-[26rem]:grid-cols-[1.5rem_minmax(0,1fr)_auto]",
                  LINK,
                )}
              >
                <span className="tabular text-heading font-light leading-7 text-muted-foreground">
                  {i + 1}
                </span>
                <span className="grid min-w-0">
                  <span className="flex min-w-0 items-center gap-2">
                    <RowSwatch row={r} />
                    <span className="truncate font-semibold">{title}</span>
                  </span>
                  <span className="truncate text-body-sm text-muted-foreground" title={detail}>
                    {detail}
                  </span>
                  <span className="text-body-sm">
                    <RowGain row={r} />
                  </span>
                </span>
                <span className="tabular col-start-2 flex items-baseline gap-2 @min-[26rem]:col-start-3 @min-[26rem]:row-start-1 @min-[26rem]:grid @min-[26rem]:text-right">
                  <span className="whitespace-nowrap font-medium">
                    {value === null ? "—" : formatMoney(Number(value), currency, locale)}
                  </span>
                  <span className="whitespace-nowrap text-body-sm text-muted-foreground">
                    {r.share === null ? "—" : formatPercentPoints(r.share, locale, 1)}
                  </span>
                </span>
                <span
                  aria-hidden
                  className="col-start-2 mt-1 block h-1 overflow-hidden rounded-pill bg-muted @min-[26rem]:col-end-4"
                >
                  <i
                    className="block h-full rounded-pill bg-muted-foreground"
                    style={{ width: `${width}%` }}
                  />
                </span>
              </RowLink>
            </li>
          );
        })}
      </ol>
    </BentoBox>
  );
}

/**
 * A depot's positions nested under its row in the ranked depots panel (one person with three
 * depots or fewer): swatch, ticker and name, value and gain vs cost, indented under the depot.
 */
export function NestedPositionRows({
  rows,
  currency,
}: {
  rows: readonly PositionRowData[];
  currency: string;
}) {
  const th = useTranslations("Holdings");
  const locale = useLocale();
  if (rows.length === 0) return null;
  return (
    <ul className="grid pb-1.5">
      {rows.map((r) => {
        const { title, detail } = rowLabel(r, th("cash"));
        const value = rowValue(r);
        return (
          <li key={r.key} className="border-t border-line">
            <RowLink
              row={r}
              className={cn(
                "grid min-h-hit grid-cols-[0.75rem_minmax(0,1fr)_auto] items-center gap-x-3 py-1.5 pl-9 text-body-sm",
                LINK,
              )}
            >
              <RowSwatch row={r} />
              <span className="grid min-w-0">
                <span className="truncate font-semibold">{title}</span>
                <span className="truncate text-muted-foreground" title={detail}>
                  {detail}
                </span>
              </span>
              <span className="tabular grid text-right">
                <span className="whitespace-nowrap font-medium">
                  {value === null ? "—" : formatMoney(Number(value), currency, locale)}
                </span>
                <span className="whitespace-nowrap">
                  <RowGain row={r} />
                </span>
              </span>
            </RowLink>
          </li>
        );
      })}
    </ul>
  );
}
