"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { BUCKETS, type Bucket } from "./constants";

/**
 * The v2 design's 4-way "intent bucket" switcher (Trade / Income / Transfer / Cash) —
 * a sliding-pill segmented control that replaces the old flat type-chip dropdown.
 * Selecting a bucket resets the transaction `type` to that bucket's default; the
 * sub-type chip row below it (`sub-type-toggle.tsx`) offers the bucket's own types.
 *
 * Segments size to their labels and share the spare width, so the longest Indonesian label
 * ("Perdagangan") still fits a 360px phone; the sliding pill follows the selected segment's
 * measured box rather than assuming four equal quarters.
 */
export function BucketSwitcher({
  bucket,
  onSelect,
  t,
}: {
  bucket: Bucket | null;
  onSelect: (b: Bucket) => void;
  /** The `Manage.tx` translator. `has` (next-intl's translator has it) lets an unknown
   *  bucket fall back to a catalogue key instead of rendering the key path. */
  t: ((key: string) => string) & { has?: (key: string) => boolean };
}) {
  const activeIndex = bucket ? BUCKETS.indexOf(bucket) : -1;
  const bucketLabel = (b: Bucket) => {
    const key = `bucket${b.charAt(0).toUpperCase()}${b.slice(1)}`;
    return t.has && !t.has(key) ? t("bucketLabel") : t(key);
  };

  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = activeIndex >= 0 ? itemRefs.current[activeIndex] : null;
    if (!el) {
      setPill(null);
      return;
    }
    // The selected pill is inset 3px inside its segment, like a plain segment's own pill.
    const measure = () => setPill({ left: el.offsetLeft + 3, width: el.offsetWidth - 6 });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeIndex]);

  return (
    <ToggleGroup
      // `bucket` is null until one is chosen; Radix treats "" as "nothing selected".
      value={bucket ?? ""}
      onValueChange={(b) => onSelect(b as Bucket)}
      aria-label={t("bucketLabel")}
      className="relative w-full"
    >
      {activeIndex >= 0 && (
        <div
          aria-hidden
          // The sliding ink pill. Until it is measured (and in jsdom) it falls back to the
          // equal-quarters position.
          className="absolute top-[3px] z-0 h-[calc(100%-6px)] rounded-pill bg-pill transition-[left,width] duration-300 ease-[cubic-bezier(.4,0,.2,1)] motion-reduce:transition-none"
          style={
            pill && pill.width > 0
              ? { left: pill.left, width: pill.width }
              : {
                  width: `calc(100% / ${BUCKETS.length} - 6px)`,
                  left: `calc(3px + ${activeIndex} * (100% / ${BUCKETS.length}))`,
                }
          }
        />
      )}
      {BUCKETS.map((b, i) => (
        <ToggleGroupItem
          key={b}
          ref={(el) => {
            itemRefs.current[i] = el;
          }}
          value={b}
          className={cn(
            // The indicator above draws the selected pill, so the item's own fill stays off.
            // Sentence case without the label tracking, sized to the label (`flex-auto`).
            "relative z-10 min-w-0 flex-auto px-2 normal-case tracking-normal data-[state=on]:bg-transparent",
            bucket === b && "text-pill-foreground hover:text-pill-foreground",
          )}
        >
          {bucketLabel(b)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
