import * as React from "react";
import { ChevronRight } from "lucide-react";
import { BentoBox } from "@/components/holdings/bento-box";
import { KvRows, type KvRow } from "@/components/insights/kv-rows";
import { BACK_BUTTON_CLASS } from "@/components/back-button";
import { ScopeLink } from "@/components/scope-link";
import { cn } from "@/lib/utils";

/**
 * One report on the Reports overview (STRUCTURE-reports rounds 6/7, "Hub"): the same shape for
 * every report: the title with a round open button, one lead figure and its line, one bar or
 * chart, then two or three facts.
 *
 * On phones the overview is the Reports menu: the open button's hit area is stretched over the
 * whole box (so the box is one link), the facts are hidden, and any inner control (`raised`
 * content such as Upload) sits above the stretched area so it still works on its own.
 */
export function HubEntry({
  title,
  href,
  openLabel,
  lead,
  leadSub,
  leadClassName,
  visual,
  facts,
  extra,
  className,
  bodyClassName,
}: {
  title: string;
  href: string;
  /** Accessible name of the open button ("Open Income"). */
  openLabel: string;
  /** The lead figure, formatted and toned. */
  lead: React.ReactNode;
  /** The muted line under the lead figure. */
  leadSub?: React.ReactNode;
  leadClassName?: string;
  /** One bar or a small chart (decorative unless it says otherwise). */
  visual?: React.ReactNode;
  /** The facts under it (hidden on phones). */
  facts?: readonly KvRow[];
  /** Anything else in the box (an inner control is raised above the phone link). */
  extra?: React.ReactNode;
  className?: string;
  /** Classes of the body under the title (e.g. one row from 1200px for a wide box). */
  bodyClassName?: string;
}) {
  return (
    <BentoBox
      title={title}
      className={cn("relative", className)}
      aside={
        <ScopeLink
          href={href}
          aria-label={openLabel}
          data-hub-open
          className={cn(
            BACK_BUTTON_CLASS,
            // Phones: the box is the link (the hub is the Reports menu). No press scale there: a
            // transform makes the button the stretched area's containing block, so a press would
            // shrink it to the button and end on the box, and the click would never reach the link.
            "-my-2.5 max-tab:static max-tab:active:scale-none max-tab:after:absolute max-tab:after:inset-0 max-tab:after:rounded-box max-tab:after:content-['']",
          )}
        >
          <ChevronRight className="size-[18px]" strokeWidth={2} aria-hidden />
        </ScopeLink>
      }
    >
      <div className={cn("flex min-w-0 flex-1 flex-col gap-3", bodyClassName)}>
        <div className="grid min-w-0 gap-0.5">
          <div className={cn("tabular text-display font-light", leadClassName)}>{lead}</div>
          {leadSub && <div className="text-body-sm text-muted-foreground">{leadSub}</div>}
        </div>
        {visual}
        {facts && facts.length > 0 && <KvRows rows={facts} className="max-tab:hidden" />}
        {extra}
      </div>
    </BentoBox>
  );
}

/** Content inside a hub box that must stay its own target on phones (above the box link). */
export function Raised({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("relative z-10", className)}>{children}</div>;
}
