"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { copyToClipboard } from "@/lib/copy";
import { cn } from "@/lib/utils";

/** How long the tick stays after a copy (STRUCTURE-reports round 7: 1.6s). */
export const COPIED_MS = 1600;

/**
 * Copies one figure for pasting into the tax form. Copying is not a save, so there is no toast:
 * the icon turns into a tick and the accessible name becomes "Copied" for {@link COPIED_MS}, and
 * a polite live region says so for screen readers.
 */
export function CopyFigureButton({
  value,
  label,
  className,
}: {
  /** The text put on the clipboard (the amount as the form wants it). */
  value: string;
  /** What is copied ("Capital income"): the button is "Copy Capital income". */
  label: string;
  className?: string;
}) {
  const t = useTranslations("TaxReturn");
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const onCopy = async () => {
    if (!(await copyToClipboard(value))) return;
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };

  const Icon = copied ? Check : Copy;
  // The live region is the button's sibling: a button's children are presentational, so a
  // status inside it would not be announced.
  return (
    <>
      <button
        type="button"
        onClick={() => void onCopy()}
        aria-label={copied ? t("copied") : t("copy", { label })}
        className={cn(
          "inline-flex size-hit shrink-0 items-center justify-center rounded-pill text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          copied && "text-foreground",
          className,
        )}
      >
        <Icon aria-hidden className="size-4" />
      </button>
      <span role="status" className="sr-only">
        {copied ? t("copied") : ""}
      </span>
    </>
  );
}
