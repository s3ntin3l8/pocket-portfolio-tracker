"use client";

import { forwardRef } from "react";
import type { LucideIcon } from "lucide-react";

/**
 * One choice on the phone chooser of the add dialog (DESIGN.md: a raised-surface box, a plain
 * ink icon, no colour). The whole card is the button.
 */
export const MethodCard = forwardRef<
  HTMLButtonElement,
  {
    icon: LucideIcon;
    title: string;
    description: string;
    tag?: string;
    onClick?: () => void;
  }
>(function MethodCard({ icon: Icon, title, description, tag, onClick }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className="flex min-h-hit w-full cursor-pointer items-center gap-3.5 rounded-box bg-card-2 px-4 py-3.5 text-left transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[.98]"
    >
      <Icon aria-hidden className="size-5 shrink-0" strokeWidth={1.8} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body font-medium">
          {title}
          {tag && (
            <span className="inline-flex items-center whitespace-nowrap rounded-pill px-2 text-micro font-medium text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]">
              {tag}
            </span>
          )}
        </span>
        <span className="mt-0.5 block text-body-sm text-muted-foreground">{description}</span>
      </span>
    </button>
  );
});
