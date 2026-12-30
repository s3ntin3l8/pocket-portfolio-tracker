import { useCallback, type Ref, type RefCallback } from "react";

/**
 * The sliding selected pill of the segmented switches. At rest each item paints its own ink pill
 * (`data-[state=…]:bg-pill`), so the server render, the first paint and the settled switch need
 * no script. Only while the selection moves does a temporary element carry the pill from the old
 * item to the new one, and `globals.css` blanks the new item's own fill (`data-sliding="on"`).
 *
 * Put the returned ref on the element whose direct children are the items. An item is selected
 * when its `data-state` is `on` (ToggleGroup, plain buttons) or `active` (Tabs). The motion is
 * the `--transition-segment-slide` token; `none` (reduced motion) makes the pill jump.
 */
const SELECTED = ':scope > [data-state="on"], :scope > [data-state="active"]';

/** Longer than the token's duration: ends a slide whose `transitionend` never came. */
const SETTLE_AFTER_MS = 500;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The item's padding box (inside the 3px inset), where `bg-clip-padding` paints its pill. */
function boxOf(item: HTMLElement): Box {
  return {
    x: item.offsetLeft + item.clientLeft,
    y: item.offsetTop + item.clientTop,
    width: item.clientWidth,
    height: item.clientHeight,
  };
}

/** Where a pill that is mid-slide currently shows, so a new selection retargets from there. */
function visibleBox(pill: HTMLElement, target: Box): Box {
  const matrix = /^matrix\(([^)]+)\)$/.exec(getComputedStyle(pill).transform);
  if (!matrix) return target;
  const [a = 1, , , d = 1, x = 0, y = 0] = matrix[1]!.split(",").map(Number);
  return { x, y, width: a * target.width, height: d * target.height };
}

function motionAllowed(): boolean {
  const token = getComputedStyle(document.documentElement)
    .getPropertyValue("--transition-segment-slide")
    .trim();
  return token !== "" && token !== "none";
}

function attach(list: HTMLElement): () => void {
  let selected = list.querySelector<HTMLElement>(SELECTED);
  let pill: HTMLElement | null = null;
  let target: Box | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let restore: (() => void) | null = null;

  function finish() {
    if (!pill) return;
    clearTimeout(timer);
    // Give the item its fill back while colour-only transitions still apply, then flush, so
    // `transition-colors` does not fade the fill in from transparent.
    list.dataset.sliding = "settling";
    void list.offsetWidth;
    if (selected) void getComputedStyle(selected).backgroundColor;
    pill.remove();
    delete list.dataset.sliding;
    restore?.();
    pill = target = restore = null;
  }

  function createPill(): HTMLElement {
    const { position, isolation } = list.style;
    if (getComputedStyle(list).position === "static") list.style.position = "relative";
    // Keeps the pill's negative z-index above the list's background and below the labels.
    list.style.isolation = "isolate";
    restore = () => Object.assign(list.style, { position, isolation });

    const el = document.createElement("span");
    el.setAttribute("aria-hidden", "true");
    el.dataset.slot = "segment-pill";
    el.className =
      "pointer-events-none absolute left-0 top-0 -z-10 origin-top-left rounded-pill bg-pill [transition:var(--transition-segment-slide)]";
    el.addEventListener("transitionend", finish);
    return list.appendChild(el);
  }

  function select(next: HTMLElement) {
    const previous = selected;
    selected = next;
    if (!motionAllowed() || (!pill && !previous)) return finish();

    // Positioned first: the items' offsets are relative to the list only from then on.
    const el = pill ?? createPill();
    const from = target ? visibleBox(el, target) : boxOf(previous!);
    const to = boxOf(next);
    // A list that is not laid out (hidden at this width) has nothing to slide.
    pill = el;
    if (!from.width || !to.width) return finish();
    target = to;

    el.style.transition = "none";
    el.style.width = `${to.width}px`;
    el.style.height = `${to.height}px`;
    el.style.transform = `translate(${from.x}px, ${from.y}px) scale(${from.width / to.width}, ${from.height / to.height})`;
    list.dataset.sliding = "on";
    void el.offsetWidth;
    el.style.transition = "";
    el.style.transform = `translate(${to.x}px, ${to.y}px) scale(1, 1)`;

    clearTimeout(timer);
    timer = setTimeout(finish, SETTLE_AFTER_MS);
  }

  // Runs after React's commit and before the next paint.
  const observer = new MutationObserver(() => {
    const next = list.querySelector<HTMLElement>(SELECTED);
    if (next === selected) return;
    if (next) return select(next);
    selected = null;
    finish();
  });
  observer.observe(list, { subtree: true, attributes: true, attributeFilter: ["data-state"] });

  return () => {
    observer.disconnect();
    finish();
  };
}

/** Passes the node on to the consumer's own ref and returns how to take it back. */
function forwardRef<T>(ref: Ref<T> | undefined, node: T): () => void {
  if (typeof ref === "function") {
    const cleanup = ref(node);
    return typeof cleanup === "function" ? cleanup : () => void ref(null);
  }
  if (!ref) return () => {};
  ref.current = node;
  return () => {
    ref.current = null;
  };
}

export function useSlidingPill<T extends HTMLElement>(forwarded?: Ref<T>): RefCallback<T> {
  return useCallback(
    (node: T | null) => {
      if (!node) return;
      const detach = attach(node);
      const release = forwardRef(forwarded, node);
      return () => {
        detach();
        release();
      };
    },
    [forwarded],
  );
}
