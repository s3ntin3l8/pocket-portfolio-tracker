"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useOpenShellFlow } from "@/components/shell-add";
import { cn } from "@/lib/utils";

const EXAMPLES = ["example.buy", "example.dividend", "example.sell"] as const;

/**
 * The add-intent example chips (also shown as a compact row above the depot chip when the
 * conversation already has turns). Clicking one fills the composer and never sends; the
 * attachment prompt also opens the file chooser when no file is attached yet.
 */
export function AddExampleChips({
  attachmentsEnabled,
  compact = false,
  onExample,
}: {
  attachmentsEnabled?: boolean;
  compact?: boolean;
  onExample: (text: string, openFiles?: boolean) => void;
}) {
  const t = useTranslations("Assistant");
  const tx = useTranslations("Assistant.addIntro");
  const keys = attachmentsEnabled ? (["example.attach", ...EXAMPLES] as const) : EXAMPLES;
  return (
    <div
      role="group"
      aria-label={t("addIntro.examples")}
      className={compact ? "flex flex-wrap gap-1.5" : "grid justify-items-start gap-2"}
    >
      {keys.map((key) => (
        <Button
          key={key}
          type="button"
          variant="outline"
          size="sm"
          // A sentence to finish, not a command: sentence case, wraps rather than clips.
          className={cn(
            "h-auto max-w-full whitespace-normal text-left font-normal normal-case tracking-normal",
            compact ? "py-1.5 text-body-sm" : "py-2.5 text-body",
          )}
          onClick={() => onExample(tx(key), key === "example.attach")}
        >
          {tx(key)}
        </Button>
      ))}
    </div>
  );
}

/**
 * The empty chat when the assistant was opened to record a transaction (the "+" menu's
 * "Describe to the assistant", By hand's link; STRUCTURE-add §E): what to do, examples that
 * only fill the composer (never send), the standing disclosure, and the way back to the form.
 * The plain Assistant button never shows this.
 */
export function AssistantAddIntro({
  disclosure,
  attachHint,
  attachmentsEnabled,
  onExample,
  onLeave,
}: {
  disclosure: string;
  /** The "turn on attachments in Settings" line, when it applies. */
  attachHint?: ReactNode;
  /** Whether the attachment prompt chip should be offered. */
  attachmentsEnabled?: boolean;
  /** Put an example in the composer (and optionally open the file chooser). */
  onExample: (text: string, openFiles?: boolean) => void;
  /** Leave the phone page before the form opens over it (unset when docked). */
  onLeave?: () => void;
}) {
  const t = useTranslations("Assistant");
  const openFlow = useOpenShellFlow();
  return (
    <div className="space-y-3">
      <h3 className="text-lg font-medium leading-7">{t("addIntro.title")}</h3>
      <p className="text-body">{t("addIntro.body")}</p>
      <AddExampleChips attachmentsEnabled={attachmentsEnabled} onExample={onExample} />
      <p className="text-body-sm text-muted-foreground">{disclosure}</p>
      {attachHint}
      <p className="text-body-sm">
        {t("addIntro.formLead")}{" "}
        <button
          type="button"
          onClick={() => {
            onLeave?.();
            openFlow("manual");
          }}
          className="inline-flex min-h-hit items-center font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t("addIntro.form")}
        </button>
      </p>
    </div>
  );
}
