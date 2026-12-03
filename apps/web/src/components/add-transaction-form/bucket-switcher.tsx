"use client";

import { cn } from "@/lib/utils";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { BUCKETS, type Bucket } from "./constants";

/**
 * The v2 design's 4-way "intent bucket" switcher (Trade / Income / Transfer / Cash) —
 * a sliding-pill segmented control that replaces the old flat type-chip dropdown.
 * Selecting a bucket resets the transaction `type` to that bucket's default; the
 * sub-type chip row below it (`sub-type-toggle.tsx`) offers the bucket's own types.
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
          // `left` AND `width` are both in the transition list, not just `left` — `BUCKETS`
          // is a fixed 4-entry tuple today so `width` never actually changes, but keeping
          // both animatable means this doesn't quietly break if the bucket list ever became
          // dynamic (per review).
          // The sliding ink pill, inset 3px like a segment's own selected pill.
          className="absolute top-[3px] z-0 h-[calc(100%-6px)] rounded-pill bg-pill transition-[left,width] duration-300 ease-[cubic-bezier(.4,0,.2,1)]"
          style={{
            width: `calc(100% / ${BUCKETS.length} - 6px)`,
            left: `calc(3px + ${activeIndex} * (100% / ${BUCKETS.length}))`,
          }}
        />
      )}
      {BUCKETS.map((b) => (
        <ToggleGroupItem
          key={b}
          value={b}
          className={cn(
            // The indicator above draws the selected pill, so the item's own fill stays off.
            // A full-width switch of four (DESIGN sketch `.seg.full`): sentence case without the
            // label tracking, so the longer Indonesian labels fit a phone.
            "relative z-10 min-w-0 flex-1 px-1 normal-case tracking-normal data-[state=on]:bg-transparent",
            bucket === b && "text-pill-foreground hover:text-pill-foreground",
          )}
        >
          {bucketLabel(b)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
