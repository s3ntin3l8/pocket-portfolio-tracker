"use client";

import { BentoBox } from "@/components/holdings/bento-box";
import { Button } from "@/components/ui/button";
import { useTranslations } from "next-intl";
import { ChevronRight, Plus } from "lucide-react";
import type { AccountHolder } from "@portfolio/api-client";
import { MonogramBadge } from "@/components/monogram-badge";
import { Link } from "@/i18n/navigation";

/**
 * Manage the people an investment account can belong to (the user, a child, …).
 * Holders are defined once and linked from portfolios, so birth year + child status
 * live in one place (issue #207). Deleting a holder unassigns it from any portfolios
 * (they revert to "standard"), it never deletes the portfolios.
 *
 * Design (`ProfileSettings.dc.html`): each row is a `›`-chevron link to the inline
 * "Edit account holder" page — no `⋯` menu (edit/delete both live on that page now).
 * Kept as a client component (even though nothing here is interactive anymore) so it
 * stays unit-testable with RTL per this repo's convention — Server Components are
 * excluded from the coverage gate and tested via e2e instead (see CLAUDE.md).
 */
export function AccountHoldersManager({ holders }: { holders: AccountHolder[] }) {
  const t = useTranslations("AccountHolders");
  const tf = useTranslations("PortfolioForm");

  return (
    <BentoBox
      title={t("title")}
      aside={
        // Icon-only on phones, icon + label from `sm`; the accessible name is the label.
        <Button asChild variant="outline" size="sm" className="shrink-0">
          <Link href="/settings/portfolios/holder/new" aria-label={t("add")}>
            <Plus aria-hidden />
            <span className="hidden sm:inline">{t("add")}</span>
          </Link>
        </Button>
      }
    >
      <p className="-mt-1 text-body-sm text-muted-foreground">{t("subtitle")}</p>

      {holders.length > 0 ? (
        <div className="divide-y divide-line border-t border-line">
          {holders.map((h) => (
            <Link
              key={h.id}
              href={`/settings/portfolios/holder/${h.id}`}
              className="flex min-h-hit items-center gap-3 py-2.5 transition-colors hover:bg-muted/40"
            >
              <MonogramBadge label={h.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-body font-medium">{h.name}</p>
                <p className="truncate text-body-sm text-muted-foreground">
                  {/* The holder type is a closed set, but a type added without a
                      catalogue entry would throw at runtime — so the lookup is
                      guarded (R4-F7). */}
                  {tf.has(`holderType${capitalize(h.type)}`)
                    ? tf(`holderType${capitalize(h.type)}`)
                    : tf("holderType")}
                  {h.birthYear != null ? ` · ${h.birthYear}` : ""}
                </p>
              </div>
              <ChevronRight aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </div>
      ) : (
        <p className="text-body-sm text-muted-foreground">{t("empty")}</p>
      )}
    </BentoBox>
  );
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
