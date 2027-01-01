"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ImportRecord } from "@portfolio/api-client";
import { ImportHistory, isDeadSyncAnchor } from "@/components/import-history";
import type { PickablePortfolio } from "@/components/portfolio-picker";
import { Collapsible } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

/**
 * Embeds the import history on the Transactions page as a disclosure, collapsed by
 * default so it doesn't crowd the transaction table. Reuses {@link ImportHistory} for
 * the table and its per-row actions; this wrapper only owns the collapse + heading.
 */
export function RecentImportsSection({
  items,
  portfolios = [],
}: {
  items: ImportRecord[];
  portfolios?: PickablePortfolio[];
}) {
  const t = useTranslations("ImportHistory");
  // Collapsed by default — the import history is a secondary audit trail; the user opens
  // it on demand. (Broker-sync drafts surface inline in the transactions list as draft rows;
  // other unconfirmed import drafts surface in the "Waiting for review" block at the top.)
  const [open, setOpen] = useState(false);
  // Exclude dead sync anchors — they never render in ImportHistory (even with "Show
  // completed" on), so counting them here would show a number the list can't back up.
  const visibleCount = items.filter((i) => !isDeadSyncAnchor(i)).length;

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-hit items-center gap-1.5 px-0.5 text-xs font-semibold uppercase tracking-label text-text-2 transition-colors hover:text-foreground"
      >
        {t("title")}
        <span className="font-semibold normal-case tracking-normal text-text-2">
          ({visibleCount})
        </span>
        <ChevronDown className={cn("size-[13px] transition-transform", open && "rotate-180")} />
      </button>
      <Collapsible open={open}>
        <div className="pt-3">
          <ImportHistory items={items} showTitle={false} portfolios={portfolios} />
        </div>
      </Collapsible>
    </div>
  );
}
