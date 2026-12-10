import { useLocale, useTranslations } from "next-intl";
import { layoutCells, layoutMap, type MapRect } from "@/lib/holdings-map/layout";
import { cn } from "@/lib/utils";

/**
 * The landing page's brand-panel visual (DESIGN.md "The landing's brand panel"): a quiet,
 * static holdings map, so a visitor sees what the app is before signing in. It is a server
 * component with hard-coded synthetic data: no API call, no client code, no interaction.
 *
 * The geometry comes from the real map's `layoutMap` / `layoutCells`, computed once at a
 * nominal box and drawn in percentages, so the map fills whatever height the panel leaves.
 * Gaps, corners and the group name rows are fixed pixels, so they look the same at any size.
 * Cells are greyscale steps of the panel (white at low opacity); no gain/loss colour here.
 */

/** Nominal box the layout is computed in (close to the panel's map area at 1440 × 900). */
const NOMINAL = { width: 640, height: 360 } as const;
/** Group name row (px): the real map's is the 44px hit target; this one is not a control. */
const LABEL_HEIGHT = 28;

/** Greyscale steps of the panel: white at increasing opacity on the always-dark ground. */
const TONE = ["bg-white/[0.06]", "bg-white/[0.09]", "bg-white/[0.13]", "bg-white/[0.18]"] as const;

interface LandingCell {
  id: string;
  /** An invented, generic ticker; null for the cash cell (its label is a message). */
  ticker: string | null;
  value: number;
  tone: 0 | 1 | 2 | 3;
}

/**
 * Synthetic holdings, grouped by the brokers the glance card already names. Tickers are
 * invented and generic; values are arbitrary weights, not money.
 */
const GROUPS: readonly { id: string; name: string; cells: readonly LandingCell[] }[] = [
  {
    id: "tr",
    name: "Trade Republic",
    cells: [
      { id: "wrld", ticker: "WRLD", value: 9.4, tone: 3 },
      { id: "emkt", ticker: "EMKT", value: 3.2, tone: 1 },
      { id: "tech", ticker: "TECH", value: 2.6, tone: 2 },
      { id: "gold", ticker: "GOLD", value: 1.9, tone: 2 },
      { id: "tr-cash", ticker: null, value: 1.3, tone: 0 },
    ],
  },
  {
    id: "ibkr",
    name: "IBKR",
    cells: [
      { id: "uslc", ticker: "USLC", value: 6.1, tone: 2 },
      { id: "bond", ticker: "BOND", value: 3.3, tone: 1 },
      { id: "smid", ticker: "SMID", value: 1.8, tone: 3 },
      { id: "reit", ticker: "REIT", value: 1.1, tone: 1 },
    ],
  },
  {
    id: "dkb",
    name: "DKB",
    cells: [
      { id: "euro", ticker: "EURO", value: 3.6, tone: 2 },
      { id: "divi", ticker: "DIVI", value: 2.1, tone: 1 },
      { id: "dkb-cash", ticker: null, value: 1.4, tone: 0 },
    ],
  },
];

const TOTAL = GROUPS.reduce((s, g) => s + g.cells.reduce((t, c) => t + c.value, 0), 0);

const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(4)}%`;
const place = (r: MapRect, box: { width: number; height: number }) => ({
  left: pct(r.x, box.width),
  top: pct(r.y, box.height),
  width: pct(r.width, box.width),
  height: pct(r.height, box.height),
});

/** The layout, computed once per server process: the data never changes. */
const LAYOUT = layoutMap(
  GROUPS.map((g) => ({ id: g.id, items: g.cells.map((c) => ({ id: c.id, value: c.value })) })),
  NOMINAL.width,
  NOMINAL.height,
  { minGroupWidth: 96, labelHeight: LABEL_HEIGHT },
).groups.map((rect) => {
  const group = GROUPS.find((g) => g.id === rect.id)!;
  // Cells relative to the group's own body, so the body can be a flex child under a
  // fixed-pixel name row.
  const body = { x: 0, y: 0, width: rect.body.width, height: rect.body.height };
  const cells = layoutCells(
    group.cells.map((c) => ({ id: c.id, value: c.value })),
    body,
  ).map((r) => ({ rect: r, cell: group.cells.find((c) => c.id === r.id)! }));
  const total = group.cells.reduce((s, c) => s + c.value, 0);
  return { group, rect: rect.rect, body, cells, total };
});

export function LandingMap({ className }: { className?: string }) {
  const t = useTranslations("Landing");
  const locale = useLocale();
  const share = (v: number) =>
    new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(v / TOTAL);

  return (
    <div aria-hidden data-testid="landing-map" className={cn("relative select-none", className)}>
      {LAYOUT.map(({ group, rect, body, cells, total }) => (
        <div
          key={group.id}
          className="absolute flex flex-col p-1"
          style={place(rect, NOMINAL)}
          data-landing-group={group.id}
        >
          <div className="flex h-7 shrink-0 items-center gap-2 overflow-hidden px-1 text-body-sm whitespace-nowrap">
            <span className="truncate font-medium text-white/85">{group.name}</span>
            <span className="ml-auto shrink-0 text-white/60 tabular-nums">{share(total)}</span>
          </div>
          <div className="relative min-h-0 flex-1">
            {cells.map(({ rect: r, cell }) => {
              const label = cell.ticker ?? t("mapCash");
              return (
                <div key={cell.id} className="absolute p-[1.5px]" style={place(r, body)}>
                  {/* A size container: each label shows only when the cell as drawn has room
                      for it, so a stretched or squeezed map never clips or ellipsizes a label. */}
                  <div
                    className={cn(
                      "flex h-full w-full flex-col overflow-hidden rounded-tile px-2 py-1.5 text-body-sm whitespace-nowrap [container-type:size]",
                      TONE[cell.tone],
                    )}
                  >
                    <span className="hidden font-semibold tracking-wide text-white/85 [@container(min-width:60px)_and_(min-height:32px)]:block">
                      {label}
                    </span>
                    <span className="mt-auto hidden text-white/60 tabular-nums [@container(min-width:60px)_and_(min-height:60px)]:block">
                      {share(cell.value)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
