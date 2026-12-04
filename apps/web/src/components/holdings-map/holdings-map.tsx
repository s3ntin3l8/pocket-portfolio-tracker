"use client";

import { useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { flushSync } from "react-dom";
import { shadeFor, type ShadeBasis } from "@/lib/holdings-map/shade";
import { replaceUrlParam } from "@/lib/url-state";
import { useMediaQuery } from "@/lib/use-media-query";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/utils";
import { GroupLabel, MapCell } from "./cells";
import { MapCard, MapStrip } from "./details";
import { MapLegend, ReserveText } from "./legend";
import {
  BASES,
  BASIS_KEY,
  cellBox,
  clickZooms,
  DEFAULT_BASIS,
  DEFAULT_VIEW,
  labelBox,
  MAP_BOX_FULL,
  MAP_BOX_SLIM,
  mapGeometry,
  nextCell,
  parseBasis,
  parseView,
  placeCard,
} from "./logic";
import { groupPositions, MAP_VIEWS, type MapData, type MapPosition, type MapView } from "./model";
import { clampMapView, SLIM_MAX_POSITIONS } from "@/lib/holdings-scope-layout";
import { MapSwitches } from "./switches";
import { useMapText } from "./use-map-text";

/** The `tab:` breakpoint (DESIGN.md Layout): the strip from here, the phone card below. */
const DESKTOP_QUERY = "(min-width: 47.5rem)";
/** The view-transition name the zooming group carries (see `globals.css`). */
const ZOOM_VT = "holdings-map-zoom";

type ViewTransitionDoc = Document & {
  startViewTransition?: (cb: () => void) => { finished: Promise<void> };
};

/** The element that scrolls the page: the nearest scrolling ancestor, else the document. */
function scrollerOf(el: HTMLElement | null): HTMLElement {
  for (let n = el?.parentElement; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight) return n;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/** The visible band of the viewport: below any sticky or fixed header, above a fixed bottom bar. */
function visibleBand(): { top: number; bottom: number } {
  let top = 0;
  let bottom = window.innerHeight;
  for (const el of document.querySelectorAll<HTMLElement>("header, nav")) {
    const pos = getComputedStyle(el).position;
    if (pos !== "sticky" && pos !== "fixed") continue;
    const r = el.getBoundingClientRect();
    if (r.height === 0) continue;
    if (r.top < window.innerHeight / 2) top = Math.max(top, r.bottom);
    else bottom = Math.min(bottom, r.top);
  }
  return { top, bottom };
}

const KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);

/**
 * The holdings map (DESIGN.md "Holdings map"): a nested treemap of every position, grouped by
 * depot, person or asset type and shaded by gain on the chosen basis. Zoom into a group by its
 * name row; hover previews a position in the fixed strip under the map and a click pins it
 * (desktop); a tap opens a card beside the cell (phone). The box and the strip keep their size
 * through every interaction (The Stable Box Rule).
 *
 * `initialSize` stands in for the measured box where there is no layout (tests).
 */
export function HoldingsMap({
  data,
  initialSize,
  views = MAP_VIEWS,
  slim = data.positions.length <= SLIM_MAX_POSITIONS,
  depotCodes = true,
}: {
  data: MapData;
  initialSize?: { width: number; height: number };
  /**
   * The Group options the scope offers, the first the default (`holdingsScopeLayout`). A `?view=`
   * the scope does not offer shows the default; the URL is left as it is.
   */
  views?: readonly MapView[];
  /** A slim band instead of the full map (one or two positions). */
  slim?: boolean;
  /** Cells and the legend carry depot codes (more than one depot in scope). */
  depotCodes?: boolean;
}) {
  const search = useSearchParams();
  const [view, setView] = useState<MapView>(() =>
    clampMapView(parseView(search?.get("view"), views[0]), views),
  );
  const [basis, setBasis] = useState<ShadeBasis>(() => parseBasis(search?.get("basis")));
  const [zoom, setZoom] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [card, setCard] = useState<string | null>(null);
  const [cardStyle, setCardStyle] = useState<CSSProperties>({ visibility: "hidden" });
  const [active, setActive] = useState<Record<string, string>>({});
  const [announce, setAnnounce] = useState("");
  const [vtGroup, setVtGroup] = useState<string | null>(null);
  const [size, setSize] = useState(initialSize ?? { width: 0, height: 0 });

  const desktop = useMediaQuery(DESKTOP_QUERY);
  const reduced = useReducedMotion();
  const text = useMapText(data, basis);

  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const labelRefs = useRef(new Map<string, HTMLButtonElement>());
  const zoomRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  /** Where zooming in scrolled from and to, so zooming out can go back (see `zoomTo`). */
  const back = useRef<{ from: number; to: number } | null>(null);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0)
        setSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const groups = useMemo(() => groupPositions(data, view), [data, view]);
  const groupById = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  // A zoom on a group that is no longer there (new data) is no zoom.
  const zoomed = zoom !== null && groupById.has(zoom) ? zoom : null;
  const geometry = useMemo(
    () => mapGeometry(groups, size.width, size.height, zoomed),
    [groups, size.width, size.height, zoomed],
  );
  const posById = useMemo(() => new Map(data.positions.map((p) => [p.id, p])), [data.positions]);

  const shown: MapPosition | null = posById.get(pinned ?? preview ?? "") ?? null;
  const cardPos = card ? (posById.get(card) ?? null) : null;

  /** Zoom into a group, or out with null; animated unless reduced motion asks otherwise. */
  const zoomTo = useCallback(
    (next: string | null, animate = true) => {
      if (next === zoomRef.current) return;
      const scroller = scrollerOf(boxRef.current);
      const apply = () => {
        const y0 = scroller.scrollTop;
        flushSync(() => {
          setZoom(next);
          setCard(null);
        });
        if (next) {
          // Bring the zoomed group's name row into view when it is under the header or the
          // group runs past the visible area; remember both positions for zooming out.
          const label = labelRefs.current.get(next);
          const box = boxRef.current;
          if (!label || !box) return;
          const band = visibleBand();
          const r = label.getBoundingClientRect();
          if (r.top < band.top + 4 || box.getBoundingClientRect().bottom > band.bottom) {
            scroller.scrollTop += r.top - band.top - 12;
            back.current = { from: y0, to: scroller.scrollTop };
          } else back.current = null;
        } else {
          // Back to where the page was before zooming in, unless the reader scrolled since.
          const b = back.current;
          scroller.scrollTop = b && Math.abs(scroller.scrollTop - b.to) < 4 ? b.from : y0;
          back.current = null;
        }
      };
      const doc = document as ViewTransitionDoc;
      if (!animate || reduced || !doc.startViewTransition) {
        apply();
        return;
      }
      flushSync(() => setVtGroup(next ?? zoomRef.current));
      doc
        .startViewTransition(apply)
        .finished.catch(() => {})
        .finally(() => setVtGroup(null));
    },
    [reduced],
  );

  const resetInteraction = () => {
    setPinned(null);
    setPreview(null);
    setCard(null);
  };

  const onView = (v: MapView) => {
    zoomTo(null, false);
    resetInteraction();
    setView(v);
    replaceUrlParam("view", v === (views[0] ?? DEFAULT_VIEW) ? null : v);
  };
  const onBasis = (b: ShadeBasis) => {
    setBasis(b);
    replaceUrlParam("basis", b === DEFAULT_BASIS ? null : b);
  };

  const togglePin = (p: MapPosition) => {
    if (pinned === p.id) {
      setPinned(null);
      setAnnounce(text.t("released", { label: text.cellLabel(p) }));
    } else {
      setPinned(p.id);
      setAnnounce(text.t("pinned", { label: text.cellLabel(p) }));
    }
  };

  // Phone card: placed beside its cell once it has a size; closed by a tap elsewhere or a resize.
  useLayoutEffect(() => {
    if (!card) return;
    const cell = cellRefs.current.get(card);
    const el = cardRef.current;
    const wrap = rootRef.current?.querySelector<HTMLElement>("[data-map-wrap]");
    if (!cell || !el || !wrap) return;
    const band = visibleBand();
    const pos = placeCard({
      cell: cell.getBoundingClientRect(),
      box: wrap.getBoundingClientRect(),
      card: { width: el.offsetWidth, height: el.offsetHeight },
      top: band.top + 8,
      bottom: band.bottom - 8,
    });
    setCardStyle({ left: pos.left, top: pos.top });
  }, [card]);
  useEffect(() => {
    if (!card) return;
    const id = card;
    // Closing returns focus to the cell only when it was in the card: a tap on another control
    // keeps the focus it gives that control.
    const dismiss = () => {
      const inCard = cardRef.current?.contains(document.activeElement) ?? false;
      setCard(null);
      if (inCard) cellRefs.current.get(id)?.focus({ preventScroll: true });
    };
    const close = (e: Event) => {
      const target = e.target as Element | null;
      if (target?.closest?.("[data-testid='map-card'], [data-cell-id]")) return;
      dismiss();
    };
    const onResize = () => dismiss();
    document.addEventListener("pointerdown", close);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", close);
      window.removeEventListener("resize", onResize);
    };
  }, [card]);

  const onRootKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape") return;
    if (card) {
      const id = card;
      setCard(null);
      cellRefs.current.get(id)?.focus();
    } else if (zoomed) {
      zoomTo(null);
    } else if (pinned) {
      const p = posById.get(pinned);
      if (p) togglePin(p);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  if (data.positions.length === 0) return null;

  return (
    <section
      ref={rootRef}
      aria-labelledby="holdings-map-title"
      onKeyDown={onRootKeyDown}
      className="@container/map flex h-full min-w-0 flex-col gap-3 rounded-box bg-card p-3.5 [overflow-anchor:none] tab:p-[1.125rem]"
      translate="no"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="holdings-map-title"
            className="text-body-sm font-semibold tracking-label text-muted-foreground uppercase"
          >
            {text.t("title")}
          </h2>
          <p className="text-body-sm text-muted-foreground">
            <ReserveText
              current={basis}
              variants={BASES}
              render={(b) =>
                text.t("subtitle", { currency: data.currency, basis: text.t(BASIS_KEY[b]) })
              }
            />
          </p>
        </div>
        <MapSwitches views={views} view={view} basis={basis} onView={onView} onBasis={onBasis} />
      </div>

      <div
        data-map-wrap
        className={cn("relative flex flex-col", !slim && "@min-[72rem]/bento:flex-1")}
      >
        <div
          ref={boxRef}
          role="group"
          aria-label={text.t("mapLabel", { count: data.positions.length })}
          data-testid="holdings-map-box"
          onPointerLeave={() => setPreview(null)}
          className={cn("relative w-full overflow-hidden", slim ? MAP_BOX_SLIM : MAP_BOX_FULL)}
        >
          {geometry.map((g) => {
            const group = groupById.get(g.id);
            if (!group) return null;
            const name = text.groupName(group);
            const depot = group.kind === "depot" ? text.depot(group.key ?? "") : undefined;
            const lb = labelBox(g.label, size.width);
            const cells = g.items.map((it) => ({
              it,
              box: cellBox(it, g.rect, size.width, size.height),
            }));
            const activeId =
              cells.find((c) => c.it.id === active[g.id])?.it.id ?? cells[0]?.it.id ?? null;
            return (
              <div
                key={g.id}
                role="group"
                aria-label={name}
                data-group-id={g.id}
                data-approximate={g.approximate || undefined}
                className="absolute"
                style={{
                  left: g.rect.x,
                  top: g.rect.y,
                  width: g.rect.width,
                  height: g.rect.height,
                  viewTransitionName: vtGroup === g.id ? ZOOM_VT : undefined,
                }}
              >
                <GroupLabel
                  ref={(el) => {
                    if (el) labelRefs.current.set(g.id, el);
                    else labelRefs.current.delete(g.id);
                  }}
                  box={{ ...lb, x: lb.x - g.rect.x, y: lb.y - g.rect.y }}
                  name={name}
                  subtotal={text.compact(group.total)}
                  code={depot?.code ?? null}
                  zoomed={zoomed === g.id}
                  approximate={g.approximate}
                  text={text}
                  onClick={() => zoomTo(zoomed === g.id ? null : g.id)}
                />
                {cells.map(({ it, box }) => {
                  const p = posById.get(it.id);
                  if (!p) return null;
                  const local = { ...box, x: box.x - g.rect.x, y: box.y - g.rect.y };
                  return (
                    <MapCell
                      key={p.id}
                      ref={(el) => {
                        if (el) cellRefs.current.set(p.id, el);
                        else cellRefs.current.delete(p.id);
                      }}
                      p={p}
                      box={local}
                      shade={shadeFor(p.shade, basis)}
                      text={text}
                      code={
                        view === "depot" || !depotCodes
                          ? null
                          : (text.depot(p.portfolioId)?.code ?? null)
                      }
                      selected={pinned === p.id || card === p.id}
                      tabIndex={activeId === p.id ? 0 : -1}
                      onFocus={() => {
                        setActive((a) => (a[g.id] === p.id ? a : { ...a, [g.id]: p.id }));
                        if (desktop && !pinned) setPreview(p.id);
                      }}
                      onPointerEnter={(e) => {
                        if (e.pointerType === "mouse" && desktop && !pinned) setPreview(p.id);
                      }}
                      onKeyDown={(e) => {
                        if (!KEYS.has(e.key)) return;
                        e.preventDefault();
                        const to = nextCell(g.items, p.id, e.key as Parameters<typeof nextCell>[2]);
                        if (to) cellRefs.current.get(to)?.focus();
                      }}
                      onClick={(e) => {
                        // Safari does not focus a button on click; Escape and arrows need it.
                        e.currentTarget.focus({ preventScroll: true });
                        const coarse =
                          typeof window.matchMedia === "function" &&
                          window.matchMedia("(pointer: coarse)").matches;
                        if (
                          clickZooms({
                            zoomed: zoomed !== null,
                            keyboard: e.detail === 0,
                            coarse,
                            cell: box,
                            group: g.rect,
                          })
                        ) {
                          zoomTo(g.id);
                          return;
                        }
                        if (!desktop) {
                          setCardStyle({ visibility: "hidden" });
                          setCard((c) => (c === p.id ? null : p.id));
                          return;
                        }
                        togglePin(p);
                      }}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
        {cardPos && (
          <MapCard
            ref={cardRef}
            p={cardPos}
            text={text}
            style={cardStyle}
            placed={cardStyle.visibility !== "hidden"}
            onClose={() => {
              const id = card;
              setCard(null);
              if (id) cellRefs.current.get(id)?.focus();
            }}
          />
        )}
      </div>

      <div className="hidden tab:block">
        <MapStrip p={shown} text={text} />
      </div>
      <div aria-live="polite" className="sr-only" data-testid="map-announce">
        {announce}
      </div>

      <MapLegend
        basis={basis}
        codePortfolios={depotCodes ? data.codePortfolios : []}
        shown={data.depots.map((d) => d.id)}
        text={text}
      />
      {data.omitted > 0 && (
        <p className="text-body-sm text-muted-foreground">
          {text.t("omitted", { count: data.omitted })}
        </p>
      )}
    </section>
  );
}
