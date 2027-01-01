"use client";

import { TEXT_HIT_AREA } from "@/lib/a11y";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { MoreHorizontal, RefreshCw } from "lucide-react";
import { LocalDateTime } from "@/components/broker/local-date-time";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type CompactMenuItem = {
  key: string;
  label: string;
  onSelect: () => void;
  /** Shown before the label; the row that ends the connection carries one. */
  icon?: LucideIcon;
  /** Sets the row apart with a rule above it. Never red: only the confirm step is. */
  separated?: boolean;
};

/**
 * The connected state of a broker connection card, collapsed to one row: last sync time, a
 * primary Sync button and a ⋯ menu for the rarely-used actions. Anything bulky (reconcile
 * summary, scope note) goes in `details`, behind an expandable disclosure.
 */
export function ConnectedCompactRow({
  lastSyncAt,
  syncLabel,
  onSync,
  busy,
  menuItems,
  details,
}: {
  lastSyncAt: string | null;
  /** The broker's own "Sync now" label. */
  syncLabel: string;
  onSync: () => void;
  busy: boolean;
  menuItems: CompactMenuItem[];
  details?: ReactNode;
}) {
  const t = useTranslations("BrokerConnection");
  const tA = useTranslations("A11y");

  return (
    <div className="space-y-3">
      {/* Wraps on a narrow phone (a long Sync label, Indonesian): the buttons drop below the
          sync time and keep their right edge instead of pushing the card past the screen. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-body-sm text-muted-foreground">
          {t("lastSync")}: {lastSyncAt ? <LocalDateTime iso={lastSyncAt} /> : t("never")}
        </p>
        <div className="ml-auto flex items-center gap-1">
          <Button onClick={onSync} disabled={busy}>
            {busy ? <Spinner size="sm" /> : <RefreshCw className="size-4" />}
            {syncLabel}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="ghost" aria-label={tA("moreOptions")} disabled={busy}>
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {menuItems.map((item) => (
                <DropdownMenuItem
                  key={item.key}
                  onSelect={item.onSelect}
                  className={item.separated ? "border-t border-line" : ""}
                >
                  {item.icon && <item.icon aria-hidden />}
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {details && (
        <details className="collapsible group text-body-sm">
          <summary
            className={cn(TEXT_HIT_AREA, "cursor-pointer text-body-sm text-muted-foreground")}
          >
            {t("details")}
          </summary>
          {/* mt-4 keeps the summary's 13px hit-area extension (TEXT_HIT_AREA) off the body. */}
          <div className="mt-4 space-y-3">{details}</div>
        </details>
      )}
    </div>
  );
}
