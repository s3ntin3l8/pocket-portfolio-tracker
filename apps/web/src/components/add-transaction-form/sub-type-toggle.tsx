"use client";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { CHIP_ACTIVE, CHIP_BASE, CHIP_INACTIVE } from "@/components/ui/table";

/**
 * The bucket-scoped sub-type chip row (Action/Type/Direction/Category, per
 * `BUCKET_SUBTYPE_LABEL_KEY`) — sits directly below `BucketSwitcher`. Not rendered when
 * the current type maps to no bucket (an existing legacy share-receipt transaction being
 * edited — see `bucketForType`).
 */
export function SubTypeToggle({
  type,
  subTypes,
  labelKey,
  onSelect,
  t,
  tt,
}: {
  type: string;
  subTypes: readonly string[];
  labelKey: string;
  onSelect: (ty: string) => void;
  t: (key: string) => string;
  tt: (key: string) => string;
}) {
  if (subTypes.length === 0) return null;

  return (
    <div className="space-y-1.5">
      <Label>{t(labelKey)}</Label>
      <div className="flex flex-wrap gap-2">
        {subTypes.map((ty) => (
          <button
            key={ty}
            type="button"
            onClick={() => onSelect(ty)}
            aria-pressed={ty === type}
            className={cn(
              CHIP_BASE,
              "cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              ty === type ? CHIP_ACTIVE : CHIP_INACTIVE,
            )}
          >
            {tt(ty)}
          </button>
        ))}
      </div>
    </div>
  );
}
