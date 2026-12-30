"use client";

import { X } from "lucide-react";
import { forwardRef, useEffect, useRef } from "react";
import { DepotCode } from "@/components/depot-code";
import { ScopeLink } from "@/components/scope-link";
import { toneClass } from "@/lib/tone";
import { cn } from "@/lib/utils";
import type { MapPosition } from "./model";
import type { GainText, MapText } from "./use-map-text";

/** The gain figure on a surface: signed, gain or loss text colour; a neutral dash when unmeasured. */
function GainValue({ g, text }: { g: GainText; text: MapText }) {
  if (g.kind === "pct") {
    return <span className={cn("tabular-nums", toneClass(g.tone))}>{g.text}</span>;
  }
  if (g.kind === "atCost" || g.kind === "noFx") {
    return (
      <span className="text-muted-foreground">
        {text.t(g.kind === "atCost" ? "atCost" : "noFx")} —
      </span>
    );
  }
  return <span className="text-muted-foreground">—</span>;
}

/** Ticker · name over the depot line (code, depot, owner): the head of the strip and the card. */
function Title({ p, text }: { p: MapPosition; text: MapText }) {
  const depot = text.depot(p.portfolioId);
  return (
    <div className="grid min-w-0">
      <b className="truncate text-body font-medium">
        {text.ticker(p)} · {p.name}
      </b>
      <span className="flex min-w-0 items-center gap-2 text-body-sm text-muted-foreground">
        {depot && <DepotCode code={depot.code} size="sm" />}
        <span className="truncate">{text.depotLine(p)}</span>
      </span>
    </div>
  );
}

/** The quantity line with the "At cost" tag when the position has no market price. */
function QtyLine({ p, text }: { p: MapPosition; text: MapText }) {
  const line = text.qtyLine(p);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
      {line.text}
      {line.atCost && (
        <span className="inline-block rounded-pill bg-border px-1.5 text-micro font-semibold tracking-label text-muted-foreground uppercase">
          {text.atCostTag}
        </span>
      )}
    </span>
  );
}

function OpenLink({ p, text, className }: { p: MapPosition; text: MapText; className?: string }) {
  if (!p.instrumentId) return null;
  return (
    <ScopeLink
      href={`/instruments/${p.instrumentId}`}
      className={cn(
        "inline-flex min-h-hit shrink-0 items-center justify-center rounded-pill px-4 text-body-sm font-semibold tracking-label whitespace-nowrap uppercase shadow-[inset_0_0_0_1px_var(--line-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      {text.t("open")}
    </ScopeLink>
  );
}

/**
 * The fixed-height strip under the map (desktop and tablet): the previewed or pinned position,
 * or a hint when there is none. Its height never changes (DESIGN.md "The Stable Box Rule"):
 * columns drop out by the strip's own width instead of wrapping.
 */
export function MapStrip({ p, text }: { p: MapPosition | null; text: MapText }) {
  if (!p) {
    return (
      <div
        data-testid="map-strip"
        className="flex h-18 items-center justify-center overflow-hidden rounded-strip bg-muted px-4 text-center text-body-sm text-muted-foreground"
      >
        {text.t("hint")} {text.t("zoomHint")}
      </div>
    );
  }
  return (
    <div data-testid="map-strip" className="@container h-18 overflow-hidden rounded-strip bg-muted">
      {/* One column per visible item at every width (3, 4 from 34rem, 5 from 46rem), so no item
          wraps to a second row that the fixed height would clip. */}
      <div className="grid h-full grid-cols-[minmax(7rem,1fr)_auto_auto] items-center gap-x-6 pr-3 pl-4 @[34rem]:grid-cols-[minmax(7rem,1fr)_auto_auto_auto] @[46rem]:grid-cols-[minmax(7rem,1fr)_auto_auto_auto_auto]">
        <Title p={p} text={text} />
        <div className="hidden min-w-0 @[46rem]:grid">
          <span className="text-body-sm text-muted-foreground">{text.t("qtyPrice")}</span>
          <span className="text-body">
            <QtyLine p={p} text={text} />
          </span>
        </div>
        <div className="hidden min-w-0 @[34rem]:grid">
          <span className="text-body-sm text-muted-foreground">{text.t("value")}</span>
          <span className="text-body whitespace-nowrap tabular-nums">{text.money(p.value)}</span>
        </div>
        <div className="grid min-w-0">
          <span className="text-body-sm whitespace-nowrap text-muted-foreground">
            {text.t("gain", { basis: text.basisLabel })}
          </span>
          <span className="text-body whitespace-nowrap">
            <GainValue g={text.gain(p)} text={text} />
          </span>
        </div>
        {p.instrumentId ? <OpenLink p={p} text={text} /> : <span />}
      </div>
    </div>
  );
}

/**
 * The phone card beside a tapped cell: title, value with the gain on the current basis, and
 * "Open position". Positioned by the map ({@link placeCard}).
 */
export const MapCard = forwardRef<
  HTMLDivElement,
  {
    p: MapPosition;
    text: MapText;
    style: React.CSSProperties;
    /** The card has been placed (it is visible): focus moves into it then. */
    placed: boolean;
    onClose: () => void;
  }
>(function MapCard({ p, text, style, placed, onClose }, ref) {
  // A dialog takes focus when it opens: the close button, so Escape and Tab start inside it.
  // The map returns focus to the cell when it closes (close button, Escape, a tap elsewhere).
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (placed) closeRef.current?.focus({ preventScroll: true });
  }, [placed, p.id]);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${text.ticker(p)} · ${p.name}`}
      data-testid="map-card"
      style={style}
      className="absolute z-20 grid w-[min(17.5rem,100%)] gap-3 rounded-strip bg-muted p-3.5 shadow-[0_12px_32px_rgba(0,0,0,0.4),inset_0_0_0_1px_var(--line-strong)]"
    >
      <div className="flex items-start gap-2">
        <Title p={p} text={text} />
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label={text.t("close")}
          className="relative -mt-1 -mr-1 ml-auto inline-flex size-hit shrink-0 items-center justify-center rounded-pill text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <b className="text-heading font-medium tabular-nums">{text.money(p.value)}</b>
        <span className="text-body-sm">
          {p.cash ? (
            <span className="text-muted-foreground">{text.t("cashBalance")}</span>
          ) : (
            <>
              <GainValue g={text.gain(p)} text={text} />{" "}
              <span className="text-muted-foreground">{text.basisLabel}</span>
            </>
          )}
        </span>
      </div>
      {/* Cash already says "Cash balance" beside its value: no quantity line for it. */}
      {!p.cash && (
        <span className="text-body-sm text-muted-foreground">
          <QtyLine p={p} text={text} />
        </span>
      )}
      <OpenLink p={p} text={text} className="bg-pill text-pill-foreground shadow-none" />
    </div>
  );
});
