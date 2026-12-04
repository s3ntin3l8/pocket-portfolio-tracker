"use client";

import { ChevronLeft } from "lucide-react";
import { forwardRef } from "react";
import { DepotCode } from "@/components/depot-code";
import type { DepotCode as DepotCodeValue } from "@/lib/holdings-map/depot-code";
import type { MapRect } from "@/lib/holdings-map/layout";
import { labelTier, type LabelTier } from "@/lib/holdings-map/label-tier";
import { SHADE_CLASS, type Shade } from "@/lib/holdings-map/shade";
import { cn } from "@/lib/utils";
import { cellFigureSizes, SMALL_CELL } from "./logic";
import type { MapPosition } from "./model";
import type { MapText } from "./use-map-text";

const px = (s: { font: number; line: number }) => ({
  fontSize: `${s.font}px`,
  lineHeight: `${s.line}px`,
});

/** The visible text of a cell for its label tier; hidden from assistive tech (the button's name says it). */
function CellText({
  p,
  tier,
  box,
  text,
  code,
  hatched,
}: {
  p: MapPosition;
  tier: LabelTier;
  /** The cell is hatched (no measured gain): its text sits on a solid panel, not on stripes. */
  hatched: boolean;
  box: MapRect;
  text: MapText;
  code: DepotCodeValue | null;
}) {
  if (tier === "none") return null;
  const ticker = text.ticker(p);
  const g = text.gain(p);
  const gainText =
    g.kind === "pct"
      ? g.text
      : g.kind === "atCost"
        ? text.t("atCost")
        : g.kind === "noFx"
          ? text.t("noFx")
          : g.kind === "cash"
            ? p.name
            : "—";
  const value = text.compact(p.value);
  const panel = hatched ? "inset-1 rounded-sm bg-muted" : "inset-0";
  const thinPanel = hatched ? "inset-0.5 rounded-sm bg-muted" : "inset-0";

  if (tier === "ticker") {
    return (
      <span
        className={cn(
          "absolute flex items-center overflow-hidden px-1.5 text-body-sm font-semibold tracking-wide whitespace-nowrap",
          thinPanel,
        )}
      >
        {ticker}
      </span>
    );
  }
  if (tier === "one-line") {
    return (
      <span
        className={cn(
          "absolute flex items-center gap-3 overflow-hidden px-2 text-body-sm whitespace-nowrap tabular-nums",
          thinPanel,
        )}
      >
        <b className="font-semibold tracking-wide">{ticker}</b>{" "}
        <span className="ml-auto">{value}</span> <span>{gainText}</span>
      </span>
    );
  }
  if (tier === "two-line") {
    return (
      <span
        className={cn(
          "absolute grid grid-cols-[1fr_auto] content-between gap-x-2 overflow-hidden px-2 py-1.5 text-body-sm whitespace-nowrap tabular-nums",
          panel,
        )}
      >
        <b className="col-span-2 truncate font-semibold tracking-wide">{ticker}</b>{" "}
        <span>{value}</span> <span className="text-right">{gainText}</span>
        {code && <DepotCode code={code} size="sm" className="absolute top-2.5 right-2" />}
      </span>
    );
  }
  const sizes = cellFigureSizes(box.width, box.height);
  return (
    <span
      className={cn(
        "absolute flex flex-col overflow-hidden whitespace-nowrap tabular-nums",
        tier === "full" ? "px-3 py-2.5" : "px-2 py-1.5",
        panel,
      )}
    >
      <b className="truncate font-semibold tracking-wide" style={px(sizes.ticker)}>
        {ticker}
      </b>{" "}
      {tier === "full" && !p.cash && (
        <>
          <span className="truncate text-body-sm opacity-85">{p.name}</span>{" "}
        </>
      )}
      <span className="mt-auto truncate font-normal" style={px(sizes.value)}>
        {value}
      </span>{" "}
      <span className="truncate" style={px(sizes.gain)}>
        {gainText}
      </span>
      {code && <DepotCode code={code} size="sm" className="absolute top-3 right-2.5" />}
    </span>
  );
}

/**
 * One position on the map: a button sized and shaded by the map, showing what its size allows
 * (DESIGN.md "Labels"). Its accessible name carries ticker, name, value and the gain with its
 * basis, so focusing it announces everything and the strip stays silent.
 */
export const MapCell = forwardRef<
  HTMLButtonElement,
  {
    p: MapPosition;
    /** The drawn box, relative to the group. */
    box: MapRect;
    shade: Shade;
    text: MapText;
    /** The depot code to show in the cell (only when the map is not grouped by depot). */
    code: DepotCodeValue | null;
    selected: boolean;
    tabIndex: number;
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
    onFocus: () => void;
    onPointerEnter: (e: React.PointerEvent<HTMLButtonElement>) => void;
  }
>(function MapCell({ p, box, shade, text, code, selected, ...handlers }, ref) {
  const ticker = text.ticker(p);
  const tier = labelTier(box.width, box.height, ticker.length);
  const label = text.cellLabel(p, tier);
  const small = Math.min(box.width, box.height) < SMALL_CELL;
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      aria-pressed={selected}
      data-cell-id={p.id}
      data-tier={tier}
      data-shade={shade}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      className={cn(
        // The focus ring is inset: an outer ring would be clipped by the map box at its edges.
        "absolute cursor-pointer overflow-hidden text-left focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        small ? "rounded-cell" : "rounded-tile",
        SHADE_CLASS[shade],
        selected && "z-10 outline-2 -outline-offset-2 outline-foreground",
      )}
      {...handlers}
    >
      <span aria-hidden>
        <CellText
          p={p}
          tier={tier}
          box={box}
          text={text}
          code={code}
          hatched={shade === "unmeasured"}
        />
      </span>
    </button>
  );
});

/**
 * A group's name row: a button that zooms into the group, or, zoomed, reads "‹ All · name ·
 * subtotal" and zooms back out. An `approximate` group (drawn larger than its share, see
 * `layoutMap`) says "not to scale" in its tooltip and accessible name.
 */
export const GroupLabel = forwardRef<
  HTMLButtonElement,
  {
    box: MapRect & { padTop?: boolean };
    name: string;
    subtotal: string;
    code: DepotCodeValue | null;
    zoomed: boolean;
    approximate: boolean;
    text: MapText;
    onClick: () => void;
  }
>(function GroupLabel({ box, name, subtotal, code, zoomed, approximate, text, onClick }, ref) {
  // Begins with the visible text, in its order (WCAG 2.5.3): "All", name, subtotal.
  const base = zoomed
    ? text.t("zoomOut", { name, value: subtotal })
    : text.t("zoomIn", { name, value: subtotal });
  const label = approximate ? `${base}, ${text.t("notToScale")}` : base;
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={approximate ? text.t("notToScale") : undefined}
      data-group-label
      onClick={(e) => {
        // A click does not focus a button in every browser (Safari): focus it, so Escape and
        // the arrow keys reach the map after a mouse zoom.
        e.currentTarget.focus({ preventScroll: true });
        onClick();
      }}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      className={cn(
        "absolute flex items-center gap-1.5 overflow-hidden rounded-tile px-1 text-body-sm whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        box.padTop && "pt-1",
        zoomed ? "cursor-zoom-out" : "cursor-zoom-in",
      )}
    >
      {zoomed && (
        <span className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-pill pr-2.5 pl-1 font-semibold tracking-label uppercase shadow-[inset_0_0_0_1px_var(--line-strong)]">
          <ChevronLeft className="size-4" aria-hidden />
          {text.t("all")}
        </span>
      )}{" "}
      {code && <DepotCode code={code} className="shrink-0" />}
      <span className="min-w-0 truncate font-medium">{name}</span>{" "}
      {box.width >= 150 && (
        <span className="ml-auto shrink-0 pl-1 text-muted-foreground tabular-nums">{subtotal}</span>
      )}
    </button>
  );
});
